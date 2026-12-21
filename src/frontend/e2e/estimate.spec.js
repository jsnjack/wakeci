import { test, expect } from "./fixtures.js";

// A running build says when it should end: the time left, then how far over
// its job's usual time it runs, or its step while the job has no estimate.
// A ring around its icon shows the same, instead of a turning icon

test("should say how long a running build has left, then how far over the usual time it runs", async ({ page, wake, backend }) => {
    const job = await wake.createJob(`
desc: Estimate
params:
  - SLEEP: "4"
tasks:
  - name: Work
    run: sleep $SLEEP
`);
    // Three finished builds give the job an estimate of about 4 seconds
    const finished = [await wake.runJob(job), await wake.runJob(job), await wake.runJob(job)];
    for (const id of finished) {
        await wake.waitForBuild(id);
    }

    const id = await wake.runJob(job, { SLEEP: "600" });
    const build = (await (await backend.api.get(`/api/build/${id}`)).json()).status_update;
    expect(build.eta).toBeGreaterThan(0);
    expect(build.etaSlow).toBeGreaterThanOrEqual(build.eta);

    await wake.showFeed(job);
    const row = page.locator(`[data-cy-build="${id}"]`);
    const estimate = row.getByTestId("estimate");
    await expect(estimate).toHaveText(/^~\d+s left$/);
    await expect(estimate).toHaveText(/^\d+s over usual$/, { timeout: 15000 });
    await expect(row.locator("[data-cy-status=running]")).toHaveAttribute("data-progress", "100");

    await page.goto(`/build/${id}`);
    await expect(page.getByTestId("build-facts").getByTestId("estimate")).toHaveText(/^\d+s over the usual \d+s(–\d+s)?$/);
    // The header's icon comes before those of the tasks
    await expect(page.locator("[data-cy-status=running]").first()).toHaveAttribute("data-progress", "100");
});

test("should count the steps of a running build while its job has no estimate", async ({ page, wake }) => {
    const gate = await wake.gate();
    const job = await wake.createJob(`
desc: Steps
tasks:
  - name: First
    run: "true"
  - name: Second
    run: ${gate.command}
`);
    const id = await wake.runJob(job);
    await wake.showFeed(job);
    const row = page.locator(`[data-cy-build="${id}"]`);
    await expect(row.getByTestId("estimate")).toHaveText("step 2 of 2");
    // One of the two steps ended
    await expect(row.locator("[data-cy-status=running]")).toHaveAttribute("data-progress", "50");

    await page.goto(`/build/${id}`);
    await expect(page.getByTestId("build-facts")).toContainText("Running for");
    await expect(page.getByTestId("build-facts").getByTestId("estimate")).toHaveCount(0);
    await gate.release();
});
