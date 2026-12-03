import { test, expect } from "./fixtures.js";

test("should open API docs", async ({ page }) => {
    await page.goto("/docs/api/");
    await expect(page.locator("body")).toContainText("wakeci API documentation");
});

test("should open syntax docs", async ({ page }) => {
    await page.goto("/help");
    await expect(page.locator("body")).toContainText("Ask a cow to say something smart");
});

test("should describe the MCP tools from the server", async ({ page, wake }) => {
    await page.goto("/help#mcp");
    await expect(page.getByTestId("mcp-connect")).toContainText(`claude mcp add --transport http wakeci ${wake.url}/mcp`);
    const summary = page.getByTestId("mcp-tool-build_summary");
    await expect(summary).toContainText("id");
    await expect(summary).toContainText("integer, required");
    await expect(summary.getByTestId("mcp-tool-scope")).toHaveText("read");
    await expect(page.getByTestId("mcp-tool-run_job").getByTestId("mcp-tool-scope")).toHaveText("run");
    await expect(page.getByTestId("mcp-tools").locator("tbody tr")).toHaveCount(10);
});

test("should show the REST API docs in the page, in the app's theme", async ({ page }) => {
    await page.goto("/help");
    await page.getByTestId("help-tab-rest").click();
    await expect(page).toHaveURL(/\/help#rest$/);
    const docs = page.frameLocator("[data-cy=api-docs-frame]").locator("body");
    await expect(docs).toContainText("wakeci API documentation");
    // The docs take the app's colours, and change with its theme
    const theme = async () => ({
        dark: await page.evaluate(() => document.body.classList.contains("dark")),
        surface: await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--surface").trim()),
        docs: await docs.evaluate((body) => getComputedStyle(body).getPropertyValue("--scalar-background-1").trim()),
    });
    const before = await theme();
    expect(before.docs).toBe(before.surface);
    await expect(docs).toHaveClass(before.dark ? /dark-mode/ : /light-mode/);
    await page.locator("button:has(i:text-is('dark_mode'))").click();
    await expect(docs).toHaveClass(before.dark ? /light-mode/ : /dark-mode/);
    const after = await theme();
    expect(after.dark).toBe(!before.dark);
    expect(after.docs).toBe(after.surface);
    expect(after.docs).not.toBe(before.docs);
});

test("should give each MCP client its connect command with the key", async ({ page, context, wake }) => {
    const endpoint = `${wake.url}/mcp`;
    await page.goto("/help#mcp");
    await page.getByTestId("mcp-key").fill(" wk_id_secret ");
    const command = page.getByTestId("mcp-connect");
    await expect(command).toHaveText(`claude mcp add --transport http wakeci ${endpoint} \\\n  --header "Authorization: Bearer wk_id_secret"`);

    await page.getByTestId("mcp-client-codex").click();
    await expect(page.getByTestId("mcp-client-codex")).toHaveAttribute("aria-selected", "true");
    await expect(command).toHaveText(`export WAKECI_API_KEY=wk_id_secret\ncodex mcp add wakeci --url ${endpoint} --bearer-token-env-var WAKECI_API_KEY`);
    await expect(page.getByTestId("mcp-client-note")).toContainText("WAKECI_API_KEY");

    await page.getByTestId("mcp-client-copilot").click();
    await expect(command).toHaveText(`copilot mcp add --transport http wakeci ${endpoint} \\\n  --header "Authorization: Bearer wk_id_secret"`);
    await expect(page.getByTestId("mcp-vscode-install")).toBeHidden();

    await page.getByTestId("mcp-client-vscode").click();
    const server = { name: "wakeci", type: "http", url: endpoint, headers: { Authorization: "Bearer wk_id_secret" } };
    await expect(command).toHaveText(`code --add-mcp '${JSON.stringify(server, null, 2)}'`);
    const install = await page.getByTestId("mcp-vscode-install").getAttribute("href");
    expect(install.startsWith("vscode:mcp/install?")).toBe(true);
    expect(JSON.parse(decodeURIComponent(install.slice("vscode:mcp/install?".length)))).toEqual(server);

    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByTestId("mcp-copy").click();
    await expect(page.getByTestId("mcp-copy")).toContainText("check");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`code --add-mcp '${JSON.stringify(server, null, 2)}'`);

    // Without a key the commands show where it goes
    await page.getByTestId("mcp-key").fill("");
    await expect(command).toContainText("Bearer wk_...");
});

test("should tell an MCP client without a key to send one, and that there is no OAuth", async ({ backend, playwright }) => {
    const none = await playwright.request.newContext({ baseURL: backend.url, storageState: { cookies: [], origins: [] } });
    const call = { data: { jsonrpc: "2.0", id: 1, method: "tools/list" }, headers: { Accept: "application/json, text/event-stream" } };
    const missing = await none.post("/mcp", call);
    expect(missing.status()).toBe(401);
    expect(missing.headers()["www-authenticate"]).toBe('Bearer realm="wakeci"');
    expect(await missing.text()).toContain("API key");
    for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"]) {
        expect((await none.get(path)).status(), path).toBe(404);
    }

    const created = await backend.api.post("/api/keys/", {
        data: new URLSearchParams({ name: `mcp-auth-${Date.now()}`, scope: "read", allJobs: "true", expiresInDays: "1" }).toString(),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    const { token } = await created.json();
    const keyed = await playwright.request.newContext({
        baseURL: backend.url,
        storageState: { cookies: [], origins: [] },
        extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    const stream = await keyed.get("/mcp", { headers: { Accept: "text/event-stream" } });
    expect(stream.status()).toBe(405);
    expect(stream.headers()["allow"]).toBe("POST");
    const tools = await (await keyed.post("/mcp", call)).json();
    expect(tools.result.tools.map((tool) => tool.name)).not.toContain("run_job");
    await none.dispose();
    await keyed.dispose();
});

test("should serve the REST API as Markdown without credentials", async ({ backend, playwright }) => {
    const anonymous = await playwright.request.newContext({ baseURL: backend.url, storageState: { cookies: [], origins: [] } });
    const full = await anonymous.get("/llms-full.txt");
    expect(full.status()).toBe(200);
    expect(full.headers()["content-type"]).toContain("text/markdown");
    const text = await full.text();
    expect(text).toContain("### GET /api/feed");
    expect(text).toContain("### POST /api/job/{name}/run");
    expect(await (await anonymous.get("/docs/api.md")).text()).toBe(text);
    expect(await (await anonymous.get("/llms.txt")).text()).toContain("/llms-full.txt");
    await anonymous.dispose();
});

test("a full load of Help keeps the top bar's pages", async ({ page }) => {
    await page.goto("/help");
    await expect(page.getByTestId("nav-analytics")).toBeVisible();
});
