import { test, expect } from "./fixtures.js";

// The step outline: where a build is, and a click to any of its steps

const lines = (text, n) => `for i in $(seq 1 ${n}); do echo "${text} $i"; done`;
const outline = (page) => page.getByTestId("step-outline");
const step = (page, name) => page.getByTestId("outline-step").filter({ hasText: name });
const row = (page, id) => page.locator(`[data-step="${id}"]`);

// Steps 1 to 6 with 30 lines each, a seventh that waits for the gate, then
// three more: longer than any window
async function runningBuild(page, wake, size) {
    await page.setViewportSize(size);
    const gate = await wake.gate();
    const before = [1, 2, 3, 4, 5, 6].map((n) => `  - name: Step ${n}\n    run: ${lines(`step ${n} line`, 30)}`);
    const after = [8, 9, 10].map((n) => `  - name: Step ${n}\n    run: echo ${n}`);
    const job = await wake.createJob(`tasks:\n${before.join("\n")}\n  - name: Waits\n    run: ${gate.command}\n${after.join("\n")}\n`);
    const id = await wake.runJob(job);
    await wake.livePage(`/build/${id}`);
    await expect(page.getByTestId("outline-current")).toContainText("Step 7 of 10");
    return { id, gate };
}

test("should say where a running build is and open any step from the rail", async ({ page, wake }) => {
    const { id, gate } = await runningBuild(page, wake, { width: 1600, height: 900 });
    await expect(outline(page)).toHaveAttribute("data-variant", "rail");
    await expect(page.getByTestId("outline-current")).toContainText("Waits");
    await expect(step(page, "Waits")).toHaveAttribute("aria-current", "step");

    // Another step opens, and the page stays there
    await step(page, "Step 2").click();
    await expect(row(page, 1).getByTestId("log-viewer")).toBeVisible();
    await expect(row(page, 1).getByTestId("task-title")).toBeInViewport();
    await expect(step(page, "Step 2")).toHaveClass(/\bhere\b/);
    // The address names it, next to the running task
    await expect(page).toHaveURL(/#t1,t6$/);
    await page.waitForTimeout(600);
    await expect(row(page, 1).getByTestId("task-title")).toBeInViewport();

    // The current step follows the build again
    await page.getByTestId("outline-current").click();
    await expect(page.getByTestId("log-follow")).toBeChecked();
    await expect(row(page, 6).getByTestId("log-viewer")).toBeInViewport();

    await gate.release();
    await wake.waitForBuild(id);
    await expect(page.getByTestId("outline-current")).toContainText("All 10 steps done");
});

test("should collapse the rail to a strip, and remember it", async ({ page, wake }) => {
    const { id, gate } = await runningBuild(page, wake, { width: 1600, height: 900 });
    const main = page.locator(".build-main");
    const wide = (await main.boundingBox()).width;

    await page.getByTestId("outline-collapse").click();
    await expect(outline(page)).toHaveAttribute("data-variant", "strip");
    await expect(page.getByTestId("outline-list")).toHaveCount(0);
    await expect(page.getByTestId("outline-current")).toHaveText("7/10");
    expect((await main.boundingBox()).width).toBeGreaterThan(wide + 150);
    // Its bar still goes to a step
    await outline(page)
        .getByRole("button", { name: /^2\. Step 2 · / })
        .click();
    await expect(row(page, 1).getByTestId("task-title")).toBeInViewport();

    // The browser remembers it, but a narrow window still gets the box
    await page.reload();
    await expect(outline(page)).toHaveAttribute("data-variant", "strip");
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(outline(page)).toHaveAttribute("data-variant", "box");
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect(outline(page)).toHaveAttribute("data-variant", "strip");

    await gate.release();
    await wake.waitForBuild(id);
    await expect(page.getByTestId("outline-current")).toHaveText("✓");
    await page.getByTestId("outline-expand").click();
    await expect(outline(page)).toHaveAttribute("data-variant", "rail");
    await page.reload();
    await expect(page.getByTestId("outline-current")).toContainText("All 10 steps done");
});

test("should go to the failure at the top from the outline of a failed build", async ({ page, wake }) => {
    await page.setViewportSize({ width: 1600, height: 800 });
    const tasks = [1, 2, 3, 4, 5, 6, 7].map((n) => `  - name: Step ${n}\n    run: ${lines(`step ${n} line`, 30)}${n === 5 ? "; exit 3" : ""}`);
    const id = await wake.runJob(await wake.createJob(`tasks:\n${tasks.join("\n")}\n`));
    await wake.openBuild(id, "failed");
    await expect(page.getByTestId("outline-current")).toContainText("Failed at step 5 of 7");
    await expect(step(page, "Step 5")).toHaveClass(/\bhere\b/);

    const failure = page.getByTestId("task-failed").getByRole("heading");
    await step(page, "Step 7").click();
    await expect(row(page, 6).getByTestId("no-log")).toHaveText("This task didn't run, so it has no log.");
    await expect(failure).not.toBeInViewport();
    await page.getByTestId("outline-current").click();
    await expect(failure).toBeInViewport();
    // Its log is the one at the top, not a second one in the list
    await expect(page.getByTestId("tasks").getByTestId("log-viewer")).toHaveCount(0);
});

test("should be a box in a narrow window, with the steps on request", async ({ page, wake }) => {
    const { gate } = await runningBuild(page, wake, { width: 800, height: 700 });
    await expect(outline(page)).toHaveAttribute("data-variant", "box");
    const list = page.getByTestId("outline-list");
    await expect(list).toHaveCount(0);

    await page.getByTestId("outline-toggle").click();
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await page.getByTestId("outline-toggle").click();
    await step(page, "Step 2").click();
    await expect(list).toHaveCount(0);
    await expect(row(page, 1).getByTestId("log-viewer")).toBeVisible();
    await expect(row(page, 1).getByTestId("task-title")).toBeInViewport();

    // The button that follows the build again stays above the box
    const pill = page.getByTestId("follow-pill");
    await expect(pill).toBeInViewport();
    const [a, b] = [await pill.boundingBox(), await page.locator(".so-card").boundingBox()];
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    await gate.release();
});

test("should fit the window, folding steps far from the one in view", async ({ page, wake }) => {
    await page.setViewportSize({ width: 1366, height: 640 });
    const tasks = Array.from({ length: 24 }, (_, i) => `  - name: Step ${i + 1}\n    run: echo ${i + 1}`);
    const id = await wake.runJob(await wake.createJob(`tasks:\n${tasks.join("\n")}\n`));
    await wake.openBuild(id);
    await expect(outline(page)).toHaveAttribute("data-variant", "rail");
    const box = await outline(page).boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(640);
    const more = page.getByTestId("outline-more").last();
    await expect(more).toHaveText(/Steps \d+–24/);
    const shown = await page.getByTestId("outline-step").count();
    await more.click();
    await expect(page.getByTestId("outline-step")).not.toHaveCount(shown);
    await step(page, "Step 24").click();
    await expect(row(page, 23).getByTestId("task-title")).toBeInViewport();
});

test("should leave out the outline when every step fits the window", async ({ page, wake }) => {
    const tasks = [1, 2, 3, 4, 5].map((n) => `  - name: Step ${n}\n    run: echo ${n}`);
    const id = await wake.runJob(await wake.createJob(`tasks:\n${tasks.join("\n")}\n`));
    await wake.openBuild(id);
    await expect(page.getByTestId("task-title")).toHaveCount(5);
    await expect(outline(page)).toHaveCount(0);
});
