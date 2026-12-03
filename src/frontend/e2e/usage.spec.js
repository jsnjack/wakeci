import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

// newKey makes a read key and a request context that sends it, without the
// worker's session
async function newKey(backend, playwright) {
    const name = `usage ${randomUUID()}`;
    const response = await backend.api.post("/api/keys/", {
        data: new URLSearchParams({ name, scope: "read", allJobs: "true", expiresInDays: "1" }).toString(),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    expect(response.status(), await response.text()).toBe(200);
    const { key, token } = await response.json();
    const api = await playwright.request.newContext({
        baseURL: backend.url,
        storageState: { cookies: [], origins: [] },
        extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    return { key, name, api };
}

// callTool calls an MCP tool the way a client does, in one request to /mcp
async function callTool(api, name, args = {}) {
    const response = await api.post("/mcp", {
        data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
        headers: { Accept: "application/json, text/event-stream" },
    });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
}

test("API usage shows a key's requests and MCP tool calls by route and tool", async ({ page, backend, playwright }) => {
    const { key, name, api } = await newKey(backend, playwright);
    expect((await api.get("/api/jobs/")).status()).toBe(200);
    expect((await api.get("/api/jobs/")).status()).toBe(200);
    expect((await api.get("/api/build/999999")).status()).toBe(404);
    expect((await api.get("/api/settings")).status()).toBe(403);
    const whoami = await callTool(api, "whoami");
    expect(whoami.result?.isError, JSON.stringify(whoami)).toBeFalsy();
    const refused = await callTool(api, "build_summary", { id: 999999 });
    expect(refused.result?.isError, JSON.stringify(refused)).toBe(true);
    await api.dispose();

    // Other tests' requests share the server, so the page shows only the key's
    await page.goto(`/analytics/usage?who=${encodeURIComponent(`apikey:${key.id}`)}`);
    await expect(page.getByTestId("analytics-usage-tab")).toHaveClass(/active/);
    await expect(page.getByTestId("tile-requests").getByTestId("tile-value")).toHaveText("6");
    await expect(page.getByTestId("tile-serverErrors").getByTestId("tile-value")).toHaveText("0");
    await expect(page.getByTestId("tile-toolCalls").getByTestId("tile-value")).toHaveText("2");
    await expect(page.getByTestId("tile-toolCalls")).toContainText("1 failed");

    const routes = page.getByTestId("routes-row");
    await expect(routes).toHaveCount(4);
    await expect(routes.filter({ hasText: "GET /api/jobs/" })).toContainText("API with key");
    await expect(routes.filter({ hasText: "GET /api/jobs/" }).locator("td").nth(2)).toHaveText("2");
    await expect(routes.filter({ hasText: "GET /api/build/{id}" }).locator("td").nth(5)).toHaveText("1");
    // A route keys can't use is refused without naming it
    await expect(routes.filter({ hasText: "No matching route" }).locator("td").nth(4)).toHaveText("1");
    await expect(routes.filter({ hasText: "POST /mcp" })).toContainText("MCP");

    const tools = page.getByTestId("tools-row");
    await expect(tools).toHaveCount(2);
    await expect(tools.filter({ hasText: "whoami" }).locator("td").nth(2)).toHaveText("100%");
    await expect(tools.filter({ hasText: "build_summary" }).locator("td").nth(4)).toHaveText("1");

    // A key shows its whole name, with its ID under it
    const person = page.getByTestId("person").filter({ hasText: name });
    await expect(person).toContainText(name);
    await expect(person.getByTestId("bar-meta")).toHaveText(`key ${key.id}`);
    await expect(person).toHaveAttribute("data-tip", /^6 requests: 4 succeeded/);
    // The key's bar is split by outcome, the successful requests first
    const parts = person.locator("[data-cy-outcome]");
    await expect(parts).toHaveCount(3);
    expect(await parts.evaluateAll((spans) => spans.map((s) => s.dataset.cyOutcome))).toEqual(["success", "refused", "clientError"]);
    await expect(page.getByTestId("people-legend")).toHaveText(/success.*refused.*client error/);
    await expect(page.getByTestId("interface")).toHaveCount(2);
    const keyParts = page.getByTestId("interface").filter({ hasText: "API with key" }).locator("[data-cy-outcome]");
    expect(await keyParts.evaluateAll((spans) => spans.map((s) => s.dataset.cyOutcome))).toEqual(["success", "refused", "clientError"]);
    // A count and its share stay on one line
    const count = page.getByTestId("interface").filter({ hasText: "API with key" }).getByTestId("bar-count");
    expect(await count.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(30);
    await expect(page.getByTestId("interface").filter({ hasText: "MCP" }).locator("[data-cy-outcome]")).toHaveCount(1);
    await expect(page.getByTestId("interfaces-legend")).toHaveText(/success.*refused.*client error/);

    // The routes table sorts and filters, and keeps both in the address
    await page.getByTestId("routes-search").fill("mcp");
    await expect(routes).toHaveCount(1);
    await expect(page).toHaveURL(/routesSearch=mcp/);
    await page.getByTestId("routes-search").fill("");
    await page.getByTestId("routes").getByRole("columnheader", { name: "Client errors" }).click();
    await expect(page).toHaveURL(/routesSort=-clientError/);
    await expect(routes.first()).toContainText("GET /api/build/{id}");
    await page.reload();
    await expect(routes.first()).toContainText("GET /api/build/{id}");
    await expect(page.getByTestId("routes").getByRole("columnheader", { name: "Client errors" })).toHaveAttribute("aria-sort", "descending");

    // The interface filter keeps the address and every way in
    await page.getByTestId("via-filter").click();
    await page.getByTestId("via-filter").fill("MCP");
    await page.getByTestId("via-filter").press("Enter");
    await expect(page).toHaveURL(/via=mcp/);
    await expect(page.getByTestId("tile-requests").getByTestId("tile-value")).toHaveText("2");
    await expect(page.getByTestId("interface")).toHaveCount(2);

    // The tab opens the page without filters, although the page stays the same
    await page.getByTestId("analytics-usage-tab").click();
    await expect(page).toHaveURL("/analytics/usage");
    await expect(page.getByTestId("via-filter")).toHaveValue("All");

    await page.getByTestId("analytics-builds-tab").click();
    await expect(page).toHaveURL("/analytics");
    await expect(page.getByTestId("analytics-builds-tab")).toHaveClass(/active/);
});

// asMember makes the page believe it is logged in as a single sign-on user
// whose groups allow grants. The backend still sees the admin session: this
// checks what the pages show, the Go tests what the API allows.
async function asMember(page, grants) {
    await page.route("**/auth/_isLoggedIn", (route) => route.fulfill({ json: { user: "sam@example.com", admin: false, grants } }));
}

test("a single sign-on user with write gets the API usage tab, others don't", async ({ page }) => {
    await asMember(page, [{ scopes: ["read", "run", "write"], allJobs: true, jobs: [], patterns: [] }]);
    await page.goto("/analytics");
    await page.getByTestId("analytics-usage-tab").click();
    await expect(page).toHaveURL("/analytics/usage");
    await expect(page.getByTestId("usage-filters")).toBeVisible();

    await page.unrouteAll();
    await asMember(page, [{ scopes: ["read", "run"], allJobs: true, jobs: [], patterns: [] }]);
    await page.goto("/analytics");
    await expect(page.getByTestId("tile-builds").or(page.getByTestId("analytics-empty"))).toBeVisible();
    await expect(page.getByTestId("analytics-tabs")).toHaveCount(0);
    await page.goto("/analytics/usage");
    await expect(page).toHaveURL("/analytics");
});
