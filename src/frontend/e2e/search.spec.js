import { test, expect } from "./fixtures.js";

// One search box everywhere: / moves to it, a button clears it, and the
// address keeps it

const FAST = "tasks:\n  - name: Talk\n    run: echo hi\n";

// More than four people, so the keys have a search
async function peopleWithKeys(page) {
    const people = ["ann", "ben", "cat", "dan", "eve"].map((name) => `${name}@example.com`);
    const key = (person, i) => ({
        id: `00000000000${i}`,
        name: `${person.split("@")[0]}-ci`,
        createdBy: person,
        scopes: ["read"],
        allJobs: true,
        jobs: [],
        patterns: [],
        createdAt: "2026-11-01T00:00:00Z",
    });
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) => route.fulfill({ json: { admin: true, people, signedIn: [], today: "2026-12-17", keys: people.map(key) } }),
    );
}

test("should move to the page's search with / and clear it with its button", async ({ page, wake }) => {
    // Two jobs, so their table has a search
    await wake.waitForBuild(await wake.runJob(await wake.createJob(FAST)));
    const build = await wake.runJob(await wake.createJob(FAST));
    await wake.waitForBuild(build);
    await peopleWithKeys(page);
    for (const [path, cy] of [
        ["/", "filter"],
        ["/jobs", "filter"],
        ["/keys", "key-search"],
        ["/analytics", "jobs-table-search"],
        [`/build/${build}`, "search-all"],
    ]) {
        await page.goto(path);
        const search = page.getByTestId(cy);
        await expect(search, path).toBeVisible();
        await page.keyboard.press("/");
        await expect(search, path).toBeFocused();
        await expect(search, path).toHaveValue("");
        // Typed in it, / is a character
        await page.keyboard.type("a/b");
        await expect(search, path).toHaveValue("a/b");
        await page.getByTestId(`${cy}-clear`).click();
        await expect(search, path).toHaveValue("");
        await expect(search, path).toBeFocused();
        await expect(page.getByTestId(`${cy}-clear`), path).toHaveCount(0);
    }
});

test("should keep the keys' search in the address", async ({ page }) => {
    await peopleWithKeys(page);
    await page.goto("/keys");
    await page.getByTestId("key-search").fill("ann");
    await expect(page.getByTestId("key-ann-ci")).toBeVisible();
    await expect(page.getByTestId("key-ben-ci")).toHaveCount(0);
    await expect(page).toHaveURL(/\/keys\?q=ann$/);
    await page.reload();
    await expect(page.getByTestId("key-search")).toHaveValue("ann");
    await expect(page.getByTestId("key-ann-ci")).toBeVisible();
    await expect(page.getByTestId("key-ben-ci")).toHaveCount(0);
});

test("should keep the opened logs in the address", async ({ page, wake }) => {
    const job = await wake.createJob("tasks:\n  - name: One\n    run: echo first\n  - name: Two\n    run: echo second\n  - name: Three\n    run: echo third\n");
    const id = await wake.runJob(job);
    await wake.waitForBuild(id);
    await page.goto(`/build/${id}`);
    const tasks = page.getByTestId("task-title");
    await tasks.nth(0).click();
    await tasks.nth(2).click();
    await expect(page).toHaveURL(`${wake.url}/build/${id}#t0,t2`);
    await page.reload();
    await expect(page.locator("body")).toContainText("> Running command: echo first");
    await expect(page.locator("body")).toContainText("> Running command: echo third");
    await expect(tasks.nth(1)).toHaveAttribute("aria-expanded", "false");
    await tasks.nth(0).click();
    await tasks.nth(2).click();
    await expect(page).toHaveURL(`${wake.url}/build/${id}`);
});
