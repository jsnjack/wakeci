import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { test, expect } from "./fixtures.js";

// waitForEnd waits until the build's on_* and finally tasks ran, when it
// counts with its duration
async function waitForEnd(page, id) {
    await expect
        .poll(
            async () => {
                const response = await page.request.get(`/api/build/${id}`);
                await expect(response).toBeOK();
                return (await response.json()).status_update.duration > 0;
            },
            { intervals: [50, 100, 200] },
        )
        .toBe(true);
}

// pick chooses an option of a picker (SearchSelect) by typing its name and
// pressing Enter
async function pick(page, cy, text) {
    const input = page.getByTestId(cy);
    await input.click();
    await input.fill(text);
    await input.press("Enter");
}

// A job whose test task fails the first time and passes after
async function flakyJob(wake) {
    const marker = join(wake.dir, `passed-${randomUUID()}`);
    return wake.createJob(`tasks:
  - name: compile
    run: echo ok
  - name: test
    run: if [ -f '${marker}' ]; then exit 0; fi; touch '${marker}'; exit 1
`);
}

test("analytics count a job's builds and open its insights", async ({ page, wake }) => {
    const name = await flakyJob(wake);
    const failed = await wake.runJob(name);
    await wake.waitForBuild(failed, "failed");
    await waitForEnd(page, failed);
    const fixed = await wake.runJob(name);
    await wake.waitForBuild(fixed);
    await waitForEnd(page, fixed);

    // Other tests' builds share the server, so the page shows only this job
    await page.goto(`/analytics?job=${encodeURIComponent(name)}`);
    await expect(page.getByTestId("tile-builds").getByTestId("tile-value")).toHaveText("2");
    await expect(page.getByTestId("tile-success").getByTestId("tile-value")).toHaveText("50.0%");
    await expect(page.getByTestId("status-bar")).toHaveCount(30);
    const row = page.getByTestId(`job-row-${name}`);
    await expect(row.getByTestId("job-success")).toHaveText("50%");
    await expect(row.locator("[data-cy-status=failed]")).toHaveCount(1);
    await expect(row.locator("[data-cy-status=finished]")).toHaveCount(1);
    // Build time is the job's own time; its share is in the bar and the tooltip
    await expect(row.getByTestId("job-build-time")).toHaveText(/^\s*(<1s|\d+s)\s*$/);
    await expect(row.getByTestId("job-build-time")).toHaveAttribute("title", /^100% of all jobs' (<1s|\d+s)$/);

    await row.getByRole("link", { name }).click();
    await expect(page).toHaveURL(`/job/${encodeURIComponent(name)}/insights`);
    await expect(page.getByTestId("task-row-test").getByTestId("task-failed")).toHaveText("1");
    await expect(page.getByTestId("task-row-compile").getByTestId("task-failed")).toHaveText("0");
    await expect(page.getByTestId("stopped-at")).toContainText("test");
    await expect(page.getByTestId("stopped-at")).toContainText("1 of 1");
    await expect(page.getByTestId("insight-flaky").getByTestId("tile-value")).toHaveText("1 of 1");
    await expect(page.getByTestId("task-bar")).toHaveCount(2);

    // A bar opens its build
    await page.getByTestId("task-bar").first().click();
    await expect(page).toHaveURL(`/build/${failed}`);
});

test("the jobs table's build time bars line up whatever the time", async ({ page, wake }) => {
    for (let i = 0; i < 2; i++) {
        const job = await wake.createJob("tasks:\n  - name: hi\n    run: echo hi\n");
        await wake.waitForBuild(await wake.runJob(job));
    }
    // Times as short and as long as a busy server has: 5s and 170h 51m
    const times = [5e9, 615060e9];
    await page.route("**/api/analytics/?*", async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.jobs.forEach((job, i) => (job.buildTime = times[i % 2]));
        await route.fulfill({ response, json });
    });
    await page.goto("/analytics");
    const cells = page.getByTestId("job-build-time");
    await expect(cells.filter({ hasText: "170h 51m" }).first()).toBeVisible();
    await expect(cells.filter({ hasText: /^\s*5s\s*$/ }).first()).toBeVisible();
    const lefts = await cells.locator(".share-bar").evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().left));
    expect(lefts.length).toBeGreaterThan(1);
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThan(1);
});

test("the jobs table marks low success rates", async ({ page, wake }) => {
    const tag = randomUUID().slice(0, 8);
    const rates = { good: 0.97, edge: 0.896, warn: 0.85, bad: 0.6 };
    const names = {};
    for (const key of Object.keys(rates)) {
        names[key] = await wake.createJob("tasks:\n  - name: hi\n    run: echo hi\n", `rate-${tag}-${key}`);
        const id = await wake.runJob(names[key]);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }
    await page.route("**/api/analytics/?*", async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        for (const job of json.jobs) {
            const key = Object.keys(names).find((k) => names[k] === job.name);
            if (key) {
                job.successRate = rates[key];
            }
        }
        await route.fulfill({ response, json });
    });

    await page.goto(`/analytics?search=${tag}`);
    const rate = (key) => page.getByTestId(`job-row-${names[key]}`).getByTestId("job-success").locator(".rate");
    await expect(rate("good")).toHaveText("97%");
    await expect(rate("good")).not.toHaveAttribute("data-cy-tone", /.+/);
    // 89.6% shows as 90%, so it stays plain like the number says
    await expect(rate("edge")).toHaveText("90%");
    await expect(rate("edge")).not.toHaveAttribute("data-cy-tone", /.+/);
    await expect(rate("warn")).toHaveAttribute("data-cy-tone", "warn");
    await expect(rate("bad")).toHaveAttribute("data-cy-tone", "bad");
});

test("analytics filter the jobs table by name", async ({ page, wake }) => {
    const tag = randomUUID().slice(0, 8);
    const deploy = await wake.createJob(`tasks:\n  - name: ok\n    run: "true"\n`, `deploy-${tag}`);
    const tests = await wake.createJob(`tasks:\n  - name: ok\n    run: "true"\n`, `tests-${tag}`);
    for (const name of [deploy, tests]) {
        const id = await wake.runJob(name);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }

    await page.goto("/analytics");
    const search = page.getByTestId("jobs-table-search");
    await search.fill(tag);
    await expect(page.getByTestId(`job-row-${deploy}`)).toBeVisible();
    await expect(page.getByTestId(`job-row-${tests}`)).toBeVisible();
    // Every word must match, in any case
    await search.fill(`${tag} DEPLOY`);
    await expect(page.getByTestId(`job-row-${deploy}`)).toBeVisible();
    await expect(page.getByTestId(`job-row-${tests}`)).toBeHidden();
    await search.fill(`${tag} nothing`);
    await expect(page.getByTestId("jobs-table-none")).toHaveText(`No job matches "${tag} nothing"`);
});

test("time to fix distinguishes no failures, an ongoing failure and past recoveries", async ({ page, wake }) => {
    const marker = join(wake.dir, `alternate-${randomUUID()}`);
    const name = await wake.createJob(`tasks:
  - name: alternate
    run: if [ -f '${marker}' ]; then rm '${marker}'; exit 1; fi; touch '${marker}'
`);
    const run = async (status) => {
        const id = await wake.runJob(name);
        await wake.waitForBuild(id, status);
        await waitForEnd(page, id);
        await page.goto(`/job/${encodeURIComponent(name)}/insights`);
        return id;
    };
    const tile = page.getByTestId("insight-fix");

    await run("finished");
    await expect(tile.getByTestId("tile-value")).toHaveText("—");
    await expect(tile).toContainText("No failures in these builds");

    const failed = await run("failed");
    await expect(tile.getByTestId("tile-value")).toHaveText("Still failing");
    await expect(tile).toContainText(`since #${failed},`);

    await run("finished");
    await expect(tile).toContainText("median of 1 fix, from a failure to the next success");
    await expect(tile).not.toContainText("still failing");

    const failedAgain = await run("failed");
    await expect(tile).toContainText("median of 1 fix, from a failure to the next success");
    await expect(tile).toContainText(`still failing since #${failedAgain},`);
});

test("the filters stay in the address", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: broken step\n    run: exit 3\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "failed");
    await waitForEnd(page, id);

    await page.goto(`/analytics?days=7&job=${encodeURIComponent(name)}`);
    await expect(page.getByTestId("range-7")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("job-filter")).toHaveValue(name);
    const row = page.getByTestId(`job-row-${name}`);
    await expect(row.getByTestId("job-success")).toHaveText("0%");
    await expect(row.locator("[data-cy-status=failed]")).toHaveCount(1);

    await page.getByTestId("range-90").click();
    await expect(page).toHaveURL(new RegExp(`days=90`));
    await expect(page.getByTestId("status-bar")).toHaveCount(90);
    await pick(page, "trigger-filter", "Schedule");
    await expect(page).toHaveURL(/trigger=interval/);
    // The build was started with the password, not the schedule
    await expect(page.getByTestId("analytics-empty")).toBeVisible();

    // The top bar's Analytics opens the page without filters, although the
    // page stays the same
    await page.getByTestId("nav-analytics").click();
    await expect(page).toHaveURL("/analytics");
    await expect(page.getByTestId("range-30")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("job-filter")).toHaveValue("All jobs");
    await expect(page.getByTestId("trigger-filter")).toHaveValue("Anyone");
    await expect(page.getByTestId("status-bar")).toHaveCount(30);
});

test("the page keeps every choice in the address, through a reload", async ({ page, wake }) => {
    const tag = randomUUID().slice(0, 8);
    const first = await wake.createJob(`tasks:\n  - name: ok\n    run: "true"\n`, `address-${tag}-first`);
    const second = await wake.createJob(`tasks:\n  - name: ok\n    run: "true"\n`, `address-${tag}-second`);
    for (const name of [first, second]) {
        const id = await wake.runJob(name);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }

    await page.goto("/analytics");
    // The charts show the job with the most build time until one is picked
    const picker = page.getByTestId("duration-job");
    await expect(picker).toHaveValue(/.+/);
    const other = (await picker.inputValue()) === second ? first : second;
    await pick(page, "duration-job", other);
    await expect(page).toHaveURL(new RegExp(`chart=${other}`));
    await page.getByTestId("jobs-table-search").fill(tag);
    await expect(page).toHaveURL(new RegExp(`search=${tag}`));
    const builds = page.getByTestId("jobs-table").getByRole("columnheader", { name: "Builds", exact: true });
    await builds.click();
    await expect(page).toHaveURL(/sort=-builds/);
    await page.getByTestId("deleted-jobs").check();
    await expect(page).toHaveURL(/deleted=1/);

    await page.reload();
    await expect(page.getByTestId("duration-job")).toHaveValue(other);
    await expect(page.getByTestId("jobs-table-search")).toHaveValue(tag);
    await expect(builds).toHaveAttribute("aria-sort", "descending");
    await expect(page.getByTestId("deleted-jobs")).toBeChecked();

    // The top bar's Analytics clears them
    await page.getByTestId("nav-analytics").click();
    await expect(page).toHaveURL("/analytics");
    await expect(page.getByTestId("jobs-table-search")).toHaveValue("");
    await expect(page.getByTestId("deleted-jobs")).not.toBeChecked();
    await expect(builds).not.toHaveAttribute("aria-sort", /.+/);
});

test("builds of deleted jobs count only when asked", async ({ page, wake }) => {
    const tag = randomUUID().slice(0, 8);
    const kept = await wake.createJob(`tasks:\n  - name: ok\n    run: "true"\n`, `deleted-${tag}-kept`);
    const gone = await wake.createJob(`tasks:\n  - name: ok\n    run: "true"\n`, `deleted-${tag}-gone`);
    for (const name of [kept, gone]) {
        const id = await wake.runJob(name);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }
    await expect(await page.request.delete(`/api/job/${encodeURIComponent(gone)}`)).toBeOK();
    await expect
        .poll(async () => ((await (await page.request.get("/api/jobs/")).json()) || []).some((job) => job.name === gone), { intervals: [10, 25, 50] })
        .toBe(false);

    await page.goto(`/analytics?search=${tag}`);
    await expect(page.getByTestId(`job-row-${kept}`)).toBeVisible();
    await expect(page.getByTestId(`job-row-${gone}`)).toBeHidden();
    await page.getByTestId("deleted-jobs").check();
    await expect(page.getByTestId(`job-row-${gone}`).getByTestId("job-deleted")).toHaveText("deleted");
    await expect(page.getByTestId(`job-row-${kept}`).getByTestId("job-deleted")).toBeHidden();
});

test("a job's wait opens its queue wait chart, with its concurrency", async ({ page, wake }) => {
    const tag = randomUUID().slice(0, 8);
    const limited = await wake.createJob("concurrency: 2\ntasks:\n  - name: hi\n    run: echo hi\n", `concurrency-${tag}-limited`);
    const free = await wake.createJob("tasks:\n  - name: hi\n    run: echo hi\n", `concurrency-${tag}-free`);
    for (const name of [limited, free]) {
        const id = await wake.runJob(name);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }

    await page.goto(`/analytics?search=${tag}`);
    const wait = page.getByTestId(`job-row-${limited}`).getByTestId("job-wait-open");
    await expect(wait).toHaveText(/<1s|\d+s/);
    await wait.click();
    await expect(page).toHaveURL(new RegExp(`chart=${limited}`));
    await expect(page.getByTestId("wait-chart").getByTestId("chart-concurrency")).toHaveText("· concurrency: 2");
    // A job without one names none
    await page.getByTestId(`job-row-${free}`).getByTestId("job-wait-open").click();
    await expect(page).toHaveURL(new RegExp(`chart=${free}`));
    await expect(page.getByTestId("duration-job")).toHaveValue(free);
    await expect(page.getByTestId("chart-concurrency")).toHaveCount(0);
});

test("the jobs table shows how a job's duration went and changed", async ({ page, wake }) => {
    // Two jobs, so the charts have a picker
    const name = await wake.createJob("tasks:\n  - name: hi\n    run: echo hi\n");
    const other = await wake.createJob("tasks:\n  - name: hi\n    run: echo hi\n");
    for (const job of [name, other]) {
        const id = await wake.runJob(job);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }
    // A day's builds can't make a trend, so the answer gets one: a median
    // that went from 60s to 90s, against 60s in the days before
    await page.route("**/api/analytics/?*", async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        for (const job of json.jobs) {
            job.duration = { count: 10, p50: 90e9, p95: 120e9 };
            job.previousDuration = { count: 10, p50: 60e9, p95: 80e9 };
            job.trend = job.trend.map((point, i) => ({ ...point, duration: { count: 3, p50: (60 + i) * 1e9, p95: (80 + i) * 1e9 } }));
        }
        await route.fulfill({ response, json });
    });

    await page.goto(`/analytics?search=${encodeURIComponent(name)}`);
    const row = page.getByTestId(`job-row-${name}`);
    await expect(row.getByTestId("job-change")).toHaveText(/▲\s*50%/);
    await expect(row.getByTestId("job-duration")).toContainText("1m 30s");
    // Its trend opens it in the charts above
    await row.getByTestId("job-trend").click();
    await expect(page).toHaveURL(new RegExp(`chart=${name}`));
    await expect(page.getByTestId("duration-job")).toHaveValue(name);
});

test("long lists show the first rows, and all of them when asked", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: hi\n    run: echo hi\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    await waitForEnd(page, id);
    // More people than a busy server's list shows at once
    await page.route("**/api/analytics/?*", async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.showsPeople = true;
        json.people = Array.from({ length: 7 }, (_, i) => ({ kind: "sso", user: `person${i}@example.com`, builds: 7 - i }));
        await route.fulfill({ response, json });
    });

    await page.goto("/analytics");
    const people = page.getByTestId("people");
    await expect(people.getByTestId("trigger-person")).toHaveCount(5);
    await people.getByTestId("bar-more").click();
    await expect(people.getByTestId("trigger-person")).toHaveCount(7);
    await expect(people.getByTestId("trigger-person").last()).toContainText("person6@example.com");
    await people.getByTestId("bar-more").click();
    await expect(people.getByTestId("trigger-person")).toHaveCount(5);
});

test("analytics update when a build ends", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`tasks:\n  - name: wait\n    run: ${gate.command}\n`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");

    await wake.livePage(`/analytics?job=${encodeURIComponent(name)}`);
    await expect(page.getByTestId("analytics-empty")).toBeVisible();
    await gate.release();
    await wake.waitForBuild(id);
    // The page waits a few seconds for more builds to end before it asks
    await expect(page.getByTestId("tile-builds").getByTestId("tile-value")).toHaveText("1", { timeout: 15000 });
});

test("job insights keep the build count and parameter in the address, through a reload", async ({ page, wake }) => {
    const name = await wake.createJob("params:\n  - MODE: fast\n  - TARGET: staging\ntasks:\n  - name: hi\n    run: echo hi\n");
    for (const params of [
        { MODE: "fast", TARGET: "staging" },
        { MODE: "slow", TARGET: "prod" },
    ]) {
        const id = await wake.runJob(name, params);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }

    await page.goto(`/job/${encodeURIComponent(name)}/insights`);
    // The first parameter by name shows until another is picked
    await expect(page.getByTestId("param-pick")).toHaveValue("MODE");
    await page.getByTestId("param-pick").selectOption("TARGET");
    await expect(page).toHaveURL(/param=TARGET/);
    await page.getByTestId("builds-20").click();
    await expect(page).toHaveURL(/builds=20/);

    await page.reload();
    await expect(page.getByTestId("builds-20")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("param-pick")).toHaveValue("TARGET");
    await expect(page.getByTestId("params")).toContainText("prod");
});

test("the jobs list and the job page lead to insights", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: hello\n    run: echo hello\n");
    await page.goto("/jobs");
    await page.getByTestId(name).getByTestId("job-menu").click();
    await page.getByTestId(name).getByTestId("job-insights-button").click();
    await expect(page).toHaveURL(`/job/${encodeURIComponent(name)}/insights`);
    await expect(page.getByTestId("insights-empty")).toBeVisible();
    await page.getByTestId("job-file-tab").click();
    await expect(page).toHaveURL(`/job/${encodeURIComponent(name)}`);
    await page.getByTestId("job-insights-tab").click();
    await expect(page).toHaveURL(`/job/${encodeURIComponent(name)}/insights`);
});

test("a long job name stays inside its picker on a phone", async ({ page, wake }) => {
    const job = "tasks:\n  - name: hello\n    run: echo hello\n";
    const long = await wake.createJob(job, `job-${"with-a-long-name-".repeat(4)}${randomUUID()}`);
    // The duration chart has its own picker once there are two jobs
    const other = await wake.createJob(job);
    for (const name of [long, other]) {
        const id = await wake.runJob(name);
        await wake.waitForBuild(id);
        await waitForEnd(page, id);
    }

    await page.setViewportSize({ width: 420, height: 900 });
    await page.goto("/analytics");
    const picker = page.getByTestId("duration-job");
    await pick(page, "duration-job", long);
    const card = await page.getByTestId("duration-card").boundingBox();
    const field = await picker.locator("xpath=..").boundingBox();
    expect(field.x + field.width).toBeLessThanOrEqual(card.x + card.width);
    await pick(page, "job-filter", long);
    await expect(page.getByTestId("tile-builds").getByTestId("tile-value")).toHaveText("1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(420);
});

test("the pickers find an option as you type and fill in the rest", async ({ page, wake }) => {
    const job = "tasks:\n  - name: hello\n    run: echo hello\n";
    // Never starting with "a": typing "a" fills in "All jobs", so the field
    // would show "A" and fail toHaveValue below. The search ignores case.
    const id = `0${randomUUID().slice(0, 7)}`;
    const alpha = await wake.createJob(job, `pick-${id}-alpha-deploy`);
    const beta = await wake.createJob(job, `pick-${id}-beta-deploy`);
    await page.goto("/analytics");
    const input = page.getByTestId("job-filter");
    await input.click();
    const options = page.getByRole("listbox", { name: "Job" }).getByRole("option");
    await expect(options.first()).toHaveText("All jobs");

    // The rest of the first job that starts with the text is filled in and
    // selected, so typing goes on over it, and Enter takes it
    const typed = `pick-${id}-a`;
    await input.pressSequentially(typed);
    await expect(input).toHaveValue(alpha);
    expect(await input.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([typed.length, alpha.length]);
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp(`job=${alpha}`));

    // Text from the middle of a name narrows the list without filling in
    await input.click();
    await input.pressSequentially(`${id}-beta`);
    await expect(input).toHaveValue(`${id}-beta`);
    await expect(options).toHaveCount(1);
    await expect(options).toHaveText(beta);
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp(`job=${beta}`));

    // Escape puts the choice back
    await input.click();
    await input.pressSequentially("no-such-job-at-all");
    await expect(page.getByText("No match")).toBeVisible();
    await input.press("Escape");
    await expect(input).toHaveValue(beta);

    // Leaving the field takes what was filled in
    const trigger = page.getByTestId("trigger-filter");
    await trigger.click();
    await trigger.pressSequentially("sing");
    await expect(trigger).toHaveValue("Single sign-on");
    await trigger.press("Tab");
    await expect(page).toHaveURL(/trigger=sso/);
});

// Regression: the duration chart drew its axis from no days while its own
// request was on the way, and the error left the router unable to show the
// next page
test("the page works while the duration chart's request is on its way", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: hello\n    run: echo hello\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    await waitForEnd(page, id);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route(/\/api\/analytics\/\?.*job=/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
    });

    await page.goto("/analytics");
    await expect(page.getByTestId("tile-builds")).toBeVisible();
    await page.getByTestId("nav-jobs").click();
    await expect(page).toHaveURL(/\/jobs$/);
    await expect(page.getByTestId("jobs-container")).toBeVisible();
    expect(errors).toEqual([]);
});

// The first answer has the page's shape while it loads and a way to ask
// again when it fails; a later one dims the numbers under a bar
test("analytics show their loading and failed states", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: ok\n    run: echo ok\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    await waitForEnd(page, id);

    let hold = null;
    let fail = true;
    await page.route(
        (url) => url.pathname === "/api/analytics/" && !url.searchParams.has("job"),
        async (route) => {
            if (fail) {
                return route.fulfill({ status: 500, body: "down" });
            }
            await hold;
            return route.fallback();
        },
    );
    await page.goto("/analytics");
    await expect(page.getByTestId("analytics-failed")).toContainText("Couldn't load analytics");

    let release;
    hold = new Promise((resolve) => (release = resolve));
    fail = false;
    await page.getByTestId("analytics-retry").click();
    await expect(page.getByTestId("analytics-loading")).toContainText("Loading analytics…");
    release();
    await expect(page.getByTestId("tile-builds")).toBeVisible();
    await expect(page.getByTestId("analytics-loading")).toHaveCount(0);

    hold = new Promise((resolve) => (release = resolve));
    await page.getByTestId("range-7").click();
    await expect(page.getByTestId("analytics-reloading")).toBeVisible();
    await expect(page.locator(".analytics-page")).toHaveClass(/stale/);
    // The old numbers stay while the new ones load
    await expect(page.getByTestId("tile-builds")).toBeVisible();
    release();
    await expect(page.getByTestId("analytics-reloading")).toHaveCount(0);
    await expect(page.locator(".analytics-page")).not.toHaveClass(/stale/);

    // Back to filters the page had: their answer shows before the new one
    hold = new Promise((resolve) => (release = resolve));
    await page.getByTestId("range-30").click();
    await expect(page.getByTestId("analytics-range")).toBeVisible();
    await expect(page.getByTestId("analytics-reloading")).toBeVisible();
    await expect(page.getByTestId("tile-builds")).toBeVisible();
    release();
    await expect(page.getByTestId("analytics-reloading")).toHaveCount(0);
});

test("the jobs table shows the least reliable 25 jobs until asked for all", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: ok\n    run: echo ok\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    await waitForEnd(page, id);
    await page.route(
        (url) => url.pathname === "/api/analytics/" && !url.searchParams.has("job"),
        async (route) => {
            const response = await route.fetch();
            const data = await response.json();
            const template = data.jobs.find((job) => job.name === name);
            data.jobs = Array.from({ length: 30 }, (_, i) => ({ ...template, name: `many-${String(i).padStart(2, "0")}` }));
            return route.fulfill({ response, json: data });
        },
    );
    await page.goto("/analytics");
    const rows = page.getByTestId("jobs-table").locator("tbody tr");
    await expect(rows).toHaveCount(25);
    // A filter shows all it matches
    await page.getByTestId("jobs-table-search").fill("many-2");
    await expect(rows).toHaveCount(10);
    await page.getByTestId("jobs-table-search").fill("");
    await expect(rows).toHaveCount(25);
    await page.getByTestId("jobs-show-all").click();
    await expect(rows).toHaveCount(30);
    await expect(page.getByTestId("jobs-show-all")).toHaveCount(0);
});
