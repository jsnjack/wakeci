import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures.js";

const jobContent = (name) => `desc: ${name}\ntasks:\n  - name: Say hi\n    run: echo hi from ${name}\n`;

// keyAPI sends requests with nothing but the API key: no session cookie
async function keyAPI(playwright, backend, token) {
    return playwright.request.newContext({
        baseURL: backend.url,
        extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
}

const fakeKey = (id, name, createdBy, scopes = ["read"]) => ({
    id,
    name,
    createdBy,
    scopes,
    allJobs: true,
    jobs: [],
    patterns: [],
    createdAt: new Date().toISOString(),
});

test("should create a key that only works on its jobs", async ({ page, wake, backend, playwright }) => {
    const deploy = await wake.createJob(jobContent("deploy"), `keydeploy-${randomUUID()}`);
    const other = await wake.createJob(jobContent("other"), `keyother-${randomUUID()}`);
    const name = `deploy ${randomUUID()}`;

    await page.goto("/keys");
    await expect(page.getByTestId("nav-keys")).toBeVisible();
    await page.getByTestId("create-key-open").click();
    await expect(page).toHaveURL(/\/keys\/new$/);
    await page.getByTestId("key-name").fill(name);
    await page.getByTestId("scope-run").check({ force: true });
    await page.getByTestId("jobs-selected").check({ force: true });
    await page.getByTestId(`key-job-${deploy}`).locator("input").check({ force: true });
    await expect(page.getByTestId("key-jobs-count")).toContainText("1 of");
    await page.getByTestId("create-key").click();

    const tokenInput = page.getByTestId("new-key-token");
    await expect(tokenInput).toHaveValue(/^wk_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/);
    const token = await tokenInput.inputValue();
    await expect(page.getByTestId("new-key-example")).toContainText("/api/feed");

    const api = await keyAPI(playwright, backend, token);
    try {
        const jobs = await api.get("/api/jobs/");
        expect(jobs.status()).toBe(200);
        expect((await jobs.json()).map((job) => job.name)).toEqual([deploy]);
        expect((await api.post(`/api/job/${other}/run`)).status()).toBe(403);
        expect((await api.get("/api/settings")).status()).toBe(403);
        expect((await api.get("/api/keys/")).status()).toBe(403);
        expect((await api.post(`/api/job/${deploy}/run`, { form: { X: "{{ secrets.A }}" } })).status()).toBe(400);

        const run = await api.post(`/api/job/${deploy}/run`);
        expect(run.status()).toBe(200);
        expect((await api.get(`/api/build/${await run.json()}`)).status()).toBe(200);
        const otherBuild = await wake.runJob(other);
        expect((await api.get(`/api/build/${otherBuild}`)).status()).toBe(403);
        expect((await api.get(`/storage/build/${otherBuild}/`)).status()).toBe(403);
    } finally {
        await api.dispose();
    }

    await page.getByTestId("new-key-done").click();
    await expect(page).toHaveURL(/\/keys$/);
    const card = page.getByTestId(`key-${name}`);
    await expect(card).toContainText("read");
    await expect(card).toContainText("run");
    await expect(card.getByTestId("key-jobs")).toHaveText(deploy);
    await expect(card).toContainText("Used");
});

test("should select jobs by pattern", async ({ page, wake }) => {
    const prefix = `pattern${randomUUID().slice(0, 8)}`;
    const matching = await wake.createJob(jobContent("matching"), `${prefix}-deploy`);
    const other = await wake.createJob(jobContent("other"), `other-${randomUUID()}`);

    await page.goto("/keys/new");
    await page.getByTestId("jobs-selected").check({ force: true });
    await page.getByTestId("key-patterns").fill(`${prefix}*`);
    await expect(page.getByTestId(`key-job-${matching}`)).toContainText(`${prefix}*`);
    await expect(page.getByTestId(`key-job-${matching}`).locator("input")).toBeChecked();
    await expect(page.getByTestId(`key-job-${matching}`).locator("input")).toBeDisabled();
    await expect(page.getByTestId(`key-job-${other}`).locator("input")).not.toBeChecked();
    await expect(page.getByTestId(`key-job-${other}`).locator("input")).toBeEnabled();
});

test("should keep write keys on all jobs", async ({ page }) => {
    await page.goto("/keys/new");
    await page.getByTestId("jobs-selected").check({ force: true });
    await expect(page.getByTestId("key-patterns")).toBeVisible();
    await page.getByTestId("scope-write").check({ force: true });
    await expect(page.getByTestId("jobs-all")).toBeChecked();
    await expect(page.getByTestId("jobs-selected")).toBeDisabled();
    await expect(page.getByTestId("key-patterns")).toHaveCount(0);

    // Unticking write gives the job choice back
    await page.getByTestId("scope-write").uncheck({ force: true });
    await expect(page.getByTestId("jobs-selected")).toBeChecked();
    await expect(page.getByTestId("jobs-selected")).toBeEnabled();
    await expect(page.getByTestId("key-patterns")).toBeVisible();
});

test("should only check the job fields while they are shown", async ({ page }) => {
    await page.goto("/keys/new");
    await page.getByTestId("key-name").fill(`hidden ${randomUUID()}`);
    await page.getByTestId("jobs-selected").check({ force: true });
    await page.getByTestId("key-patterns").fill("bad/pattern");
    await page.getByTestId("create-key").click();
    await expect(page.locator("body")).toContainText("Patterns can't contain");
    await expect(page.getByTestId("new-key-token")).toHaveCount(0);

    await page.getByTestId("jobs-all").check({ force: true });
    await page.getByTestId("create-key").click();
    await expect(page.getByTestId("new-key-token")).toBeVisible();
});

test("should revoke a key", async ({ page, backend, playwright }) => {
    const name = `revoke ${randomUUID()}`;
    const created = await backend.api.post("/api/keys/", {
        form: { name, scope: "read", allJobs: "true", expiresInDays: "0" },
    });
    await expect(created).toBeOK();
    const api = await keyAPI(playwright, backend, (await created.json()).token);
    try {
        expect((await api.get("/api/jobs/")).status()).toBe(200);

        await page.goto("/keys");
        // Made while logged in with the admin password, so listed under it
        const card = page.getByTestId("key-group-admin-password").getByTestId(`key-${name}`);
        await expect(card).toContainText("Never expires");
        await card.getByTestId("key-menu").click();
        await card.getByTestId("revoke-key").click();
        await page.getByTestId("revoke-key-confirm").click();
        await expect(page.locator(".notification-content")).toContainText("revoked");
        await expect(card).toHaveCount(0);
        expect((await api.get("/api/jobs/")).status()).toBe(401);
    } finally {
        await api.dispose();
    }
});

test("should change a key's jobs and drop a scope, keeping its token", async ({ page, wake, backend, playwright }) => {
    const first = await wake.createJob(jobContent("first"), `keyfirst-${randomUUID()}`);
    const second = await wake.createJob(jobContent("second"), `keysecond-${randomUUID()}`);
    const name = `edit ${randomUUID()}`;
    const fields = [
        ["name", name],
        ["scope", "read"],
        ["scope", "run"],
        ["job", first],
        ["expiresInDays", "30"],
    ];
    const created = await backend.api.post("/api/keys/", {
        data: new URLSearchParams(fields).toString(),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    await expect(created).toBeOK();
    const api = await keyAPI(playwright, backend, (await created.json()).token);
    try {
        await page.goto("/keys");
        const card = page.getByTestId(`key-${name}`);
        await expect(card.getByTestId("key-jobs")).toHaveText(first);
        await card.getByTestId("key-menu").click();
        await card.getByTestId("edit-key").click();
        await expect(page).toHaveURL(/\/keys\/[0-9a-f]{12}\/edit$/);
        await expect(page.getByTestId("key-name")).toHaveValue(name);
        const facts = page.getByTestId("key-facts");
        await expect(facts).toHaveText(/^[0-9a-f]{12} · Created .+ with the admin password\s+· Expires in .+ · 0 requests$/);
        // Only the key's own scopes can be kept; none can be added
        await expect(page.getByTestId("scope-write")).toHaveCount(0);
        await page.getByTestId("scope-run").uncheck({ force: true });
        await page.getByTestId(`key-job-${first}`).locator("input").uncheck();
        await page.getByTestId(`key-job-${second}`).locator("input").check();
        await page.getByTestId("save-key").click();

        await expect(page.getByTestId("save-bar")).toContainText("No changes");
        await expect(facts).toContainText(/Changed .+ with the admin password/);
        await page.goto("/keys");
        await expect(card.getByTestId("key-jobs")).toHaveText(second);
        await expect(card.getByTestId("key-scope")).toHaveText(["read"]);
        // The same token, with the new grant
        expect((await api.get(`/api/job/${second}`)).status()).toBe(200);
        expect((await api.get(`/api/job/${first}`)).status()).toBe(403);
        expect((await api.post(`/api/job/${second}/run`)).status()).toBe(403);
    } finally {
        await api.dispose();
    }
});

test("should let the admin password revoke the access of a person", async ({ page }) => {
    const revoked = [];
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) => {
            if (route.request().method() === "DELETE") {
                const person = new URL(route.request().url()).searchParams.get("createdBy");
                revoked.push(person);
                return route.fulfill({ json: { keys: person === "alice@example.com" ? 2 : 0, sessions: 1 } });
            }
            return route.fulfill({
                json: {
                    admin: true,
                    // carol is signed in but has no keys
                    people: ["alice@example.com", "bob@example.com", "carol@example.com"],
                    signedIn: ["alice@example.com", "carol@example.com"],
                    keys: [
                        fakeKey("000000000001", "alice-ci", "alice@example.com"),
                        fakeKey("000000000002", "alice-bot", "alice@example.com"),
                        fakeKey("000000000003", "bob-ci", "bob@example.com"),
                        fakeKey("000000000004", "shared", ""),
                    ],
                },
            });
        },
    );
    await page.goto("/keys");

    // Keys made with the admin password come first and are revoked one by one
    const password = page.getByTestId("key-group-admin-password");
    await expect(password).toContainText("Created with the admin password");
    await expect(password.getByTestId("key-shared")).toBeVisible();
    await expect(password.getByTestId("revoke-person")).toHaveCount(0);

    const alice = page.getByTestId("key-group-alice@example.com");
    await expect(alice.getByTestId("key-alice-ci")).toBeVisible();
    await expect(alice.getByTestId("key-alice-bot")).toBeVisible();
    await expect(alice).not.toContainText("bob-ci");
    await expect(alice.getByTestId("key-group-status")).toHaveText("· signed in");
    await expect(page.getByTestId("key-group-bob@example.com").getByTestId("key-group-status")).toHaveCount(0);
    await alice.getByTestId("revoke-person").click();
    await expect(page.getByTestId("ask")).toContainText("revokes their 2 keys");
    await page.getByTestId("revoke-person-confirm").click();
    await expect(page.locator(".notification-content").filter({ hasText: "Signed out alice@example.com and revoked 2 keys" })).toBeVisible();

    // Someone signed in without keys can still be signed out
    const carol = page.getByTestId("key-group-carol@example.com");
    await expect(carol.getByTestId("key-group-status")).toHaveText("· signed in, no keys");
    await carol.getByTestId("revoke-person").click();
    await page.getByTestId("revoke-person-confirm").click();
    await expect(page.locator(".notification-content").filter({ hasText: "Signed out carol@example.com and revoked 0 keys" })).toBeVisible();
    expect(revoked).toEqual(["alice@example.com", "carol@example.com"]);
});

test("should search the keys of many people", async ({ page }) => {
    const people = ["ann@example.com", "ben@example.com", "cat@example.com", "dan@example.com", "zed@example.com"];
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) =>
            route.fulfill({
                json: {
                    admin: true,
                    people,
                    signedIn: [],
                    keys: [
                        ...people.map((person, i) => fakeKey(`00000000000${i}`, `${person.split("@")[0]}-ci`, person)),
                        fakeKey("000000000010", "zed-deploy", "zed@example.com"),
                        fakeKey("000000000011", "COBRO_TESTS", ""),
                        fakeKey("000000000012", "WAKESYNC", ""),
                    ],
                },
            }),
    );
    await page.goto("/keys");
    // A person who matches shows all their keys
    await page.getByTestId("key-search").fill("zed@");
    await expect(page.getByTestId("key-group-zed@example.com").getByTestId("key-zed-ci")).toBeVisible();
    await expect(page.getByTestId("key-group-zed@example.com").getByTestId("key-zed-deploy")).toBeVisible();
    await expect(page.getByTestId("key-group-ann@example.com")).toHaveCount(0);
    // Key names match too, and only the keys that match are shown
    await page.getByTestId("key-search").fill("ben-ci");
    await expect(page.getByTestId("key-group-ben@example.com")).toBeVisible();
    await page.getByTestId("key-search").fill("cobro");
    await expect(page.getByTestId("key-group-admin-password").getByTestId("key-COBRO_TESTS")).toBeVisible();
    await expect(page.getByTestId("key-WAKESYNC")).toHaveCount(0);
    await expect(page.getByTestId("key-group-zed@example.com")).toHaveCount(0);
    await page.getByTestId("key-search").fill("deploy");
    await expect(page.getByTestId("key-zed-deploy")).toBeVisible();
    await expect(page.getByTestId("key-zed-ci")).toHaveCount(0);
    // And key IDs, which logs name keys by; each key shows its ID
    await page.getByTestId("key-search").fill("000000000003");
    await expect(page.getByTestId("key-group-dan@example.com").getByTestId("key-id")).toHaveText("000000000003");
    await expect(page.getByTestId("key-group-ann@example.com")).toHaveCount(0);
    await page.getByTestId("key-search").fill("nobody");
    await expect(page.getByTestId("keys-list")).toContainText('Nothing matches "nobody"');
});

test("should show an SSO user only their own keys", async ({ page }) => {
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) => route.fulfill({ json: { admin: false, keys: [fakeKey("000000000001", "my-ci", "alice@example.com", ["run"])] } }),
    );
    await page.goto("/keys");
    await expect(page.getByTestId("keys-list")).toContainText("my-ci");
    // No headings, no other people, nothing to revoke but their own keys
    await expect(page.getByTestId("revoke-person")).toHaveCount(0);
    await expect(page.getByTestId("key-group-status")).toHaveCount(0);
    await expect(page.getByTestId("keys-list")).not.toContainText("alice@example.com");
});

test("should give a run-only key a working curl example", async ({ page, wake }) => {
    // Valid job names can hold characters the shell treats specially
    const job = await wake.createJob(jobContent("legacy"), `release(legacy)'s-${randomUUID()}`);
    await page.goto("/keys/new");
    await page.getByTestId("key-name").fill(`run ${randomUUID()}`);
    await page.getByTestId("scope-read").uncheck({ force: true });
    await page.getByTestId("scope-run").check({ force: true });
    await page.getByTestId("jobs-selected").check({ force: true });
    await page.getByTestId(`key-job-${job}`).locator("input").check({ force: true });
    await page.getByTestId("create-key").click();

    const example = await page.getByTestId("new-key-example").innerText();
    expect(example).toContain(`/api/job/${encodeURIComponent(job).replaceAll("'", "%27")}/run'`);
    // bash -n only parses: it throws on a syntax error and runs nothing
    execFileSync("bash", ["-n", "-c", example]);
});

test("should show how much each key is used, per day", async ({ page, backend, playwright }) => {
    const name = `stats-${randomUUID()}`;
    const created = await backend.api.post("/api/keys/", { form: { name, scope: "read", allJobs: "true", expiresInDays: "1" } });
    await expect(created).toBeOK();
    const key = await playwright.request.newContext({
        baseURL: backend.url,
        storageState: { cookies: [], origins: [] },
        extraHTTPHeaders: { Authorization: `Bearer ${(await created.json()).token}` },
    });
    await expect(await key.get("/api/whoami")).toBeOK();
    await expect(await key.get("/api/jobs/")).toBeOK();
    await key.dispose();

    await page.goto("/keys");
    const row = page.getByTestId(`key-${name}`);
    await expect(row.getByTestId("key-uses")).toHaveText("2");
    await expect(row.getByTestId("key-last-used")).toHaveText(/^Used (just now|.+ ago)$/);
    // Every key has the same 30 days, today last
    const bars = row.getByTestId("key-usage-bar");
    await expect(bars).toHaveCount(30);
    await expect(bars.last().locator("title")).toHaveText(/: 2 requests$/);
    await expect(bars.first().locator("title")).toHaveText(/: no key yet$/);
    await expect(row.getByTestId("key-usage").locator("svg")).toHaveAttribute("aria-label", /^2 requests in the last 30 days, most on .+ \(2\)$/);
});

test("should count a key's last 30 days, with all its requests in the tip", async ({ page }) => {
    const today = "2026-11-13";
    const young = {
        ...fakeKey("000000000001", "young", ""),
        createdAt: "2026-11-10T09:30:00+01:00",
        uses: 386,
        usesByDay: [
            { day: "2026-11-11", uses: 9 },
            { day: "2026-11-12", uses: 7 },
            { day: today, uses: 370 },
        ],
    };
    const old = { ...fakeKey("000000000002", "old", ""), createdAt: "2026-06-01T09:30:00+02:00", uses: 1000, usesByDay: [{ day: "2026-10-20", uses: 12 }] };
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) => route.fulfill({ json: { admin: false, today, keys: [young, old] } }),
    );
    await page.goto("/keys");

    const youngRow = page.getByTestId("key-young");
    const titles = youngRow.getByTestId("key-usage-bar").locator("title");
    await expect(titles).toHaveCount(30);
    await expect(titles.nth(25)).toHaveText(/: no key yet$/);
    await expect(titles.nth(26)).toHaveText(/: 0 requests$/);
    await expect(titles.last()).toHaveText(/: 370 requests$/);
    await expect(youngRow.getByTestId("key-uses")).toHaveText("386");

    const oldRow = page.getByTestId("key-old");
    await expect(oldRow.getByTestId("key-usage-bar").first().locator("title")).toHaveText(/: 0 requests$/);
    await expect(oldRow.getByTestId("key-uses")).toHaveText("12");
    await oldRow.getByTestId("key-uses").hover();
    await expect(page.getByTestId("tip")).toHaveText("1,000 requests since the key was created");
});

test("should line up the facts of all keys under one set of headings", async ({ page }) => {
    const keys = [
        { ...fakeKey("000000000001", "short", ""), uses: 3, usesByDay: [{ day: "2026-12-17", uses: 3 }] },
        {
            ...fakeKey("000000000002", "a key with quite a long name, for the release automation", "ann@example.com", ["read", "run"]),
            allJobs: false,
            jobs: ["build", "test", "deploy"],
            patterns: ["nightly_integration_*", "release_candidate_*", "scan_*"],
        },
    ];
    const answer = (admin) => ({ json: { admin, people: admin ? ["ann@example.com"] : [], signedIn: [], today: "2026-12-17", keys } });
    let admin = true;
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) => route.fulfill(answer(admin)),
    );
    const lefts = async (locator) => [
        ...new Set((await locator.all()).length ? await locator.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().left))) : []),
    ];
    // With the admin password, by person; anyone else sees only their own,
    // without a title
    for (admin of [true, false]) {
        await page.goto("/keys");
        await expect(page.getByTestId("key-short")).toBeVisible();
        for (const [heading, cy] of [
            ["Can do", "key-scope"],
            ["Requests, 30 days", "key-usage"],
            ["Last used", "key-last-used"],
            ["Expires", "key-expiry"],
        ]) {
            const name = page.getByText(heading, { exact: true });
            await expect(name).toHaveCount(1);
            const at = await lefts(page.getByTestId(cy));
            expect(at, `${heading}, admin: ${admin}`).toEqual(await lefts(name));
        }
    }
    // Long lists of jobs are cut, with all of them in the tip
    const jobs = page.getByTestId(`key-${keys[1].name}`).getByTestId("key-jobs");
    await expect(jobs).toHaveText("nightly_integration_*, release_candidate_* +1 and 3 jobs");
    await jobs.hover();
    await expect(page.getByTestId("tip")).toHaveText("nightly_integration_*, release_candidate_*, scan_*, build, test, deploy");
    // A phone breaks the jobs, not the scopes
    const scopes = page.getByTestId("key-scope");
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(page.getByTestId("key-short").getByTestId("key-id")).toBeHidden();
    const heights = await scopes.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height));
    expect(heights[1]).toBe(heights[0]);
});

test("should mark keys that expire soon and keys nobody uses", async ({ page }) => {
    const at = (days) => new Date(Date.now() + days * 86400e3).toISOString();
    const key = (i, name, expires, used) => ({ ...fakeKey(`00000000000${i}`, name, ""), expiresAt: expires && at(expires), lastUsedAt: used && at(used) });
    const keys = [key(1, "fine", 60, -1), key(2, "soon", 13, -1), key(3, "expired", -1, -2), key(4, "forgotten", null, -31), key(5, "never", null, null)];
    await page.route(
        (url) => url.pathname === "/api/keys/",
        (route) => route.fulfill({ json: { admin: true, people: [], signedIn: [], today: at(0).slice(0, 10), keys } }),
    );
    const marked = (name, cy) =>
        page
            .getByTestId(`key-${name}`)
            .getByTestId(cy)
            .evaluate((el) => el.classList.contains("attention"));
    await page.goto("/keys");
    await expect(page.getByTestId("key-expired").getByTestId("key-expiry")).toHaveText("Expired");
    const marks = {};
    for (const { name } of keys) {
        marks[name] = [await marked(name, "key-expiry"), await marked(name, "key-last-used")];
    }
    expect(marks).toEqual({ fine: [false, false], soon: [true, false], expired: [true, false], forgotten: [false, true], never: [false, true] });
    // A phone has room for the expiry only when it matters
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("key-soon").getByTestId("key-expiry")).toHaveText(/^Expires in/);
    await expect(page.getByTestId("key-fine").getByTestId("key-expiry")).toBeHidden();
});
