import { test, expect } from "./fixtures.js";

// Following a running build: the page keeps the newest line in sight, task
// after task, until the user looks at something else

const scrollY = (page) => page.evaluate(() => window.scrollY);
const lines = (text, n) => `for i in $(seq 1 ${n}); do echo "${text} $i"; done`;

// Eight tasks of 30 lines, more than fit in the window, then one that goes on
async function longBuild(page, wake, { last = "while true; do echo more; sleep 0.05; done" } = {}) {
    await page.setViewportSize({ width: 1200, height: 700 });
    const gate = await wake.gate();
    const tasks = [1, 2, 3, 4].map((n) => `  - name: Step ${n}\n    run: ${lines(`step ${n} line`, 30)}`);
    const job = await wake.createJob(`tasks:\n  - name: Wait\n    run: ${gate.command}\n${tasks.join("\n")}\n  - name: Goes on\n    run: ${last}\n`);
    const id = await wake.runJob(job);
    await wake.livePage(`/build/${id}`);
    return { id, gate };
}

const lastLog = (page) => page.getByTestId("log-viewer").last();
const follow = (page) => page.getByTestId("log-follow");

test("should keep the running task in sight, task after task", async ({ page, wake }) => {
    const { gate } = await longBuild(page, wake);
    await expect(follow(page)).toBeChecked();
    // Everything is in sight, so nothing moves
    expect(await scrollY(page)).toBe(0);
    await gate.release();
    await expect(lastLog(page).getByText("more").last()).toBeInViewport();
    expect(await scrollY(page)).toBeGreaterThan(500);
    await expect(follow(page)).toHaveCount(1);
    await expect(follow(page)).toBeInViewport();
    await expect(page.getByTestId("follow-pill")).toHaveCount(0);
});

test("should keep the end in sight when the logs above it come later", async ({ page, wake }) => {
    // The running task prints its lines at once, then none that would move
    // the page again
    const quiet = await wake.gate();
    const held = [];
    await page.route(/\/log\/[1-4]\?/, (route) => new Promise((go) => held.push(go)).then(() => route.continue()));
    const { gate } = await longBuild(page, wake, { last: `${lines("last", 30)}; ${quiet.command}` });
    await gate.release();
    const last = lastLog(page).getByText("last 30");
    await expect(last).toBeInViewport();
    await expect.poll(() => held.length).toBeGreaterThanOrEqual(4);
    const came = [1, 2, 3, 4].map((n) => page.waitForResponse((response) => response.url().includes(`/log/${n}?`)));
    held.forEach((go) => go());
    await Promise.all(came);
    await page.waitForTimeout(500);
    await expect(last).toBeInViewport();
    await expect(follow(page)).toBeChecked();

    await page.setViewportSize({ width: 1200, height: 450 });
    await expect(last).toBeInViewport();
    await quiet.release();
});

test("should stop following while the user reads above, and go on from the button or the log's end", async ({ page, wake }) => {
    const { gate } = await longBuild(page, wake);
    await gate.release();
    await expect(lastLog(page).getByText("more").last()).toBeInViewport();
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -900);
    const pill = page.getByTestId("follow-pill");
    await expect(pill).toHaveText(/Follow Goes on.*· [\d,]+ new lines/);
    await expect(pill).toBeInViewport();
    await expect(follow(page)).not.toBeChecked();
    const reading = await scrollY(page);
    await page.waitForTimeout(800);
    expect(await scrollY(page)).toBe(reading);

    await pill.click();
    await expect(pill).toHaveCount(0);
    await expect(follow(page)).toBeChecked();
    await expect(lastLog(page).getByText("more").last()).toBeInViewport();

    // Scrolling back to the end does the same
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -900);
    await expect(pill).toBeVisible();
    await page.mouse.wheel(0, 3000);
    await expect(follow(page)).toBeChecked();
    await expect(pill).toHaveCount(0);
});

test("should follow a whole log as it grows", async ({ page, wake }) => {
    const { gate } = await longBuild(page, wake, { last: `${lines("early", 200)}; while true; do echo more; sleep 0.05; done` });
    await gate.release();
    await expect(lastLog(page).getByText("more").last()).toBeInViewport();
    await lastLog(page).getByTestId("log-show-all").click();
    await expect(lastLog(page).getByTestId("log-show-end")).toBeVisible();
    const start = await scrollY(page);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(start + 100);
    await expect(follow(page)).toBeChecked();
});

test("should remember that the user turned following off", async ({ page, wake }) => {
    const { gate } = await longBuild(page, wake);
    await follow(page).click();
    await expect(follow(page)).not.toBeChecked();
    await page.reload();
    await expect(follow(page)).not.toBeChecked();
    await gate.release();
    await expect(page.getByTestId("follow-pill")).toContainText("Follow Goes on");
    expect(await scrollY(page)).toBe(0);
    await page.keyboard.press("Control+Alt+f");
    await expect(lastLog(page).getByText("more").last()).toBeInViewport();
    await page.reload();
    await expect(follow(page)).toBeChecked();
});

test("should stay with the log of another task that the user opens", async ({ page, wake }) => {
    const { gate } = await longBuild(page, wake);
    await gate.release();
    await expect(lastLog(page).getByText("more").last()).toBeInViewport();
    // The running tasks opened their logs; close one and open it again
    const step = page.getByTestId("task-title").filter({ hasText: "Step 1" });
    await step.click();
    await expect(step).toHaveAttribute("aria-expanded", "false");
    await step.click();
    await expect(step).toHaveAttribute("aria-expanded", "true");
    await expect(follow(page)).not.toBeChecked();
    await page.waitForTimeout(500);
    await expect(step).toBeInViewport();
});

test("should show the failure when the task it follows fails", async ({ page, wake }) => {
    // The task fails once the page followed it to its end, however slowly
    // the page gets there
    const fail = await wake.gate();
    const { id, gate } = await longBuild(page, wake, { last: `${lines("last", 30)}; ${fail.command}; exit 1` });
    await gate.release();
    await expect(lastLog(page).getByText("last 30")).toBeInViewport();
    await fail.release();
    await wake.waitForBuild(id, "failed");
    await expect(page.getByTestId("task-failed").locator(".cm-line", { hasText: /last 1$/ })).toBeInViewport();
    await expect.poll(() => scrollY(page)).toBe(0);
});

test("should open a task's log also while the logs are hidden", async ({ page, wake }) => {
    const id = await wake.runJob(await wake.createJob("tasks:\n  - name: Talk\n    run: echo hello\n"));
    await wake.waitForBuild(id);
    await page.goto(`/build/${id}`);
    await expect(page.getByTestId("search-all")).toBeVisible();
    await page.keyboard.press("Control+Alt+h");
    await expect(page.getByTestId("search-all")).toHaveCount(0);
    await page.getByTestId("task-title").click();
    await expect(page.getByTestId("log-viewer")).toContainText("hello");
});
