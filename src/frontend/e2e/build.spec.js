import { test, expect, openLog } from "./fixtures.js";

test("should show build page", async ({ page, wake }) => {
    const jobName = await wake.createJob();
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("uname -a");
});

test("should inject wake env variables", async ({ page, wake }) => {
    const jobContent = `
desc: Test env variables
params:
  - pruzhany: 5
  - minsk: 4
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText(`WAKE_JOB_NAME=${jobName}`);
    await expect(page.locator("body")).toContainText(`WAKE_URL=${wake.url.replace("127.0.0.1", "localhost") + "/"}`);
    await expect(page.locator("body")).toContainText("WAKE_CONFIG_DIR=");
    await expect(page.locator("body")).toContainText("WAKE_BUILD_WORKSPACE=");
    await expect(page.locator("body")).toContainText("WAKE_BUILD_ID=");
    await expect(page.locator("body")).toContainText("WAKE_JOB_PARAMS=minsk=4&pruzhany=5");
});

test("should collect artifacts", async ({ page, wake }) => {
    const jobContent = `
desc: Test env variables
params:
  - pruzhany: 5
  - minsk: 4
tasks:
  - name: Create 1 file
    run: printf big > big

  - name: Create 2 file
    run: printf small > small

artifacts:
  - "*"
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page.locator("[data-cy=artifacts-body-row]")).toHaveCount(2);
    await expect(page.locator("[data-cy=artifacts-body-row] > td:first-child").first()).toContainText("big");
    await page.locator("[data-cy=artifacts-header-file]").click();
    await expect(page.locator("[data-cy=artifacts-body-row] > td:first-child").first()).toContainText("small");
    await page.locator("[data-cy=artifacts-header-file]").click();
    await expect(page.locator("[data-cy=artifacts-body-row] > td:first-child").first()).toContainText("big");
    await expect(page.locator("[data-cy=openIndexFile]")).toHaveCount(0);
});

test("should display Open index.html button", async ({ page, wake }) => {
    const jobContent = `
desc: Test env variables
params:
  - pruzhany: 5
  - minsk: 4
tasks:
  - name: Create 1 file
    run: mkdir -p bb && printf big > bb/index.html

  - name: Create 2 file
    run: mkdir -p aa/cc && printf small > aa/cc/index.html

artifacts:
  - "**"
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page.locator("[data-cy=openIndexFile]")).toContainText("index.html");
    await expect(page.locator("[data-cy=openIndexFile]")).toHaveAttribute("href", /bb/);
    await expect(page.locator("[data-cy=openIndexFile]")).toHaveAttribute("rel", "noopener noreferrer");
});

test("should skip task when condition is false", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    when: 1 == 2
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.getByTestId("task-title").locator("[data-cy-status]")).toHaveAttribute("data-cy-status", "skipped");
    await expect(page.locator("body")).toContainText("Condition is false");
    await expect(page.locator("body")).not.toContainText("WAKE_BUILD_ID=");
});

test("should run task when condition is true", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
params:
 - NAME: joe
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    when: $NAME == joe
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("Condition is true");
    await expect(page.locator("body")).toContainText("WAKE_BUILD_ID=");
});

test("should inject env variables", async ({ page, wake }) => {
    const jobContent = `
desc: Env test
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    env:
      NAME: joe
      SCORE: 5
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("NAME=joe");
    await expect(page.locator("body")).toContainText("SCORE=5");
    await expect(page.locator("body")).toContainText("WAKE_BUILD_ID=");
});

test("should use build.env files", async ({ page, wake }) => {
    const jobContent = `
desc: build.env test
params:
  - NAME: bill
tasks:
  - name: Print NAME
    run: echo "This is $NAME"

  - name: Print NAME
    run: echo "His best friend is $NAME"
    env:
      NAME: joe

  - name: Create build.env file
    run: echo "NAME=big $NAME" >> build.env

  - name: Print new NAME
    run: echo "People call him $NAME"
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await expect(page.getByTestId("task-title")).toHaveCount(4);
    await openLog(page, 0);
    await expect(page.locator("body")).toContainText("This is bill");
    await openLog(page, 1);
    await expect(page.locator("body")).toContainText("His best friend is joe");
    await openLog(page, 3);
    await expect(page.locator("body")).toContainText("People call him big bill");
});

test("should skip task when `if` condition has non-zero exit code", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    if: test -n ""
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.getByTestId("task-title").locator("[data-cy-status]")).toHaveAttribute("data-cy-status", "skipped");
    await expect(page.locator("body")).toContainText("Condition is false");
    await expect(page.locator("body")).not.toContainText("WAKE_BUILD_ID=");
});

test("should run task when `if` condition has exit code 0", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
params:
 - NAME: joe
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    if: test -n "$NAME"
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("Condition is true");
    await expect(page.locator("body")).toContainText("WAKE_BUILD_ID=");
});

test("should not run task when `if` condition has exit code 0 and `when` condition fails", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
params:
 - NAME: joe
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    if: test -n "$NAME"
    when: $NAME = bill
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("Skipping the task");
    await expect(page.locator("body")).not.toContainText("WAKE_BUILD_ID=");
});

test("should not run task when `if` condition has exit code 1 and `when` condition passes", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
params:
 - NAME: joe
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    if: test -n "$NOT"
    when: $NAME = joe
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("Skipping the task");
    await expect(page.locator("body")).not.toContainText("WAKE_BUILD_ID=");
});

test("should run task when `if` condition has exit code 0 and `when` condition passes", async ({ page, wake }) => {
    const jobContent = `
desc: Condition test
params:
 - NAME: joe
tasks:
  - name: Print env
    run: env | grep -E "^(WAKE_|NAME=|SCORE=)" | sort
    if: test -n "$NAME"
    when: $NAME = joe
`;
    const jobName = await wake.createJob(jobContent);
    const id = await wake.runJob(jobName);
    await wake.openBuild(id);
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
    await openLog(page);
    await expect(page.locator("body")).toContainText("Condition is true");
    await expect(page.locator("body")).not.toContainText("Skipping the task");
    await expect(page.locator("body")).toContainText("WAKE_BUILD_ID=");
});

test("should show what the finally tasks add to the summary", async ({ page, wake }) => {
    const jobName = await wake.createJob(`desc: summary from finally
tasks:
  - name: Test
    run: |
      sleep 2
      echo "Tests ran" >> "$WAKE_SUMMARY"
finally:
  - name: Report
    run: |
      sleep 2
      echo "Report sent" >> "$WAKE_SUMMARY"
`);
    const id = await wake.runJob(jobName);
    await wake.waitForBuild(id, "running");
    // The status is final before the finally task runs, so the page read
    // the summary only then, and missed what that task wrote
    await wake.livePage(`/build/${id}`);
    await expect(page.getByTestId("build-summary")).toContainText("Tests ran\nReport sent", { timeout: 15000, useInnerText: true });
    await wake.waitForBuild(id);
});

test("should show the summary a job writes when the build ends", async ({ page, wake }) => {
    const jobName = await wake.createJob(`desc: summary
tasks:
  - name: Test
    run: sleep 3
  - name: Write the summary
    run: |
      echo "### Failed tests" >> "$WAKE_SUMMARY"
      echo "- test_login" >> "$WAKE_SUMMARY"
`);
    const id = await wake.runJob(jobName);
    await wake.waitForBuild(id, "running");
    // The page is open while the build runs, so the summary has to come
    // from the reload when the build ends
    await wake.livePage(`/build/${id}`);
    await expect(page).toHaveTitle(`▶️ ${jobName} #${id} · wakeci`);
    await expect(page.getByTestId("build-summary")).toHaveCount(0);
    await expect(page.getByTestId("build-summary").getByRole("heading", { name: "Failed tests" })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("build-summary").getByRole("listitem")).toHaveText("test_login");
    await wake.waitForBuild(id);
});

test("should run a build again from one button, with a form of its parameters", async ({ page, wake }) => {
    const name = await wake.createJob(`
params:
  - TARGET: staging
tasks:
  - name: Print
    run: "true"
`);
    const id = await wake.runJob(name, { TARGET: "prod" });
    await wake.openBuild(id);
    await page.getByRole("button", { name: "More build actions" }).click();
    await expect(page.getByRole("menuitem", { name: /run again/i })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByTestId("run-again-button").click();
    // The build's value, not the job's default
    await expect(page.getByTestId("run-param-TARGET")).toHaveValue("prod");
    await page.getByTestId("run-param-TARGET").fill("test");
    await page.getByTestId("start-job-confirm").click();
    await expect(page.locator(".notification-content")).toContainText(/ #\d+ is queued/);
});

// Its row scrolled to the log at the top instead, and did nothing where that
// was in view
test("should open the failed task's log in the list, like any other task's", async ({ page, wake }) => {
    const steps = [1, 2, 3].map((n) => `  - name: Step ${n}\n    run: for i in $(seq 1 18); do echo "step ${n} line $i"; done`).join("\n");
    const id = await wake.runJob(await wake.createJob(`tasks:\n${steps}\n  - name: Breaks\n    run: for i in $(seq 1 12); do echo "break $i"; done; exit 3\n`));
    await wake.waitForBuild(id, "failed");
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto(`/build/${id}`);
    const top = page.getByTestId("task-failed").getByTestId("task-log");
    await expect(top).toContainText("Exit code: 3");
    const row = page.locator('[data-cy-task="3"]');
    const inList = page.getByTestId("tasks").getByTestId("log-viewer");
    for (const task of [0, 1, 2]) {
        await page.locator(`[data-cy-task="${task}"]`).click();
    }
    await expect(inList).toHaveCount(3);

    await row.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(200);
    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(inList).toHaveCount(4);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);

    // A line marked here stays here, and the log at the top doesn't follow
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const here = await page.evaluate(() => window.scrollY);
    await inList.last().locator(".cm-lineNumbers .cm-gutterElement", { hasText: /^2$/ }).click();
    await expect(page).toHaveURL(/#t0,t1,t2,t3-L2$/);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(here);

    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await expect(inList).toHaveCount(3);
    // The address shows the line in the log at the top
    await page.reload();
    await expect(page.getByTestId("task-failed").locator(".cm-line.log-marked, .log-marked").first()).toBeInViewport();
    await expect(row).toHaveAttribute("aria-expanded", "false");
});

test("should keep the newest status when a fetch of the build answers after later updates", async ({ page, wake }) => {
    // The page fetches the build as its connection opens. The browser may
    // hand the answer over after live updates that came later
    const gate = await wake.gate();
    const job = await wake.createJob(`tasks:\n  - name: Wait\n    run: ${gate.command}\n  - name: Done\n    run: echo done\n`);
    const id = await wake.runJob(job);
    let release;
    const released = new Promise((go) => (release = go));
    let answered;
    const answer = new Promise((done) => (answered = done));
    let fetches = 0;
    await page.route(new RegExp(`/api/build/${id}$`), async (route) => {
        // The build as it is now
        const response = await route.fetch();
        if (++fetches === 2) {
            await released;
            await route.fulfill({ response });
            answered();
            return;
        }
        await route.fulfill({ response });
    });
    await wake.livePage(`/build/${id}`);
    await expect.poll(() => fetches).toBeGreaterThanOrEqual(2);
    await gate.release();
    await wake.waitForBuild(id, "finished");
    const running = page.locator("[data-cy-status=running]");
    await expect(running).toHaveCount(0);

    // The answer of the second fetch, with the build still waiting
    release();
    await answer;
    await page.waitForTimeout(300);
    await expect(running).toHaveCount(0);
    await expect(page.locator("[data-cy-status=finished]").first()).toBeVisible();
});
