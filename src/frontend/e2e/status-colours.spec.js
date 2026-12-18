import { test, expect } from "./fixtures.js";

// Every status is an icon on a filled circle, which must be easy to see in
// both themes: WCAG asks 3:1 of icons and 4.5:1 of text
const STATUSES = ["finished", "failed", "running", "timed-out", "aborted", "pending", "skipped"];

for (const theme of ["light", "dark"]) {
    test(`status icons stand out from their circles in the ${theme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto("/");
        await expect(page.locator("body")).toHaveClass(new RegExp(`\\b${theme}\\b`));
        const ratios = await page.evaluate((statuses) => {
            const luminance = (colour) => {
                const [r, g, b] = colour
                    .match(/[\d.]+/g)
                    .slice(0, 3)
                    .map((v) => v / 255)
                    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const el = document.body.appendChild(document.createElement("span"));
            return Object.fromEntries(
                statuses.map((status) => {
                    el.style.backgroundColor = `var(--status-${status})`;
                    el.style.color = `var(--on-status-${status})`;
                    const style = getComputedStyle(el);
                    const [light, dark] = [luminance(style.backgroundColor), luminance(style.color)].sort((a, b) => b - a);
                    return [status, (light + 0.05) / (dark + 0.05)];
                }),
            );
        }, STATUSES);
        for (const status of STATUSES) {
            expect(ratios[status], status).toBeGreaterThanOrEqual(5);
        }
    });
}
