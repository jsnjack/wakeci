import { test, expect } from "./fixtures.js";

test("should open the pages from the menu on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByTestId("page-title")).toHaveText("Feed");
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
