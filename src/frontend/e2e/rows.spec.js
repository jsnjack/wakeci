import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

// Every list works the same way: a click anywhere on a row opens what it is
// about, and its end has the main action and a menu with the rest

const FAST = "desc: Says hi\ntasks:\n  - name: Talk\n    run: echo hi\n";

async function lists(wake, backend) {
    const job = await wake.createJob(FAST);
    const build = await wake.runJob(job);
    await wake.waitForBuild(build);
    const keyName = `key-${randomUUID()}`;
    const { key } = await (await backend.api.post("/api/keys/", { form: { name: keyName, scope: "read", allJobs: "true", expiresInDays: "1" } })).json();
    const group = `Team ${randomUUID()}`;
    await expect(await backend.api.post("/api/groups/", { form: { name: group, scope: "read", allJobs: "true" } })).toBeOK();
    return [
        { list: `/?q=${job}`, row: (page) => page.locator(`[data-cy-build="${build}"]`), opens: `/build/${build}`, main: "Run again" },
        { list: "/jobs", row: (page) => page.getByTestId(job), opens: `/job/${job}/insights`, main: "Run" },
        { list: "/keys", row: (page) => page.getByTestId(`key-${keyName}`), opens: `/keys/${key.id}/edit` },
        { list: "/settings", row: (page) => page.getByTestId(`group-${group}`), opens: `/settings/groups/${encodeURIComponent(group)}` },
    ];
}

test("should open what a row is about with a click anywhere on it", async ({ page, context, wake, backend }) => {
    await page.setViewportSize({ width: 1300, height: 900 });
    for (const { list, row, opens } of await lists(wake, backend)) {
        await page.goto(list);
        await expect(row(page), list).toBeVisible();
        // Its left edge, where no text or control is
        const edge = { position: { x: 4, y: 8 } };
        const opened = context.waitForEvent("page");
        await row(page).click({ ...edge, modifiers: ["ControlOrMeta"] });
        const tab = await opened;
        await expect(tab, `${list} in a new tab`).toHaveURL(`${wake.url}${opens}`);
        await tab.close();
        await expect(row(page), list).toBeVisible();
        await row(page).click(edge);
        await expect(page, list).toHaveURL(`${wake.url}${opens}`);
    }
});

for (const width of [1300, 800, 390]) {
    test(`should show a row's actions without pointing at it, at ${width} px`, async ({ page, wake, backend }) => {
        await page.setViewportSize({ width, height: 900 });
        for (const { list, row, main } of await lists(wake, backend)) {
            await page.goto(list);
            await expect(row(page), list).toBeVisible();
            const actions = row(page).locator(".row-actions");
            await expect(actions, list).toHaveCSS("opacity", "1");
            await expect(actions.locator("> .btn"), list).toHaveCount(main ? 1 : 0);
            if (main) {
                await expect(actions.locator("> .btn"), list).toBeVisible();
                await expect(actions.getByText(main, { exact: true }), list).toBeVisible({ visible: width > 600 });
            }
            await actions.locator(".menu > button").click();
            await expect(row(page).getByRole("menu"), list).toBeVisible();
            // The menu isn't a click on the row
            await expect(page, list).toHaveURL(`${wake.url}${list}`);
        }
    });
}
