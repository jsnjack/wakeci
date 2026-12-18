import { test, expect } from "./fixtures.js";

// Going from one build to the next beside the list

const JOB = "tasks:\n  - name: First\n    run: echo one\n  - name: Second\n    run: echo two\n";

async function twoBuilds(page, wake) {
    await page.setViewportSize({ width: 1600, height: 900 });
    const job = await wake.createJob(JOB);
    const older = await wake.runJob(job);
    await wake.waitForBuild(older);
    const newer = await wake.runJob(job);
    await wake.waitForBuild(newer);
    await page.goto(`/?q=${job}&build=${newer}`);
    await expect(page.getByTestId("task-title")).toHaveCount(2);
    return { older, newer };
}

for (const how of ["the keyboard", "a click"]) {
    test(`should open the next build with ${how} without the tasks open in the last one`, async ({ page, wake }) => {
        const { older, newer } = await twoBuilds(page, wake);
        const tasks = page.getByTestId("task-title");
        await tasks.first().click();
        await expect(page).toHaveURL(new RegExp(`build=${newer}#t0$`));
        if (how === "a click") {
            await page.locator(`[data-cy-build="${older}"]`).getByTestId("open-build-button").click();
        } else {
            await page.keyboard.press("ArrowDown");
        }
        await expect(page).toHaveURL(new RegExp(`build=${older}$`));
        await expect(page.getByTestId("build-pane")).toContainText(`#${older}`);
        await expect(tasks).toHaveCount(2);
        await expect(page.getByTestId("build-pane").getByTestId("log-viewer")).toHaveCount(0);
        await expect(tasks.first()).toHaveAttribute("aria-expanded", "false");
        // So one click opens a task, and the address has only that one
        await tasks.nth(1).click();
        await expect(tasks.nth(1)).toHaveAttribute("aria-expanded", "true");
        await expect(page.getByTestId("log-viewer")).toContainText("two");
        await expect(page).toHaveURL(new RegExp(`build=${older}#t1$`));
    });
}

test("should drop a log that arrives after the user left its build", async ({ page, wake }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const { older, newer } = await twoBuilds(page, wake);
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(`**/api/build/${newer}/log/0?*`, async (route) => {
        await held;
        await route.continue();
    });
    const asked = page.waitForRequest(`**/api/build/${newer}/log/0?*`);
    await page.getByTestId("task-title").first().click();
    await asked;
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("build-pane")).toContainText(`#${older}`);
    const arrived = page.waitForResponse(`**/api/build/${newer}/log/0?*`);
    release();
    await (await arrived).finished();
    await page.getByTestId("task-title").first().click();
    await expect(page.getByTestId("log-viewer")).toContainText("one");
    expect(errors).toEqual([]);
});

test("should say that a task didn't run instead of asking for its log", async ({ page, wake }) => {
    const job = await wake.createJob(`
tasks:
  - name: Breaks
    run: exit 1
  - name: Never reached
    run: echo hi
`);
    const id = await wake.runJob(job);
    await wake.waitForBuild(id, "failed");
    const asked = [];
    page.on("request", (request) => asked.push(request.url()));
    await page.goto(`/build/${id}`);
    const task = page.getByTestId("task-title").filter({ hasText: "Never reached" });
    await task.click();
    await expect(page.getByTestId("no-log")).toHaveText("This task didn't run, so it has no log.");
    await expect(page.locator(".notification-content")).toHaveCount(0);
    expect(asked.filter((url) => url.includes(`/log/1`))).toEqual([]);
    await task.click();
    await expect(page.getByTestId("no-log")).toHaveCount(0);
});

test("should show a waiting task's log once it starts", async ({ page, wake }) => {
    const job = await wake.createJob(`
tasks:
  - name: Slow
    run: sleep 2
  - name: Next
    run: echo hello from next
`);
    const id = await wake.runJob(job);
    await page.goto(`/build/${id}`);
    await page.getByTestId("task-title").filter({ hasText: "Next" }).click();
    await expect(page.getByTestId("no-log")).toHaveText("This task hasn't started. Its log shows here once it does.");
    await expect(page.getByTestId("log-viewer").filter({ hasText: "hello from next" })).toBeVisible();
    await expect(page.getByTestId("no-log")).toHaveCount(0);
});
