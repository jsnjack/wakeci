import { test, expect, openLog } from "./fixtures.js";

// The log viewer (B4) and the build page's search (docs/logs.md). The log
// repeats each command first, so the words the tests look for are split
// with quotes there: "FA""IL" prints FAIL.

test("should show the colours and links of task output", async ({ page, wake }) => {
    const name = await wake.createJob(`
color: true
tasks:
  - name: Colours
    run: printf '\\033[31mred\\033[0m and plain, see https://example.com/report.\\n'
`);
    const id = await wake.runJob(name);
    await wake.openBuild(id);
    await openLog(page);
    const log = page.getByTestId("task-log");
    await expect(log.locator(".ansi-fg-1")).toHaveText("red");
    // The output's link; the command the log repeats has one too
    await expect(log.locator("a.log-link").last()).toHaveAttribute("href", "https://example.com/report");
    await expect(log.locator("a.log-link").last()).toHaveAttribute("rel", "noopener noreferrer");
    // The raw log stays plain
    expect(await (await page.request.get(`/storage/build/${id}/task_0.log`)).text()).not.toContain("\x1b");
});

test("should search a log, and show only the matching lines", async ({ page, wake }) => {
    const name = await wake.createJob(`
tasks:
  - name: Talk
    run: for i in $(seq 1 30); do echo "line $i"; done; echo "FA""IL one"; echo "fa""il two"
`);
    const id = await wake.runJob(name);
    await wake.openBuild(id);
    await openLog(page);
    await page.getByTestId("log-search-open").click();
    await page.getByTestId("log-search").fill("fail");
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 2");
    await page.getByTestId("log-search").press("Enter");
    await expect(page.getByTestId("log-search-count")).toHaveText("2 of 2");
    await page.getByTestId("log-only-matching").check();
    await expect(page.getByTestId("log-search-count")).toHaveText(/^2 matching lines of \d+$/);
    await expect(page.getByTestId("task-log").locator(".log-gap").first()).toContainText("lines");
    await expect(page.getByTestId("task-log")).toContainText("fail two");
    await expect(page.getByTestId("task-log")).not.toContainText("line 15");

    // A gap shows its lines in place
    const gaps = page.getByTestId("log-gap");
    const before = await gaps.count();
    await gaps.first().click();
    await expect(page.getByTestId("task-log")).toContainText("line 15");
    await expect(gaps).toHaveCount(before - 1);
    await expect(page.getByTestId("log-only-matching")).toBeChecked();

    // A matching line opens in the whole log, marked
    await page.getByTestId("task-log").locator(".cm-line", { hasText: "FAIL one" }).click();
    await expect(page.getByTestId("log-only-matching")).not.toBeChecked();
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 2");
    await expect(page.getByTestId("task-log").locator(".log-marked")).toContainText("FAIL one");
    await expect(page).toHaveURL(new RegExp(`/build/${id}#t0-L\\d+$`));
});

test("should show where a log's matches are, and go to one from the ruler", async ({ page, wake }) => {
    const name = await wake.createJob(`
tasks:
  - name: Talk
    run: for i in $(seq 1 400); do if [ $i = 20 ] || [ $i = 390 ]; then echo "nee""dle $i"; else echo "hay $i"; fi; done
`);
    const id = await wake.runJob(name);
    await wake.openBuild(id);
    await openLog(page);
    await page.getByTestId("log-search-open").click();
    await expect(page.getByTestId("log-ruler")).toHaveCount(0);
    await page.getByTestId("log-search").fill("needle");
    await expect(page.getByTestId("log-search-count")).toHaveText(/^\d of 2$/);
    const ruler = page.getByTestId("log-ruler");
    await expect(ruler).toBeVisible();
    const box = await ruler.boundingBox();
    // As tall as the window below the bar, not the 400 lines
    expect(box.height).toBeLessThan(page.viewportSize().height);

    await ruler.click({ position: { x: 5, y: box.height - 2 } });
    await expect(page.getByTestId("log-search-count")).toHaveText("2 of 2");
    await expect(page.getByTestId("task-log").locator(".log-hit-current")).toBeInViewport();
    await ruler.click({ position: { x: 5, y: 2 } });
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 2");
    await expect(page.getByTestId("task-log").locator(".log-hit-current")).toBeInViewport();
});

test("should put marked lines in the address and open them from it", async ({ page, wake }) => {
    const name = await wake.createJob(`
tasks:
  - name: Talk
    run: for i in $(seq 1 10); do echo "line $i"; done
`);
    const id = await wake.runJob(name);
    await wake.openBuild(id);
    await openLog(page);
    const gutter = page.getByTestId("task-log").locator(".cm-lineNumbers .cm-gutterElement");
    await gutter.filter({ hasText: /^3$/ }).click();
    await gutter.filter({ hasText: /^5$/ }).click({ modifiers: ["Shift"] });
    await expect(page).toHaveURL(new RegExp(`/build/${id}#t0-L3-L5$`));
    await page.reload();
    await expect(page.getByTestId("task-log").locator(".log-marked")).toHaveCount(3);
});

// A log over 50 MB opens at its tail, numbered from where the tail starts
// in the log (X-First-Line), so a line link opens that line
// On a full disk the live log numbers lines the file doesn't have: a read
// that still lacks them is the last, and live lines are taken as they come
test("should take live lines the log file lacks without reading it again and again", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`tasks:\n  - name: Talk\n    run: echo "n""=1."; ${gate.command}\n`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");
    let reads = 0;
    page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith(`/api/build/${id}/log/`)) {
            reads++;
        }
    });
    let socket;
    let subscribed = false;
    await page.routeWebSocket(/\/ws$/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((message) => {
            subscribed ||= message.includes(`"build:log:${id}"`);
            server.send(message);
        });
        server.onMessage((message) => ws.send(message));
        socket = ws;
    });
    await page.goto(`/build/${id}`);
    await page.getByTestId("log-search-open").click();
    await page.getByTestId("log-search").fill("n=");
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 1");
    await expect.poll(() => subscribed).toBe(true);
    // Lines 40 and 41, which the file never got
    const batch = (n, text) => JSON.stringify({ type: `build:log:${id}`, data: { taskID: 0, id: n, data: `[ 1s] ${text}\n` } });
    socket.send(batch(40, "n=40."));
    await expect(page.getByTestId("log-search-count")).toHaveText(/ of 2$/);
    socket.send(batch(41, "n=41."));
    await expect(page.getByTestId("log-search-count")).toHaveText(/ of 3$/);
    expect(reads).toBe(2);
    await gate.release();
});

test("should number a long log's tail from where it starts", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: Talk\n    run: echo hi\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    // As if the log were over 50 MB, and its tail started at line 391
    await page.route(
        (url) => url.pathname === `/api/build/${id}`,
        async (route) => {
            const response = await route.fetch();
            const json = await response.json();
            json.status_update.tasks[0].logSize = 60 * 1024 * 1024;
            await route.fulfill({ response, json });
        },
    );
    await page.route(
        (url) => url.pathname === `/api/build/${id}/log/0` && url.searchParams.has("tail"),
        (route) => route.fulfill({ body: "line 391\nline 392\nline 393", headers: { "Content-Type": "text/plain", "X-First-Line": "391" } }),
    );
    await page.goto(`/build/${id}#t0-L392`);
    const log = page.getByTestId("task-log");
    await expect(log.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^391$/ })).toBeVisible();
    await expect(log.locator(".log-marked")).toHaveText("line 392");
});

// A running task may be writing its last line as the log is read; the
// live log sends it whole, so the viewer leaves the unfinished one out
test("should leave out an unfinished last line of a log", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: Talk\n    run: echo hi\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    await page.route(
        (url) => url.pathname === `/api/build/${id}/log/0`,
        (route) => route.fulfill({ body: "line 1\nline 2\nline 3 unfini", headers: { "Content-Type": "text/plain" } }),
    );
    // A line in the address opens the whole log; the server leaves the
    // unfinished line out of a log's end itself
    await page.goto(`/build/${id}#t0-L1`);
    const log = page.getByTestId("task-log");
    await expect(log.locator(".cm-line")).toHaveText(["line 1", "line 2"]);
});

test("should search all tasks and open a match", async ({ page, wake }) => {
    const name = await wake.createJob(`
tasks:
  - name: First
    run: echo "nee""dle in the first"
  - name: Second
    run: echo nothing here
  - name: Third
    run: echo "another NEE""DLE"
`);
    const id = await wake.runJob(name);
    await wake.openBuild(id);
    await page.getByTestId("search-all").fill("needle");
    await page.getByTestId("search-all").press("Enter");
    const results = page.getByTestId("search-all-results");
    await expect(results).toContainText("First1 match");
    await expect(results).toContainText("Secondno matches");
    await expect(page.getByTestId("search-all-hit")).toHaveCount(2);
    await page.getByTestId("search-all-hit").last().click();
    await expect(page).toHaveURL(new RegExp(`#t2-L2$`));
    await expect(page.getByTestId("task-log").locator(".log-marked")).toContainText("another NEEDLE");
});

// L2: a running task opened midway shows what it wrote, then each line
// that arrives, once
test("should show a running task's whole log, each line once", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`
tasks:
  - name: Talk
    run: for i in $(seq 1 50); do echo "n""=$i."; done; ${gate.command}; for i in $(seq 51 55); do echo "n""=$i."; done; sleep 1
`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");
    await wake.livePage(`/build/${id}`);
    const log = page.getByTestId("task-log");
    await page.getByTestId("log-search-open").click();
    await page.getByTestId("log-search").fill("n=50.");
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 1");
    await gate.release();
    await page.getByTestId("log-search").fill("n=55.");
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 1");
    // Every line once; the current match is the one nearest the view
    await page.getByTestId("log-search").fill("n=");
    await expect(page.getByTestId("log-search-count")).toHaveText(/ of 55$/);
    await expect(log).toBeVisible();
});

// Two batches of live lines in one frame: the first waits for the next
// animation frame, and the second isn't a gap after it
test("should take two batches of live lines at once without reading the log again", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`
tasks:
  - name: Talk
    run: echo "n""=1."; ${gate.command}; for i in $(seq 2 4); do echo "n""=$i."; sleep 0.3; done; sleep 1
`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");
    let reads = 0;
    page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith(`/api/build/${id}/log/`)) {
            reads++;
        }
    });
    let subscribed = false;
    const held = [];
    await page.routeWebSocket(/\/ws$/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((message) => {
            subscribed ||= message.includes(`"build:log:${id}"`);
            server.send(message);
        });
        server.onMessage((message) => {
            if (held.length < 2 && message.includes(`"type":"build:log:${id}"`)) {
                held.push(message);
                if (held.length === 2) {
                    ws.send(held.join("\n"));
                }
                return;
            }
            ws.send(message);
        });
    });
    await page.goto(`/build/${id}`);
    await page.getByTestId("log-search-open").click();
    await page.getByTestId("log-search").fill("n=");
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 1");
    // Lines sent before the page subscribed would be a real gap
    await expect.poll(() => subscribed).toBe(true);
    await gate.release();
    await expect.poll(() => held.length).toBe(2);
    await expect(page.getByTestId("log-search-count")).toHaveText(/ of 4$/);
    expect(reads).toBe(1);
});

// The server keeps subscriptions per connection: after a reconnect the
// build page subscribes to its log and updates again
test("should subscribe to a build's log again after a reconnect", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`tasks:\n  - name: Talk\n    run: ${gate.command}\n`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");
    const sockets = [];
    await page.routeWebSocket(/\/ws$/, (ws) => {
        const server = ws.connectToServer();
        const entry = { ws, logs: false };
        ws.onMessage((message) => {
            entry.logs ||= message.includes(`"build:log:${id}"`);
            server.send(message);
        });
        server.onMessage((message) => ws.send(message));
        sockets.push(entry);
    });
    await page.goto(`/build/${id}`);
    await expect.poll(() => sockets[0]?.logs).toBe(true);
    sockets[0].ws.close();
    await expect.poll(() => sockets.length, { timeout: 15000 }).toBe(2);
    await expect.poll(() => sockets[1].logs, { timeout: 15000 }).toBe(true);
    await gate.release();
});

// Artifacts can write the app's localStorage: a theme it doesn't know
// leaves the page on a known one, and a coloured log still opens
test("should open a coloured log with a stored theme it doesn't know", async ({ page, wake }) => {
    const name = await wake.createJob("tasks:\n  - name: Talk\n    run: printf '\\033[38;5;214mwa''rn\\033[0m\\n'\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    await page.addInitScript(() => window.localStorage.setItem("theme", "bogus"));
    await wake.openBuild(id);
    await openLog(page);
    // Coloured: the palette threw, and the log showed without colours
    await expect(page.getByTestId("task-log").locator("span[style*='color']", { hasText: "warn" })).toHaveCount(1);
});

// Test runners print the error above a summary, here of 24 lines
for (const [screen, width] of [
    ["a desktop", 1366],
    ["a phone", 390],
]) {
    test(`should show a failed log's error above the summary at its end, on ${screen}`, async ({ page, wake }) => {
        const name = await wake.createJob(`
tasks:
  - name: Passes
    run: for i in $(seq 1 200); do echo "pass $i"; done
  - name: Tests
    run: |
      for i in $(seq 1 200); do echo "line $i"; done
      echo "AssertionError: 1 is ""not 2"
      for i in $(seq 1 24); do echo "0.$i s tests.test_module_$i.TestSomethingWithALongName.test_that_takes_long"; done
      exit 1
`);
        const id = await wake.runJob(name);
        await wake.waitForBuild(id, "failed");
        await page.setViewportSize({ width, height: 700 });
        await page.goto(`/build/${id}`);
        const log = page.getByTestId("task-failed").getByTestId("task-log");
        await expect(log).toContainText("AssertionError: 1 is not 2");
        // 60 lines, the last one the exit code; here, as many on a phone
        await expect(page.getByTestId("task-failed").getByTestId("log-show-all")).toContainText(/Show the 1\d\d lines above/);
        await expect(log).toContainText("line 180");
        await expect(log).not.toContainText("line 150");
        // The page didn't move
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await expect(page.locator("h1.title")).toBeInViewport();

        // A task that passed shows 20
        await page.getByTestId("task-title").filter({ hasText: "Passes" }).click();
        const passed = page.getByTestId("tasks").getByTestId("task-log").first();
        await expect(passed).toContainText("pass");
        // Only the lines in the window are drawn
        await passed.evaluate((el) => el.scrollIntoView({ block: "end" }));
        await expect(passed).toContainText("pass 190");
        await expect(passed).not.toContainText("pass 175");
    });
}

test("should show more of a hook's log when it fails while open", async ({ page, wake }) => {
    const gate = await wake.gate();
    const name = await wake.createJob(`
tasks:
  - name: Quick
    run: echo ok
finally:
  - name: Report
    run: for i in $(seq 1 200); do echo "line $i"; done; ${gate.command}; exit 1
`);
    const id = await wake.runJob(name);
    await page.setViewportSize({ width: 1366, height: 700 });
    await wake.livePage(`/build/${id}`);
    const report = page.getByTestId("task-title").filter({ hasText: "Report" });
    await expect(report).toBeVisible();
    if ((await report.getAttribute("aria-expanded")) === "false") {
        await report.click();
    }
    const log = page.getByTestId("task-log").filter({ hasText: "line 200" });
    await expect(log).toContainText("line 190");
    await expect(log).not.toContainText("line 170");
    await gate.release();
    await expect(log).toContainText("line 150");
    // The log grows above its end, which stays in sight
    await expect(log.getByText("Exit code: 1")).toBeInViewport();
});

test("should show a long log's end first, and the rest in the page when asked", async ({ page, wake }) => {
    const name = await wake.createJob(`
color: true
tasks:
  - name: Long
    run: for i in $(seq 1 3000); do echo "PASS tests/suite_$i.py::test_case_$i ($i ms)"; done; printf '\\033[31mthe last li''ne\\033[0m\\n'
`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    const reads = [];
    page.on("request", (request) => request.url().includes(`/api/build/${id}/log/`) && reads.push(new URL(request.url()).search));
    await page.setViewportSize({ width: 1366, height: 640 });
    await page.goto(`/build/${id}`);
    await openLog(page);
    const log = page.getByTestId("task-log").first();
    const lastLine = log.locator(".ansi-fg-1", { hasText: "the last line" });
    await lastLine.scrollIntoViewIfNeeded();
    await expect(lastLine).toBeInViewport();
    expect(await log.locator(".cm-line").count()).toBeLessThanOrEqual(20);
    // Only the end was read
    expect(reads).toEqual(["?ansi=1&tail=100"]);

    // The lines in view stay where they are, with the rest above them
    const before = (await lastLine.boundingBox()).y;
    await page.getByTestId("log-show-all").click();
    await expect(page.getByTestId("log-show-end")).toBeInViewport();
    await expect.poll(async () => Math.abs((await lastLine.boundingBox()).y - before)).toBeLessThan(3);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(30000);
    // Not 3000 lines of elements: only those near the window are drawn
    expect(await log.locator(".cm-line").count()).toBeLessThan(300);

    // The bar stays in view, and folds the log again from the middle of it
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -20000);
    await expect(lastLine).toHaveCount(0);
    await page.getByTestId("log-show-end").click();
    await expect(lastLine).toBeInViewport();
    expect(await log.locator(".cm-line").count()).toBeLessThanOrEqual(20);
});

// The browser scrolls the page on its own, ahead of CodeMirror, so a fast
// scroll showed the log empty until CodeMirror drew its lines: it draws them
// further ahead (codemirrorMargin in vite.config.js), and faint rows stand
// for those it hasn't drawn yet
test("should draw a long log's lines far beyond the window, and faint rows for the rest", async ({ page, wake }) => {
    const name = await wake.createJob(`
tasks:
  - name: Long
    run: for i in $(seq 1 1000); do echo "line $i"; done; exit 1
`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "failed");
    await page.setViewportSize({ width: 1366, height: 640 });
    await page.goto(`/build/${id}`);
    await page.getByTestId("log-show-all").click();
    await expect(page.getByTestId("log-show-end")).toBeInViewport();
    const log = page.getByTestId("task-log").first();
    const lines = log.locator(".cm-line");
    // To the log's middle, where it has lines above and below the window
    await log.evaluate((element) => {
        const box = element.getBoundingClientRect();
        window.scrollTo(0, window.scrollY + box.top + box.height / 2 - window.innerHeight / 2);
    });
    // CodeMirror's own margin drew 1000 px beyond the window, above and below
    // it together; the lines around the selection, far away, don't count
    const drawnBeyond = () =>
        lines.evaluateAll((all) => {
            const near = all.map((line) => line.getBoundingClientRect()).filter((box) => box.bottom > -5000 && box.top < window.innerHeight + 5000);
            return Math.max(...near.map((box) => box.bottom)) - Math.min(...near.map((box) => box.top)) - window.innerHeight;
        });
    await expect.poll(drawnBeyond).toBeGreaterThan(2000);
    await expect(log.locator(".cm-gap").last()).toHaveCSS("background-image", /repeating-linear-gradient/);
    await expect(log.locator(".cm-gutters")).toHaveCSS("background-image", /repeating-linear-gradient/);
});

test("should search the whole of a log that shows its end", async ({ page, wake }) => {
    const name = await wake.createJob(`
tasks:
  - name: Long
    run: for i in $(seq 1 500); do echo "line $i"; done; exit 1
`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "failed");
    await page.goto(`/build/${id}`);
    await page.getByTestId("log-search-open").click();
    await page.getByTestId("log-search").fill("line 77");
    await expect(page.getByTestId("log-search-count")).toHaveText("1 of 1");
    await page.getByTestId("log-search").press("Enter");
    await expect(page.getByTestId("task-log").locator(".log-hit-current")).toBeInViewport();
});

// A box that scrolled inside the page took the wheel at its ends, so the
// page seemed stuck
for (const path of ["/build/ID", "/?build=ID"]) {
    test(`should move the page with every turn of the wheel over a log, at ${path}`, async ({ page, wake }) => {
        const name = await wake.createJob(`
tasks:
  - name: Long
    run: for i in $(seq 1 1000); do echo "line $i"; done; exit 1
`);
        const id = await wake.runJob(name);
        await wake.waitForBuild(id, "failed");
        await page.setViewportSize({ width: 1600, height: 530 });
        await page.goto(path.replace("ID", id));
        await page.getByTestId("log-show-all").click();
        await expect(page.getByTestId("log-show-end")).toBeInViewport();
        const scrollY = () => page.evaluate(() => window.scrollY);
        const box = await page.getByTestId("task-log").first().boundingBox();
        await page.mouse.move(box.x + box.width / 2, 300);
        // To the log's end and over it, then up into the log again
        for (const step of [200, 200, 200, -200, -200, -200, -200, -200]) {
            const before = await scrollY();
            const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
            await page.mouse.wheel(0, step);
            if (step < 0 || before < max - 1) {
                await expect.poll(scrollY).not.toBe(before);
            }
        }
        // Nothing else scrolls up or down
        const boxes = await page.evaluate(() =>
            [...document.querySelectorAll("main *, .app-main *")]
                .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)
                .map((el) => el.className),
        );
        expect(boxes).toEqual([]);
    });
}

test("should keep a running log's newest lines in place", async ({ page, wake }) => {
    const more = await wake.gate();
    const end = await wake.gate();
    const name = await wake.createJob(`
tasks:
  - name: Talk
    run: for i in $(seq 1 200); do echo "line $i"; done; ${more.command}; for i in $(seq 1 50); do echo "more $i"; done; ${end.command}
`);
    const id = await wake.runJob(name);
    await wake.waitForBuild(id, "running");
    await wake.livePage(`/build/${id}`);
    const log = page.getByTestId("task-log");
    await expect(log).toContainText("line 200");
    await expect(log).not.toContainText("line 100");
    const height = (await log.boundingBox()).height;
    // The page moved to the log's end once, and stays there
    const top = await page.evaluate(() => window.scrollY);
    await more.release();
    await expect(log).toContainText("more 50");
    await expect(log).not.toContainText("line 200");
    expect(Math.abs((await log.boundingBox()).height - height)).toBeLessThan(25);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - top)).toBeLessThan(25);
    await end.release();
    await wake.waitForBuild(id);
});
