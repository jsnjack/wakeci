import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

// The same thing looks and works the same on every page

const FAST = "interval: 0 4 * * *\ntasks:\n  - name: Talk\n    run: echo hi\n";
const EXACT = /\d{1,2}:\d{2}/;

test("should show the exact time under the pointer for every time ago", async ({ page, wake, backend }) => {
    const job = await wake.createJob(FAST);
    const id = await wake.runJob(job);
    await wake.waitForBuild(id);
    const keyName = `key-${randomUUID()}`;
    await expect(await backend.api.post("/api/keys/", { form: { name: keyName, scope: "read", allJobs: "true", expiresInDays: "30" } })).toBeOK();
    const tip = page.getByTestId("tip");
    const check = async (locator, what) => {
        await expect(locator, what).toBeVisible();
        // Again, as a scroll to it hides the tip
        await expect(async () => {
            await page.mouse.move(0, 0);
            await locator.hover();
            await expect(tip, what).toHaveText(EXACT, { timeout: 1000 });
        }).toPass();
        await page.mouse.move(0, 0);
    };
    await page.goto(`/?q=${job}`);
    await check(page.locator(`[data-cy-build="${id}"]`).getByTestId("started-ago"), "builds");
    await page.goto("/jobs");
    await check(page.getByTestId(job).getByTestId("job-last-run").locator("time"), "a job's last build");
    await check(page.getByTestId(job).getByTestId("job-next-run"), "a job's next run");
    await page.goto("/keys");
    const key = page.getByTestId(`key-${keyName}`);
    await check(key.getByTestId("key-expiry").locator("time"), "a key's expiry");
    await key.getByRole("link", { name: keyName }).click();
    await check(page.getByTestId("key-facts").getByText(/^Created/), "a key's creation");
    await page.goto(`/build/${id}`);
    await check(page.getByTestId("started-ago"), "a build");
    await page.goto("/analytics");
    await check(page.getByTestId("jobs-table").getByRole("row", { name: job }).locator("time"), "analytics");
});

test("should say what switching a job on and off did", async ({ page, wake }) => {
    const job = await wake.createJob(FAST);
    await page.goto("/jobs");
    const row = page.getByTestId(job);
    const message = page.locator(".notification-content");
    await row.getByTestId("job-active").click();
    await expect(message.last()).toHaveText(`${job} is off`);
    await expect(row.getByTestId("job-active")).not.toBeChecked();
    await row.getByTestId("job-active").click();
    await expect(message.last()).toHaveText(`${job} is on`);
    await expect(row.getByTestId("job-active")).toBeChecked();
});

test("should list a few jobs in the key form, the picked ones first, and all on request", async ({ page, backend }) => {
    const jobs = Array.from({ length: 25 }, (_, i) => ({ name: `job_${String(i).padStart(2, "0")}`, desc: "" }));
    await page.route(
        (url) => url.pathname === "/api/jobs/",
        (route) => route.fulfill({ json: jobs }),
    );
    const name = `key-${randomUUID()}`;
    const { key } = await (
        await backend.api.post("/api/keys/", { form: { name, scope: "read", allJobs: "false", job: "job_20", expiresInDays: "30" } })
    ).json();
    await page.goto(`/keys/${key.id}/edit`);
    const list = page.getByTestId("key-jobs");
    const rows = list.locator("input[type=checkbox]");
    await expect(rows).toHaveCount(11);
    await expect(list.locator("li").first()).toContainText("job_20");
    await expect(rows.first()).toBeChecked();
    // One found by its name stays in the list once picked
    await page.getByTestId("key-job-search").fill("job_24");
    await expect(rows).toHaveCount(1);
    await rows.first().check();
    await page.getByTestId("key-job-search").fill("");
    await expect(rows).toHaveCount(12);
    await expect(page.getByTestId("key-job-job_24").locator("input")).toBeChecked();
    await page.getByTestId("key-jobs-all").click();
    await expect(rows).toHaveCount(25);
    await expect(page.getByTestId("key-jobs-all")).toHaveCount(0);
    // The page scrolls, not the list
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test("should open a job on its first tab", async ({ page, wake }) => {
    const job = await wake.createJob(FAST);
    await page.goto("/jobs");
    await page.getByTestId(job).getByRole("link", { name: job }).click();
    const tabs = page.getByRole("navigation", { name: "Job" }).getByRole("link");
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    await expect(tabs.first()).toContainText("Insights");
    await expect(tabs.last()).toContainText("Edit");
});
