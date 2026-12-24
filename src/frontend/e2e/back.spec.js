import { test, expect } from "./fixtures.js";

// Back returns to the list the user came from, with the same items at the
// same place, at every width of the window

const FAST = "tasks:\n  - name: Talk\n    run: echo hi\n";

async function runBuilds(wake, name, count) {
    const ids = [];
    for (let i = 0; i < count; i++) {
        ids.unshift(await wake.runJob(name));
    }
    for (const id of ids) {
        await wake.waitForBuild(id);
    }
    return ids;
}

const rows = (page) => page.getByTestId("feed-container").locator("[data-cy-build]");
const scrollY = (page) => page.evaluate(() => window.scrollY);

for (const width of [1300, 1600]) {
    test(`should return to the feed's loaded builds and place with Back, at ${width} px`, async ({ page, wake }) => {
        const name = await wake.createJob(FAST);
        const ids = await runBuilds(wake, name, 22);
        await page.setViewportSize({ width, height: 600 });
        await page.goto("/jobs");
        await page.getByTestId("nav-feed").click();
        // The jobs page has a search too, and shows until this one has loaded
        await expect(page.getByTestId("feed-container")).toBeVisible();
        await page.getByTestId("filter").fill(name);
        await expect(rows(page)).toHaveCount(15);
        await page.getByTestId("more").click();
        await expect(rows(page)).toHaveCount(22);
        const row = page.locator(`[data-cy-build="${ids[17]}"]`);
        await row.scrollIntoViewIfNeeded();
        const before = await scrollY(page);
        expect(before).toBeGreaterThan(300);
        await row.getByTestId("open-build-button").click();
        await expect(page.locator("h1.title")).toBeVisible();
        expect(await scrollY(page)).toBe(0);

        await page.goBack();
        await expect(rows(page)).toHaveCount(22);
        await expect(page.getByTestId("filter")).toHaveValue(name);
        await expect.poll(async () => Math.abs((await scrollY(page)) - before)).toBeLessThan(5);

        // Once more is the page before the feed, however the build opened
        await page.goBack();
        await expect(page).toHaveURL(`${wake.url}/jobs`);
    });
}

test("should close a build beside the feed with one Back after going through several", async ({ page, wake }) => {
    const name = await wake.createJob(FAST);
    const ids = await runBuilds(wake, name, 4);
    await page.setViewportSize({ width: 1600, height: 900 });
    await wake.showFeed(name);
    await page.locator(`[data-cy-build="${ids[0]}"]`).getByTestId("open-build-button").click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("build-pane")).toContainText(`#${ids[2]}`);
    await page.goBack();
    await expect(page.getByTestId("build-pane")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(4);
    // Esc goes the same way back, so it leaves no step behind
    const length = await page.evaluate(() => window.history.state.position);
    await page.locator(`[data-cy-build="${ids[1]}"]`).getByTestId("open-build-button").click();
    await expect(page.getByTestId("build-pane")).toContainText(`#${ids[1]}`);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("build-pane")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.history.state.position)).toBe(length);
});

test("should show what happened to the feed's builds while the user was away", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`tasks:\n  - name: Wait\n    run: ${gate.command}\n`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");
    await wake.showFeed(name);
    await page.locator(`[data-cy-build="${id}"]`).getByTestId("open-build-button").click();
    await expect(page.locator("h1.title")).toBeVisible();
    await gate.release();
    await wake.waitForBuild(id);
    const next = await wake.runJob(name);
    await page.goBack();
    await expect(page.locator(`[data-cy-build="${id}"]`).getByLabel("finished")).toBeVisible();
    await expect(page.locator(`[data-cy-build="${next}"]`)).toBeVisible();
});

test("should start the feed afresh from the menu", async ({ page, wake }) => {
    const name = await wake.createJob(FAST);
    await runBuilds(wake, name, 1);
    await wake.showFeed(name);
    await page.getByTestId("nav-jobs").click();
    await page.getByTestId("nav-feed").click();
    await expect(page.getByTestId("filter")).toHaveValue("");
});

test("should return to the same place in the jobs with Back", async ({ page, wake }) => {
    const names = [];
    for (let i = 0; i < 14; i++) {
        names.push(await wake.createJob(FAST));
    }
    await page.setViewportSize({ width: 1300, height: 500 });
    await page.goto("/jobs");
    const last = page.getByTestId(names.sort().at(-1));
    await last.scrollIntoViewIfNeeded();
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(100);
    await last.locator(".job-name").click();
    await expect(page.getByTestId("job-insights-tab")).toBeVisible();
    await page.goBack();
    await expect(last).toBeInViewport();
    expect(Math.abs((await scrollY(page)) - before)).toBeLessThan(5);
});
