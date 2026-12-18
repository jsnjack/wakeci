import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

// Every form warns before changes are lost, says whether there are any, and
// stays on the page when it saves

const FILE = "desc: Before\ntasks: []\n";

// How to change each form, and how to read what was changed
const forms = [
    { name: "settings", path: () => "/settings", change: (page) => page.getByTestId("api-key-rate").fill("77"), field: "api-key-rate" },
    { name: "a new key", path: () => "/keys/new", change: (page) => page.getByTestId("key-name").fill("draft"), field: "key-name" },
    { name: "a new group", path: () => "/settings/groups/new", change: (page) => page.getByTestId("group-name").fill("Draft"), field: "group-name" },
    {
        name: "a key",
        path: async (backend) => {
            const form = { name: `key-${randomUUID()}`, scope: "read", allJobs: "true", expiresInDays: "1" };
            const { key } = await (await backend.api.post("/api/keys/", { form })).json();
            return `/keys/${key.id}/edit`;
        },
        change: (page) => page.getByTestId("key-name").fill("draft"),
        field: "key-name",
    },
];

for (const { name, path, change, field } of forms) {
    test(`should ask before changes to ${name} are lost`, async ({ page, backend }) => {
        const url = await path(backend);
        await page.goto(url);
        await expect(page.getByTestId(field)).toBeVisible();
        // Nothing changed, so nothing is asked
        await page.getByTestId("nav-jobs").click();
        await expect(page).toHaveURL(/\/jobs$/);
        await page.goBack();
        await expect(page.getByTestId(field)).toBeVisible();
        await change(page);
        const changed = await page.getByTestId(field).inputValue();

        await page.getByTestId("nav-jobs").click();
        await expect(page.getByTestId("ask")).toContainText("Leave without saving?");
        await page.getByTestId("ask-cancel").click();
        await expect(page).toHaveURL(new RegExp(`${url}$`));
        await expect(page.getByTestId(field)).toHaveValue(changed);

        // The browser's own buttons ask too, and stay where they were
        await page.evaluate(() => window.history.forward());
        await expect(page.getByTestId("ask")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page).toHaveURL(new RegExp(`${url}$`));
        await expect(page.getByTestId(field)).toHaveValue(changed);

        await page.getByTestId("logout").click();
        await expect(page.getByTestId("ask")).toBeVisible();
        await page.getByTestId("ask-cancel").click();
        await expect(page.getByTestId("ask")).toBeHidden();

        await page.getByTestId("nav-jobs").click();
        await page.getByTestId("leave-confirm").click();
        await expect(page).toHaveURL(/\/jobs$/);
    });
}

test("should warn about an unsaved job file, also on reload", async ({ page, wake }) => {
    const name = await wake.createJob(FILE);
    await page.goto(`/job/${name}`);
    const editor = page.locator("[data-cy=editor] .cm-content");
    const bar = page.getByTestId("save-bar");
    await expect(editor).toContainText("desc: Before");
    await expect(bar).toContainText("No changes");
    await expect(page.getByTestId("save-button")).toBeDisabled();
    await editor.fill("desc: After\ntasks: []\n");
    await expect(bar).toContainText("Unsaved changes");

    const asked = [];
    page.on("dialog", (dialog) => {
        asked.push(dialog.type());
        return dialog.dismiss();
    });
    await page.evaluate(() => {
        window.sameLoad = true;
        window.location.reload();
    });
    await expect.poll(() => asked).toEqual(["beforeunload"]);
    expect(await page.evaluate(() => window.sameLoad)).toBe(true);
    await expect(editor).toContainText("desc: After");

    // Undo puts the saved file back
    await page.getByTestId("undo-changes").click();
    await expect(editor).toContainText("desc: Before");
    await expect(bar).toContainText("No changes");

    // Ctrl+S saves and stays
    await editor.fill("desc: After\ntasks: []\n");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.locator(".notification-content")).toContainText(`${name} saved`);
    await expect(bar).toContainText("No changes");
    await expect(page).toHaveURL(`${wake.url}/job/${name}`);
    await page.getByTestId("nav-jobs").click();
    await expect(page.getByTestId(name)).toContainText("After");
});

test("should not take a file's line endings for a change", async ({ page, wake }) => {
    const name = await wake.createJob(FILE.replaceAll("\n", "\r\n"));
    await page.goto(`/job/${name}`);
    await expect(page.locator("[data-cy=editor] .cm-content")).toContainText("desc: Before");
    await expect(page.getByTestId("save-bar")).toContainText("No changes");
});

test("should keep Save in reach in a long job file", async ({ page, wake }) => {
    const name = await wake.createJob(`tasks:\n${"  - name: Talk\n    run: echo hi\n".repeat(80)}`);
    await page.setViewportSize({ width: 1200, height: 600 });
    await page.goto(`/job/${name}`);
    await expect(page.locator("[data-cy=editor] .cm-content")).toContainText("tasks:");
    await expect(page.getByTestId("save-button")).toBeInViewport({ ratio: 1 });
});

test("should undo the changes to a key's access", async ({ page, backend }) => {
    const form = { name: `key-${randomUUID()}`, scope: "read", allJobs: "true", expiresInDays: "1" };
    const { key } = await (await backend.api.post("/api/keys/", { form })).json();
    await page.goto(`/keys/${key.id}/edit`);
    await page.getByTestId("jobs-selected").check({ force: true });
    await page.getByTestId("key-patterns").fill("nightly_*");
    await expect(page.getByTestId("save-bar")).toContainText("Unsaved changes");
    await page.getByTestId("undo-changes").click();
    await expect(page.getByTestId("jobs-all")).toBeChecked();
    await expect(page.getByTestId("key-patterns")).toHaveCount(0);
    await expect(page.getByTestId("save-bar")).toContainText("No changes");
});
