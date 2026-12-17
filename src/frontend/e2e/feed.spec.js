import { test, expect } from "./fixtures.js";
import { randomUUID } from "node:crypto";

test("should open the builds page", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("a[href='/']").filter({ hasText: "Builds" })).toBeVisible();
    await expect(page.locator("a[href='/jobs']")).toContainText("Jobs");
    await expect(page.locator("a[href='/settings']")).toContainText("Settings");
});

test("should filter builds", async ({ page, wake }) => {
    const name = await wake.createJob();
    await wake.showFeed(name);
    await expect(page.getByTestId("no-builds-found")).toContainText("No builds found");
    await page.getByTestId("filter").fill("");
    await wake.runJob(name);
    await page.getByTestId("filter").fill(name);
    await expect(page.getByTestId("feed-container").locator("[data-cy-build]")).toHaveCount(1);
    await expect(page.getByTestId("filtered-updates")).toBeHidden();
});

test("should hide updates when filter is active", async ({ page, wake }) => {
    const name = await wake.createJob();
    const otherName = await wake.createJob();
    await wake.showFeed(name);
    await wake.runJob(name);
    await expect(page.getByTestId("feed-container").locator("[data-cy-build]")).toHaveCount(1);
    await wake.runJob(otherName);
    await expect(page.getByTestId("filtered-updates")).toBeVisible();
    await expect(page.getByTestId("feed-container").locator("[data-cy-build]")).toHaveCount(1);
});

test("should keep showing new builds that match a search with prefixes", async ({ page, wake }) => {
    const value = `minsk-${randomUUID()}`;
    const name = await wake.createJob(`
desc: Prefix search
params:
  - CITY: ""
tasks:
  - name: Print env
    run: env
`);
    await wake.showFeed(`+name:${name} +CITY:${value}`);
    await wake.runJob(name, { CITY: value });
    await expect(page.getByTestId("feed-container").locator("[data-cy-build]")).toHaveCount(1);
    await expect(page.getByTestId("filtered-updates")).toBeHidden();
    // a build the search doesn't match is still left out
    await wake.runJob(name, { CITY: "elsewhere" });
    await expect(page.getByTestId("filtered-updates")).toBeVisible();
    await expect(page.getByTestId("feed-container").locator("[data-cy-build]")).toHaveCount(1);
});

test("should filter jobs with params", async ({ page, wake }) => {
    const value = `brest-${randomUUID()}`;
    const name = await wake.createJob(`
desc: Test env variables
params:
  - bereza: ${value}
tasks:
  - name: Print env
    run: env
`);
    await wake.runJob(name);
    await wake.showFeed(value);
    await expect(page.getByTestId("feed-container").locator("[data-cy-build]")).toHaveCount(1);
});

test("should show the params a build changed with their names, three at first", async ({ page, wake }) => {
    const name = await wake.createJob(`
desc: Test env variables
params:
  - param1: ok0
  - param2: ok1
  - param3: ok2
  - param4: ok3
  - param5: ok4
  - param6: ok5
tasks:
  - name: Print env
    run: env
`);
    await wake.runJob(name, { param1: "new0", param2: "new1", param3: "new2", param4: "new3", param5: "new4", param6: "new5" });
    await wake.showFeed(name);
    await expect(page.getByTestId("params-value")).toHaveText([/^param1\s*new0$/, /^param2\s*new1$/, /^param3\s*new2$/]);
    // A click shows the rest, another hides them again
    const more = page.getByTestId("more-tags");
    await expect(more).toHaveText("+3");
    await more.click();
    await expect(page.getByTestId("tag-value")).toHaveText(["new0", "new1", "new2", "new3", "new4", "new5"]);
    await more.click();
    await expect(page.getByTestId("tag-value")).toHaveCount(3);
    await expect(page).toHaveURL(/\/\?q=/);
});

test("should show only the params that differ from the job's defaults", async ({ page, wake }) => {
    const name = await wake.createJob(`
desc: Test env variables
params:
  - COMMIT: ""
  - BRANCH: main
  - SUITE: all
  - AUTHOR: nobody
tasks:
  - name: Print env
    run: env
`);
    await wake.runJob(name, { COMMIT: "abc123", AUTHOR: "alice" });
    await wake.showFeed(name);
    await expect(page.getByTestId("tag-value")).toHaveText(["abc123", "alice"]);
    // The name and the full value show on hover
    await expect(page.getByTestId("params-value").first()).toHaveAttribute("data-tip", "COMMIT: abc123");
});

test("should show the labels first, and a commit hash short", async ({ page, wake }) => {
    const commit = "3f9c2a1e5d4b8a0c7f6e2d1b9a8c7f6e5d4b3a2c";
    const name = await wake.createJob(`
desc: Labels
labels: [BRANCH, AUTHOR]
params:
  - COMMIT: ""
  - AUTHOR: unknown
  - BRANCH: main
tasks:
  - name: Print env
    run: env
`);
    await wake.runJob(name, { COMMIT: commit, AUTHOR: "alice", BRANCH: "T-4821-fix-login" });
    await wake.showFeed(name);
    await expect(page.getByTestId("params-value")).toHaveText([/^branch\s*T-4821-fix-login$/, /^author\s*alice$/, /^COMMIT\s*3f9c2a1$/]);
    // A label's value searches by its name
    await page.getByTestId("params-value").first().click();
    await expect(page.getByTestId("filter")).toHaveValue("+branch=T-4821-fix-login");
});

test("should say what a build of the job's default branch built", async ({ page, wake }) => {
    const name = await wake.createJob(`
desc: Labels
labels: [BRANCH, AUTHOR]
params:
  - AUTHOR: unknown
  - BRANCH: main
tasks:
  - name: hello
    run: echo hello
`);
    await wake.runJob(name);
    await wake.showFeed(name);
    await expect(page.getByTestId("params-value")).toHaveText([/^branch\s*main$/]);
});

test("should copy a tag's value without searching for it", async ({ page, context, wake }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const commit = "3f9c2a1e5d4b8a0c7f6e2d1b9a8c7f6e5d4b3a2c";
    const name = await wake.createJob(`
desc: Copy
params:
  - COMMIT: ""
  - SUITE: all
tasks:
  - name: hello
    run: echo hello
`);
    await wake.runJob(name, { COMMIT: commit, SUITE: "unit" });
    await wake.showFeed(name);
    const copy = page.getByTestId("copy-value").first();
    await expect(copy).toHaveCSS("opacity", "0");
    await page.getByTestId("params-value").first().hover();
    await expect(copy).toHaveCSS("opacity", "1");
    await copy.click();
    // The whole value, not the short one the tag shows
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(commit);
    await expect(page.getByTestId("filter")).toHaveValue(name);
});

test("should show builds under the day they were created", async ({ page, wake }) => {
    const name = await wake.createJob();
    const older = await wake.runJob(name);
    const newer = await wake.runJob(name);
    await wake.waitForBuild(newer);
    // The older one as if it was created the day before
    await page.route("**/api/feed?*", async (route) => {
        const response = await route.fetch();
        const builds = (await response.json()) || [];
        for (const build of builds.filter((b) => b.id === older)) {
            build.queuedAt = new Date(new Date(build.queuedAt).getTime() - 24 * 3600 * 1000).toISOString();
        }
        await route.fulfill({ response, json: builds });
    });
    await wake.showFeed(name);
    const days = page.getByTestId("feed-day");
    await expect(days).toHaveCount(2);
    await expect(days.first().getByRole("heading")).toHaveText("Today");
    await expect(days.first().locator("[data-cy-build]")).toHaveAttribute("data-cy-build", String(newer));
    await expect(days.last().getByRole("heading")).toHaveText("Yesterday");
    await expect(days.last().locator("[data-cy-build]")).toHaveAttribute("data-cy-build", String(older));
});

test("should say where a queued build waits", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`
desc: Queue place
tasks:
  - name: Wait
    run: ${gate.command}
concurrency: 1
`);
    await wake.runJob(name);
    const queued = await wake.runJob(name);
    await wake.showFeed(name);
    const row = page.locator(`[data-cy-build="${queued}"]`);
    await expect(row.getByTestId("queue-place")).toHaveText(/^\d+(st|nd|rd|th) in queue$/);
    await expect(row.getByTestId("started-ago")).toHaveText(/^waiting \d+s$/);
    await gate.release();
});

test("should run a build again with its params", async ({ page, wake }) => {
    const name = await wake.createJob(`
desc: Run again
params:
  - TARGET: staging
tasks:
  - name: Print env
    run: env
`);
    const first = await wake.runJob(name, { TARGET: "prod" });
    await wake.waitForBuild(first);
    await wake.showFeed(name);
    const builds = page.locator("[data-cy-build]");
    await expect(builds).toHaveCount(1);
    await builds.first().getByTestId("run-again-button").click();
    // The same form as on the build's page: nothing runs until it is sent
    await expect(page.getByTestId("run-param-TARGET")).toHaveValue("prod");
    await expect(page).toHaveURL(/\/\?q=/);
    await expect(builds).toHaveCount(1);
    await page.getByTestId("start-job-confirm").click();
    await expect(page.locator(".notification-content")).toContainText(`${name} has been scheduled`);
    await expect(builds).toHaveCount(2);
    await expect(builds.first().getByTestId("tag-value")).toHaveText(["prod"]);
    // A finished build can't be aborted, nor a running one run again
    await expect(builds.last().getByTestId("abort-build-button")).toHaveCount(0);
});

test("should show long names and branches in full where the row has room", async ({ page, wake }) => {
    const name = await wake.createJob(`
labels: [BRANCH]
params:
  - BRANCH: main
  - SELECTED_SERVERS_PATTERN: ""
tasks: []
`);
    await wake.waitForBuild(await wake.runJob(name, { BRANCH: "cobalt-proxy-wait-backend", SELECTED_SERVERS_PATTERN: "00" }), "finished");
    await wake.showFeed(name);
    const row = page.locator("[data-cy-build]");
    const isCut = (cell) => cell.evaluate((el) => el.scrollWidth > el.clientWidth);
    await expect(row.getByTestId("tag-name")).toHaveText(["branch", "SELECTED_SERVERS_PATTERN"]);
    for (const cell of await row.getByTestId("tag-name").all()) expect(await isCut(cell)).toBe(false);
    // A phone shows one tag, on a line of its own
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row.getByTestId("tag-value")).toHaveText(["cobalt-proxy-wait-backend"]);
    expect(await isCut(row.getByTestId("tag-value"))).toBe(false);
});

test("should open a build from anywhere on its row", async ({ page, wake }) => {
    const name = await wake.createJob();
    const id = await wake.runJob(name);
    await wake.showFeed(name);
    await page.locator(`[data-cy-build="${id}"] [data-cy=duration]`).click();
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
});

test("should preserve filter after reload", async ({ page, wake }) => {
    const name = await wake.createJob(undefined, `job with spaces ${Date.now()}`);
    const id = await wake.runJob(name);
    const filter = `"${name}"`;
    await wake.showFeed(filter);
    await expect(page.getByTestId("open-build-button")).toHaveCount(1);
    await page.getByTestId("open-build-button").click();
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await page.goBack();
    await expect(page.getByTestId("open-build-button")).toHaveCount(1);
    await expect(page.getByTestId("filter")).toHaveValue(filter);
    await page.reload();
    await expect(page.getByTestId("filter")).toHaveValue(filter);
    await expect(page.getByTestId("open-build-button")).toHaveCount(1);
});

test("should start job immediately", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`
desc: Queue bypass test
tasks:
  - name: Wait for test
    run: ${gate.command}
concurrency: 1
`);
    const first = await wake.runJob(name);
    const second = await wake.runJob(name);
    await wake.showFeed(name);
    const firstStatus = page.locator(`[data-cy-build="${first}"] [data-cy-status]`);
    const secondStatus = page.locator(`[data-cy-build="${second}"] [data-cy-status]`);
    await expect(firstStatus).toHaveAttribute("data-cy-status", "running");
    await expect(secondStatus).toHaveAttribute("data-cy-status", "pending");
    await page.locator(`[data-cy-build="${second}"]`).getByTestId("build-menu").click();
    await page.getByTestId("start-build-button").click();
    await expect(secondStatus).toHaveAttribute("data-cy-status", "running");
    await expect(firstStatus).toHaveAttribute("data-cy-status", "running");
    await gate.release();
    await wake.waitForBuild(first);
    await wake.waitForBuild(second);
});

test("should keep the filter in the address bar", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("filter").fill("status:failed env:a b");
    await expect(page).toHaveURL(/\?q=/);
    await page.reload();
    await expect(page.getByTestId("filter")).toHaveValue("status:failed env:a b");
    await page.getByTestId("filter").fill("");
    await expect(page).not.toHaveURL(/[?&](q|filter)=/);
});

test("should filter by a build's parameter when it is clicked", async ({ page, wake }) => {
    // Short enough to be shown in full
    const target = `prod-${randomUUID().slice(0, 8)}`;
    const name = await wake.createJob(`desc: Params\nparams:\n  - TARGET: staging\ntasks:\n  - name: hello\n    run: echo hello\n`);
    await wake.showFeed(name);
    // The feed leaves out params at their default
    await wake.runJob(name, { TARGET: `${target}-fix` });
    await wake.runJob(name, { TARGET: target });
    const builds = page.getByTestId("feed-container").locator("[data-cy-build]");
    await expect(builds).toHaveCount(2);

    // The search finds the value exactly, so not the build with -fix
    await builds.getByTestId("tag-value").getByText(target, { exact: true }).click();
    await expect(page.getByTestId("filter")).toHaveValue(`+target=${target}`);
    await expect(builds).toHaveCount(1);
    // Ctrl+click adds the parameter once
    await builds
        .getByTestId("tag-value")
        .getByText(target, { exact: true })
        .click({ modifiers: ["Control"] });
    await expect(page.getByTestId("filter")).toHaveValue(`+target=${target}`);
});

test("should show the filter in the address bar encoded once", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("filter").fill("status:failed env:a b");
    await expect(page).toHaveURL(/\?q=status:failed\+env:a\+b$/);
    await page.reload();
    await expect(page.getByTestId("filter")).toHaveValue("status:failed env:a b");
});

test("should keep a filter with escapes and percent signs as typed", async ({ page }) => {
    const filter = "TARGET:a%2Fb name:100%25 50%";
    await page.goto("/");
    await page.getByTestId("filter").fill(filter);
    await expect(page).toHaveURL(/\?q=/);
    await page.reload();
    await expect(page.getByTestId("filter")).toHaveValue(filter);
});

test("should open a feed link with the filter encoded twice, as wakeci wrote it before", async ({ page }) => {
    await page.goto("/?filter=status%253Afailed%2520env%253Aa%2520b");
    await expect(page.getByTestId("filter")).toHaveValue("status:failed env:a b");
    // The address bar moves to the new parameter
    await expect(page).toHaveURL(/\/\?q=status:failed\+env:a\+b$/);
});

test("should open an old feed link with a percent sign", async ({ page }) => {
    // What wakeci wrote before for name:100%
    await page.goto("/?filter=name%253A100%2525");
    await expect(page.getByTestId("filter")).toHaveValue("name:100%");
});

test("should take q over an old filter parameter", async ({ page }) => {
    await page.goto("/?q=env:new&filter=env%253Aold");
    await expect(page.getByTestId("filter")).toHaveValue("env:new");
    await expect(page).toHaveURL(/\/\?q=env:new$/);
});

test("should load older builds with before", async ({ page, wake }) => {
    const name = await wake.createJob(`
desc: Paging
tasks:
  - name: Nothing
    run: "true"
`);
    // One more than the first page, which has 15
    const ids = [];
    for (let i = 0; i < 16; i++) {
        ids.push(await wake.runJob(name));
    }
    await wake.showFeed(name);
    const builds = page.getByTestId("feed-container").locator("[data-cy-build]");
    await expect(builds).toHaveCount(15);
    const more = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/feed" && request.url().includes("before="));
    await page.getByTestId("more").click();
    expect(new URL((await more).url()).searchParams.get("before")).toBe(String(ids[1]));
    await expect(builds).toHaveCount(16);
    await expect(page.locator(`[data-cy-build="${ids[0]}"]`)).toBeVisible();
    await expect(page.getByTestId("more")).toBeHidden();
});

// F9: on a wide window a build opens beside the feed, which keeps its search
test("should show a build beside the feed on a wide window", async ({ page, wake }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const name = await wake.createJob();
    const first = await wake.runJob(name);
    const second = await wake.runJob(name);
    await wake.waitForBuild(first);
    await wake.waitForBuild(second);
    await wake.showFeed(name);
    await page.locator(`[data-cy-build="${second}"]`).getByTestId("open-build-button").click();
    await expect(page).toHaveURL(new RegExp(`[?&]build=${second}(&|$)`));
    await expect(page.getByTestId("build-pane")).toContainText(`#${second}`);
    await expect(page.getByTestId("page-title")).toHaveText("Builds");
    await expect(page.locator(`[data-cy-build="${second}"]`)).toHaveAttribute("aria-current", "true");
    // Down moves to the next, older build
    await page.keyboard.press("ArrowDown");
    await expect(page).toHaveURL(new RegExp(`[?&]build=${first}(&|$)`));
    // The address names both, so a reload shows them again
    await page.reload();
    await expect(page.getByTestId("build-pane")).toContainText(`#${first}`);
    await expect(page.getByTestId("filter")).toHaveValue(name);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("build-pane")).toHaveCount(0);
    await expect(page).not.toHaveURL(/build=/);
});

// Only the page scrolls, and with it the build: the list shows the builds
// that fit, and buttons for the others
test("should keep the list in sight, with whole builds only, while the page scrolls a build beside it", async ({ page, wake }) => {
    await page.setViewportSize({ width: 1600, height: 560 });
    const name = await wake.createJob(`
tasks:
  - name: Long
    run: for i in $(seq 1 300); do echo "line $i"; done; exit 1
`);
    const ids = [];
    for (let i = 0; i < 12; i++) {
        ids.unshift(await wake.runJob(name));
    }
    for (const id of ids) {
        await wake.waitForBuild(id, "failed");
    }
    await wake.showFeed(name);
    await page.locator(`[data-cy-build="${ids[0]}"]`).getByTestId("open-build-button").click();
    await expect(page.getByTestId("build-pane")).toContainText(`#${ids[0]}`);
    const list = page.getByTestId("feed-container");
    const shown = () => list.locator("[data-cy-build]").evaluateAll((rows) => rows.map((row) => Number(row.dataset.cyBuild)));
    const fits = async () => {
        const end = await list.evaluate((el) => el.getBoundingClientRect().bottom);
        return list.locator("[data-cy-build]").evaluateAll((rows, end) => rows.every((row) => row.getBoundingClientRect().bottom <= end + 1), end);
    };
    await expect.poll(async () => (await shown()).length).toBeLessThan(12);
    const first = await shown();
    expect(first).toEqual(ids.slice(0, first.length));
    expect(await fits()).toBe(true);

    // The page scrolls the build, and the list stays
    await page.getByTestId("log-show-all").click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(2000);
    await expect(list).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByTestId("filter")).toBeInViewport();

    // Another build starts at its top
    await page.locator(`[data-cy-build="${ids[1]}"]`).getByTestId("open-build-button").click();
    await expect(page.getByTestId("build-pane")).toContainText(`#${ids[1]}`);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await expect(page.getByTestId("list-newer")).toBeDisabled();
    await page.getByTestId("list-older").click();
    await expect.poll(async () => (await shown())[0]).toBe(ids[first.length]);
    expect(await fits()).toBe(true);
    await page.getByTestId("list-newer").click();
    await expect.poll(shown).toEqual(first);

    // The arrow keys take the list with them
    for (let i = 2; i < 10; i++) {
        await page.keyboard.press("ArrowDown");
        await expect(page.locator(`[data-cy-build="${ids[i]}"]`)).toHaveAttribute("aria-current", "true");
        await expect(page.locator(`[data-cy-build="${ids[i]}"]`)).toBeInViewport({ ratio: 1 });
    }
    // Closed, the whole feed is back, at the build
    await page.keyboard.press("Escape");
    await expect(list.locator("[data-cy-build]")).toHaveCount(12);
    await expect(page.locator(`[data-cy-build="${ids[9]}"]`)).toBeInViewport();
});

test("should open a shared feed address with a build as the build's page on a narrow window", async ({ page, wake }) => {
    const name = await wake.createJob();
    const id = await wake.runJob(name);
    await page.goto(`/?build=${id}`);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
});
