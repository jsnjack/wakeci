import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

// The jobs page as a status board (J1) and the run form (J2). Each test
// filters the page to its own jobs.

test("should show each job's builds, its failure and its next run", async ({ page, wake }) => {
    const prefix = `board-${randomUUID().slice(0, 8)}`;
    const failing = await wake.createJob("tasks:\n  - name: Fail\n    run: exit 1\n", `${prefix}-failing`);
    const scheduled = await wake.createJob('interval: "0 0 1 1 *"\ntasks:\n  - name: Pass\n    run: "true"\n', `${prefix}-scheduled`);
    const first = await wake.runJob(failing);
    await wake.waitForBuild(first, "failed");
    await wake.waitForBuild(await wake.runJob(failing), "failed");
    await page.goto(`/jobs?q=${prefix}`);
    const row = page.getByTestId(failing);
    await expect(row.getByTestId("outcome-strip").locator("[data-cy-status=failed]")).toHaveCount(2);
    await expect(row.getByTestId("job-failing")).toContainText(`Failing since #${first}`);
    await expect(page.getByTestId(scheduled).getByTestId("job-next-run")).toContainText("next in");
    // The filter is in the address, so it stays after a reload
    await expect(page.getByTestId("filter")).toHaveValue(prefix);
});

test("should line up the jobs' columns in all groups, under their headings", async ({ page, wake }) => {
    const id = randomUUID().slice(0, 8);
    const failing = await wake.createJob(`group: A ${id}\ntasks:\n  - name: Fail\n    run: exit 1\n`, `a${id}`);
    const passing = await wake.createJob(
        `group: B ${id}\ninterval: "0 0 1 1 *"\ntasks:\n  - name: Pass\n    run: "true"\n`,
        `b-${"long-name-".repeat(5)}${id}`,
    );
    await wake.createJob(`group: B ${id}\ntasks: []\n`, `c${id}`);
    await wake.waitForBuild(await wake.runJob(failing), "failed");
    for (let i = 0; i < 3; i++) await wake.waitForBuild(await wake.runJob(passing), "finished");
    for (const width of [1440, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/jobs?q=${id}`);
        await expect(page.getByTestId(passing).getByTestId("job-last-run")).toContainText("Finished");
        await expect(page.getByTestId(`c${id}`).getByTestId("job-last-run")).toContainText("No builds");
        for (const heading of ["Last build", "Recent builds", "Schedule"]) {
            await expect(page.getByTestId("jobs-container").getByText(heading, { exact: true })).toHaveCount(1);
        }
        // One left edge for each column, the heading's included
        const edges = await page.getByTestId("jobs-container").evaluate((container) =>
            ["state", "strip", "schedule", "active"].map((column) => {
                const cells = [...container.querySelectorAll(`.job-${column}`)];
                return { cells: cells.length, edges: new Set(cells.map((cell) => Math.round(cell.getBoundingClientRect().left))).size };
            }),
        );
        expect(edges, `at ${width} px`).toEqual(Array(4).fill({ cells: 4, edges: 1 }));
    }
});

test("should pin jobs above the others, and sort by recent failure", async ({ page, wake }) => {
    const prefix = `pin-${randomUUID().slice(0, 8)}`;
    const a = await wake.createJob(undefined, `${prefix}-a`);
    const b = await wake.createJob("tasks:\n  - name: Fail\n    run: exit 1\n", `${prefix}-b`);
    await wake.waitForBuild(await wake.runJob(b), "failed");
    await page.goto(`/jobs?q=${prefix}`);
    const rows = page.getByTestId("jobs-container").locator(`[data-cy^="${prefix}"]`);
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toHaveAttribute("data-cy", a);
    await page.getByTestId("sort-failed").click();
    await expect(rows.first()).toHaveAttribute("data-cy", b);
    await page.getByTestId("sort-name").click();
    await page.getByTestId(b).getByTestId("pin-job").click();
    await expect(rows.first()).toHaveAttribute("data-cy", b);
    await page.reload();
    await expect(rows.first()).toHaveAttribute("data-cy", b);
});

test("should group jobs by their group or the start of their names", async ({ page, wake }) => {
    const id = randomUUID().slice(0, 8);
    await wake.createJob(undefined, `grp${id}-one`);
    await wake.createJob(undefined, `grp${id}-two`);
    await wake.createJob(`group: Deploys ${id}\ntasks:\n  - name: Hi\n    run: "true"\n`, `other${id}`);
    await wake.createJob(undefined, `solo${id}`);
    // Grouped from the start; a job alone under its name goes under Other
    await page.goto(`/jobs?q=${id}`);
    await expect(page.getByTestId("group-jobs")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("job-group")).toHaveText([`Deploys ${id}`, `grp${id}`, "Other"]);
    // A search doesn't move a job to another heading, nor does a pin
    await page.getByTestId("filter").fill(`grp${id}-two`);
    await expect(page.getByTestId("job-group")).toHaveText([`grp${id}`]);
    await page.getByTestId("filter").fill(`grp${id}`);
    await page.getByTestId(`grp${id}-one`).getByTestId("pin-job").click();
    await expect(page.getByTestId("job-group")).toHaveText(["Pinned", `grp${id}`]);
    await page.getByTestId(`grp${id}-one`).getByTestId("pin-job").click();
    // Other alone says nothing
    await page.getByTestId("filter").fill(`solo${id}`);
    await expect(page.getByTestId(`solo${id}`)).toBeVisible();
    await expect(page.getByTestId("job-group")).toHaveCount(0);
    await page.getByTestId("filter").fill(id);
    await expect(page.getByTestId("job-group")).toHaveCount(3);
    // The user's choice wins, also after a reload
    await page.getByTestId("group-jobs").click();
    await expect(page.getByTestId("job-group")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId(`other${id}`)).toBeVisible();
    await expect(page.getByTestId("job-group")).toHaveCount(0);
});

test("should bring the group of the last failure to the top", async ({ page, wake }) => {
    const id = randomUUID().slice(0, 8);
    const fails = "tasks:\n  - name: Fail\n    run: exit 1\n";
    await wake.createJob(undefined, `a${id}-one`);
    await wake.createJob(undefined, `a${id}-two`);
    await wake.createJob(undefined, `b${id}-one`);
    const first = await wake.createJob(fails, `b${id}-two`);
    const solo = await wake.createJob(fails, `solo${id}`);
    await page.goto(`/jobs?q=${id}`);
    const headings = page.getByTestId("job-group");
    await expect(headings).toHaveText([`a${id}`, `b${id}`, "Other"]);
    await wake.waitForBuild(await wake.runJob(first), "failed");
    await page.reload();
    await page.getByTestId("sort-failed").click();
    await expect(headings).toHaveText([`b${id}`, `a${id}`, "Other"]);
    await wake.waitForBuild(await wake.runJob(solo), "failed");
    await page.reload();
    await page.getByTestId("sort-failed").click();
    await expect(headings).toHaveText(["Other", `b${id}`, `a${id}`]);
    await page.getByTestId("sort-name").click();
    await expect(headings).toHaveText([`a${id}`, `b${id}`, "Other"]);
});

test("should explain the run form's parameters and start each run from the defaults", async ({ page, wake }) => {
    const name = await wake.createJob(`
params:
  - TARGET: staging
  - CLEANUP: "false"
  - BRANCH_LABEL: main
param_info:
  TARGET: {desc: "Where it deploys", options: [staging, prod]}
  CLEANUP: {type: bool}
tasks:
  - name: Print
    run: echo "$TARGET $CLEANUP $BRANCH_LABEL"
`);
    await page.goto(`/jobs?q=${name}`);
    await page.getByTestId(name).getByTestId("run-job-button").click();
    const form = page.getByTestId("run-form");
    // The label first, then the job's order
    await expect(form.locator(".label-text")).toHaveText([/BRANCH_LABEL/, /TARGET/, /CLEANUP/]);
    await expect(form).toContainText("Where it deploys");
    await page.getByTestId("run-param-TARGET").fill("");
    await expect(page.getByTestId("run-empty-default")).toHaveText("Leave empty to use the default: staging");
    await page.getByTestId("run-param-TARGET").fill("prod");
    await page.getByTestId("run-param-CLEANUP").check();
    await expect(page.getByTestId("run-changed")).toHaveCount(2);
    await page.getByTestId("start-job-confirm").click();
    await expect(page.locator(".notification-content")).toContainText(/ #\d+ is queued/);

    // The next run starts from the job's defaults again: the browser keeps
    // no values, since they can hold secrets and artifacts can read them
    await page.getByTestId(name).getByTestId("run-job-button").click();
    await expect(page.getByTestId("run-param-TARGET")).toHaveValue("staging");
    await expect(page.getByTestId("run-param-CLEANUP")).not.toBeChecked();
    await expect(page.getByTestId("run-changed")).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith("runValues:")))).toEqual([]);
});
