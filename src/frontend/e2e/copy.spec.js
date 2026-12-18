import { test, expect } from "./fixtures.js";

// Pages say why they are empty and what to do next

test("should say why a list is empty", async ({ page }) => {
    await page.goto("/?q=zzz-nothing");
    await expect(page.getByTestId("no-builds-found")).toContainText('No builds match "zzz-nothing"');
    await page.goto("/jobs?q=zzz-nothing");
    await expect(page.getByTestId("jobs-container")).toContainText('No jobs match "zzz-nothing"');

    // A new server
    await page.route(/\/api\/(feed|jobs\/)(\?|$)/, (route) => route.fulfill({ json: [] }));
    await page.goto("/jobs");
    await expect(page.getByTestId("jobs-container")).toContainText("No jobs yet. Create your first one.");
    await page.goto("/");
    await expect(page.getByTestId("no-builds-found")).toContainText("No builds yet. Run a job to see it here.");
    await page.getByRole("link", { name: "Run a job" }).click();
    await expect(page).toHaveURL(/\/jobs$/);
});

test("should name a build it queued, with a link to it", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: Talk\n    run: echo hi\n");
    await page.goto("/jobs");
    await page.getByTestId(name).getByTestId("run-job-button").click();
    await expect(page.getByTestId("start-job-confirm")).toHaveText("Run");
    await page.getByTestId("start-job-confirm").click();
    const message = page.locator(".notification-content");
    await expect(message).toHaveText(new RegExp(`^${name} #\\d+ is queued$`));
    await message.getByRole("link").click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
});
