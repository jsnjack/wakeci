import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

test("should open the pages from the menu on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByTestId("page-title")).toHaveText("Builds");
    // The links don't fit; the menu has them
    await expect(page.getByTestId("nav-jobs")).toBeHidden();
    await page.getByTestId("nav-menu").click();
    await page.getByRole("menuitem", { name: "Jobs" }).click();
    await expect(page).toHaveURL(/\/jobs$/);
    await expect(page.getByRole("menu")).toHaveCount(0);
    // Esc and a click outside close it too
    await page.getByTestId("nav-menu").click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByTestId("nav-menu").click();
    await page.getByTestId("page-title").click();
    await expect(page.getByRole("menu")).toHaveCount(0);
});

test("should mark the open page in the header", async ({ page }) => {
    await page.goto("/jobs");
    await expect(page.getByTestId("nav-jobs")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("nav-feed")).not.toHaveAttribute("aria-current", "page");
});

test("should say which section a page belongs to, and link to it", async ({ page, wake, backend }) => {
    const name = await wake.createJob("tasks:\n  - name: Talk\n    run: echo hi\n");
    const id = await wake.runJob(name);
    await wake.waitForBuild(id);
    const keyName = `key-${randomUUID()}`;
    const { key } = await (await backend.api.post("/api/keys/", { form: { name: keyName, scope: "read", allJobs: "true", expiresInDays: "1" } })).json();
    const group = `Team ${randomUUID()}`;
    await expect(await backend.api.post("/api/groups/", { form: { name: group, scope: "read", allJobs: "true" } })).toBeOK();
    const pages = [
        // Its path, the menu's link, the header's title and the browser tab's
        [`/build/${id}`, "nav-feed", "Builds", `#${id}`, `✅ ${name} #${id}`],
        [`/job/${name}/insights`, "nav-jobs", "Jobs", name, `${name}: insights`],
        [`/job/${name}`, "nav-jobs", "Jobs", name, `${name}: edit`],
        ["/analytics/usage", "nav-analytics", "Analytics", "API usage", "API usage"],
        ["/keys/new", "nav-keys", "API keys", "New API key", "New API key"],
        [`/keys/${key.id}/edit`, "nav-keys", "API keys", keyName, `${keyName}: edit`],
        ["/settings/groups/new", "nav-settings", "Settings", "New SSO group", "New SSO group"],
        [`/settings/groups/${encodeURIComponent(group)}`, "nav-settings", "Settings", group, `${group}: edit group`],
        ["/settings/no-group", "nav-settings", "Settings", "Everyone else", "Everyone else"],
    ];
    for (const [path, nav, section, title, tab] of pages) {
        await page.goto(path);
        await expect(page.getByTestId(nav), path).toHaveAttribute("aria-current", "true");
        await expect(page.locator(".app-nav [aria-current]"), path).toHaveCount(1);
        await expect(page.getByTestId("section-link"), path).toHaveText(section);
        await expect(page.getByTestId("page-title"), path).toHaveText(title);
        await expect(page, path).toHaveTitle(`${tab} · wakeci`);
        await page.getByTestId("section-link").click();
        await expect(page.getByTestId(nav), path).toHaveAttribute("aria-current", "page");
    }
});

test("should give every page a title of its own in the browser's tab", async ({ page }) => {
    const titles = {
        "/": "Builds",
        "/jobs": "Jobs",
        "/analytics": "Analytics",
        "/keys": "API keys",
        "/settings": "Settings",
        "/help": "Job syntax: help",
        "/help#search": "Search syntax: help",
        "/help#rest": "REST API: help",
        "/help#mcp": "MCP: help",
        "/build/99999999": "Build not found",
        "/nowhere": "Page not found",
    };
    for (const [path, title] of Object.entries(titles)) {
        await page.goto("about:blank");
        await page.goto(path);
        await expect(page, path).toHaveTitle(`${title} · wakeci`);
    }
});

test("should name the page once, in its link where the links have names", async ({ page }) => {
    const shown = () =>
        page
            .getByRole("heading", { level: 1 })
            .first()
            .evaluate((title) => title.getBoundingClientRect().width > 1);
    await page.goto("/jobs");
    await expect(page.getByTestId("nav-jobs")).toHaveText(/Jobs/);
    expect(await shown()).toBe(false);
    // A screen reader still gets the page's heading
    await expect(page.getByRole("heading", { level: 1, name: "Jobs" })).toBeAttached();
    // Icons alone, and the phone's menu, don't name it
    for (const width of [1024, 390]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await shown(), `at ${width} px`).toBe(true);
    }
    // No link names this page
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto("/keys/new");
    await expect(page.getByTestId("page-title")).toHaveText("New API key");
    expect(await shown()).toBe(true);
});

test("should follow the system's theme until the user picks one", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await expect(page.locator("body")).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("body")).toHaveClass(/\blight\b/);

    // Picked, it stays, whatever the system says
    await page.getByTestId("toggle-theme").click();
    await expect(page.locator("body")).toHaveClass(/\bdark\b/);
    // The browser's own controls, such as checkboxes, follow it too
    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.reload();
    await expect(page.locator("body")).toHaveClass(/\bdark\b/);
});

test("a long job name in the title doesn't make the page wider than a phone", async ({ page, wake }) => {
    const name = await wake.createJob("tasks: []\n", `job-${"long-name-".repeat(6)}${Date.now()}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/job/${encodeURIComponent(name)}/insights`);
    await expect(page.getByTestId("page-title")).toContainText(name);
    await expect(page.getByTestId("insights-empty")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("should show a build's whole number in the title at every width", async ({ page, wake }) => {
    const job = await wake.createJob("tasks:\n  - name: Talk\n    run: echo hi\n");
    const id = await wake.runJob(job);
    await wake.waitForBuild(id);
    await page.goto(`/build/${id}`);
    const title = page.getByTestId("page-title");
    await expect(title).toHaveText(`#${id}`);
    for (const width of [360, 601, 700, 801, 900, 1024, 1025, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        // As wide as the number of a build on a busy server
        await title.evaluate((el) => (el.textContent = "#692455"));
        expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth), `${width} px`).toBeLessThanOrEqual(0);
    }
});
