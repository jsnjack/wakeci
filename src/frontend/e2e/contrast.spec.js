import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";
import { lowContrast } from "./contrast.js";

// Every text is readable on what is behind it, in both themes

for (const theme of ["light", "dark"]) {
    test(`should have readable text on every page, ${theme}`, async ({ page, wake, backend }) => {
        test.setTimeout(90000);
        await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), theme);
        const job = await wake.createJob(`desc: Says hi
params:
  - BRANCH_LABEL: main
  - TARGET: staging
tasks:
  - name: Talk
    run: echo hi; printf '# Title\\n> quote\\n\\n\`code\` [link](https://ci.example)\\n\\n| a |\\n|---|\\n| b |\\n' > "$WAKE_SUMMARY"
  - name: Break
    run: exit 1
  - name: Never reached
    run: echo no
`);
        const failed = await wake.runJob(job);
        await wake.waitForBuild(failed, "failed");
        const name = `key-${randomUUID()}`;
        const { key } = await (await backend.api.post("/api/keys/", { form: { name, scope: "read", allJobs: "true", expiresInDays: "5" } })).json();

        // Again until it settles: a page fades while it loads
        const check = (what, within) =>
            expect
                .configure({ soft: true, timeout: 3000 })
                .poll(() => lowContrast(page, within), what)
                .toEqual([]);
        const ready = {
            [`/?q=${job}`]: page.locator(`[data-cy-build="${failed}"]`),
            [`/build/${failed}#t0,t2`]: page.getByTestId("no-log"),
            "/jobs": page.getByTestId(job),
            [`/job/${job}`]: page.locator(".cm-line").first(),
            [`/job/${job}/insights`]: page.getByTestId("in-history"),
            "/analytics": page.getByTestId("jobs-table-search").or(page.getByText("success rate").first()),
            "/analytics/usage": page.getByTestId("page-title"),
            "/keys": page.getByTestId(`key-${name}`),
            "/keys/new": page.getByTestId("create-key"),
            [`/keys/${key.id}/edit`]: page.getByTestId("key-facts"),
            "/settings": page.getByTestId("save-bar"),
            "/settings/groups/new": page.getByTestId("group-name"),
            "/help": page.locator(".cm-line").first(),
            "/nosuch": page.getByRole("heading").first(),
        };
        for (const [path, shown] of Object.entries(ready)) {
            await page.goto(path);
            await expect(shown.first(), path).toBeVisible();
            await check(path);
        }

        // What shows only for a moment
        await page.goto("/jobs");
        await page.getByTestId(job).getByTestId("job-menu").click();
        await check("menu", "[role=menu]");
        await page.keyboard.press("Escape");
        await page.getByTestId(job).getByTestId("run-job-button").click();
        await check("run form", "dialog[open]");
        await page.locator("dialog[open] button[type=submit]").click();
        await expect(page.locator(".toast.primary")).toContainText("queued");
        await page.waitForTimeout(400);
        await check("toast", ".toast");
        await page.route("**/api/job/*/run*", (route) => route.fulfill({ status: 500, body: "Something broke" }));
        await page.getByTestId(job).getByTestId("run-job-button").click();
        await page.locator("dialog[open] button[type=submit]").click();
        await expect(page.locator(".toast.error")).toContainText("Something broke");
        await page.waitForTimeout(400);
        await check("error toast", ".toast");
        await page.keyboard.press("Escape");
        await page.getByTestId("toggle-theme").hover();
        await expect(page.getByTestId("tip")).toBeVisible();
        await check("tip", "[data-cy=tip]");

        await page.context().clearCookies();
        await page.goto("/login");
        await expect(page.locator("input[type=password]")).toBeVisible();
        await check("login");
    });
}
