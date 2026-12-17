import { test, expect } from "./fixtures.js";

// Names are often one long word, which nothing wraps unless told to. Pages
// and dialogs that show one stay inside the window, at the widths of a
// phone, a tablet and a laptop.
const sizes = [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1366, height: 768 },
];
const PARAM = "ARTIFACT_BUCKET_WITH_A_LONG_NAME";
const content = `desc: Long names
params:
  - BRANCH_LABEL: main
  - ${PARAM}: s3://example-artifacts/end-to-end/reports
tasks:
  - name: hi
    run: echo hi
`;

// What sticks out of the window, or makes a dialog, menu or list scroll
// sideways. Logs, code and wide tables scroll on purpose
function misplaced() {
    const own = ".cm-editor, .table-scroll, .tabbar, .segmented";
    const found = [];
    const name = (el) => `${el.tagName.toLowerCase()}.${el.className} "${el.textContent.trim().slice(0, 40)}"`;
    for (const el of (document.querySelector("dialog[open]") || document.body).querySelectorAll("*")) {
        if (el.closest(own) || el.closest("svg") || !el.checkVisibility()) {
            continue;
        }
        const { left, right, width } = el.getBoundingClientRect();
        if (width && (left < -1 || right > window.innerWidth + 1)) {
            found.push(`outside the window: ${name(el)}`);
        }
        const style = getComputedStyle(el);
        if (
            style.overflowX !== "visible" &&
            style.textOverflow !== "ellipsis" &&
            el.clientWidth > 2 &&
            el.scrollWidth > el.clientWidth + 1 &&
            !el.matches("input, select, textarea, .parts")
        ) {
            found.push(`wider than its box: ${name(el)}`);
        }
    }
    const dialog = document.querySelector("dialog[open]");
    if (dialog && dialog.scrollWidth > dialog.clientWidth) {
        found.push("the dialog scrolls sideways");
    }
    return found;
}

for (const size of sizes) {
    test(`long names stay inside pages and dialogs at ${size.width} px`, async ({ page, wake }) => {
        const job = await wake.createJob(content, `end_to_end_tests_chrome_firefox_webkit_on_every_operating_system_${Date.now()}_${size.width}`);
        const id = await wake.runJob(job, { BRANCH_LABEL: "T-10234-a-branch-name-that-somebody-made-far-too-long" });
        await wake.waitForBuild(id);
        const row = page.getByTestId(job);
        const dialog = page.locator("dialog[open]");
        await page.setViewportSize(size);
        const check = async (what) => expect(await page.evaluate(misplaced), what).toEqual([]);

        await page.goto("/");
        await expect(page.getByTestId("feed-container")).toContainText(job);
        await check("feed");
        await page.getByRole("button", { name: "Jobs", exact: true }).click();
        await expect(page.getByRole("menuitemcheckbox", { name: job }).first()).toBeVisible();
        await check("the feed's jobs menu");

        await page.goto("/jobs");
        await expect(row).toBeVisible();
        await check("jobs");
        await row.getByTestId("run-job-button").click();
        await expect(dialog).toContainText(job);
        await check("run form");
        await page.keyboard.press("Escape");
        if (size.width < 600) {
            // A phone has room for Run; the menu has the rest
            await expect(row.getByTestId("delete-job-button")).toBeHidden();
            await row.getByTestId("job-menu").click();
            await check("job menu");
            await page.getByRole("menuitem", { name: "Delete" }).click();
        } else {
            await row.getByTestId("delete-job-button").click();
        }
        await expect(dialog).toContainText(job);
        await check("delete dialog");

        await page.goto(`/build/${id}`);
        await expect(page.getByRole("heading", { name: job })).toBeVisible();
        await check("build");
        await page.getByTestId("all-params").click();
        await expect(page.getByTestId("params-list")).toBeVisible();
        await check("parameters");
        // The values keep room next to a long name
        const value = page.getByTestId("params-list").locator("dd").last();
        expect((await value.boundingBox()).width).toBeGreaterThan(100);

        await page.goto(`/job/${job}/insights`);
        await expect(page.getByTestId("in-history")).toContainText(job);
        await check("insights");

        await page.goto("/keys/new");
        await page.getByTestId("jobs-selected").click();
        await expect(page.getByTestId(`key-job-${job}`)).toBeVisible();
        await check("job picker");

        await page.goto("/help#mcp");
        await expect(page.getByTestId("mcp-tools")).toBeVisible();
        await check("MCP tools");
    });
}
