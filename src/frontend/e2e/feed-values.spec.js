import { test, expect } from "@playwright/test";
import { allValues, dayTitle, groupByDay, ordinal, rowValues, runValues, shortValue } from "../src/feed.js";
import { searchTerm } from "../src/store/utils.js";

// What a feed row shows of a build's params (F1)
test("labels come first, then the other changed params", () => {
    const params = [{ COMMIT: "abc" }, { TARGET: "prod" }, { AUTHOR_LABEL: "alice" }, { BRANCH_LABEL: "main" }, { SUITE: "" }];
    const job = { defaults: { TARGET: "staging", BRANCH_LABEL: "unknown" }, labels: ["BRANCH_LABEL", "AUTHOR_LABEL"] };
    const values = rowValues(params, job);
    expect(values.map((v) => v.name)).toEqual(["BRANCH_LABEL", "AUTHOR_LABEL", "COMMIT", "TARGET"]);
    // A label is named as the search finds it
    expect(values.map((v) => v.title)).toEqual(["branch", "author", "COMMIT", "TARGET"]);
    expect(values.map((v) => v.label)).toEqual([true, true, false, false]);
});

test("values at the job's default are left out, except the first label's", () => {
    const params = [{ AUTHOR: "unknown" }, { BRANCH: "main" }, { TARGET: "staging" }, { NOTE: "x" }];
    const job = { defaults: { AUTHOR: "unknown", BRANCH: "main", TARGET: "staging" }, labels: ["BRANCH", "AUTHOR"] };
    expect(rowValues(params, job).map((v) => v.name)).toEqual(["BRANCH", "NOTE"]);
    // An empty one says nothing, nor does a placeholder
    expect(rowValues([{ BRANCH: "unknown" }], { defaults: { BRANCH: "unknown" }, labels: ["BRANCH"] })).toEqual([]);
    expect(rowValues([{ BRANCH: "" }], { defaults: { BRANCH: "" }, labels: ["BRANCH"] })).toEqual([]);
});

test("without the job, every value counts and *_LABEL params are the labels", () => {
    const params = [{ TARGET: "prod" }, { BRANCH_LABEL: "main" }];
    expect(rowValues(params, null).map((v) => v.name)).toEqual(["BRANCH_LABEL", "TARGET"]);
    expect(rowValues(null, null)).toEqual([]);
});

test("long values are shortened", () => {
    expect(shortValue("3f9c2a1e5d4b8a0c7f6e2d1b9a8c7f6e5d4b3a2c")).toBe("3f9c2a1");
    expect(shortValue("main")).toBe("main");
    expect(shortValue("T-4821-fix-the-login-redirect-after-an-sso-timeout")).toBe("T-4821…rect-after-an-sso-timeout");
    expect(shortValue("feature/a-branch-name-without-a-ticket-number")).toBe("feature/a-bran…t-a-ticket-number");
});

test("places in the queue read as ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
});

// The feed's days, in the browser's time zone
test("builds go under the day they were created, each day once", () => {
    const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
    const never = "0001-01-01T00:00:00Z";
    const now = new Date(2026, 11, 17, 12).getTime();
    const builds = [
        { id: 9, queuedAt: at(17, 11), startedAt: never },
        // Queued yesterday and started today: with the builds around it
        { id: 8, queuedAt: at(16, 23), startedAt: at(17, 1) },
        // From before wakeci recorded when a build was created
        { id: 7, queuedAt: never, startedAt: at(16, 9) },
        { id: 6, queuedAt: never, startedAt: never },
        { id: 5, queuedAt: never, startedAt: at(14, 9) },
        // Started late, after builds created later
        { id: 4, queuedAt: never, startedAt: at(16, 10) },
    ];
    const days = groupByDay(builds, now);
    expect(days.map((day) => day.builds.map((b) => b.id))).toEqual([[9], [8, 7, 6], [5, 4]]);
    expect(days.slice(0, 2).map((day) => dayTitle(day.day, now))).toEqual(["Today", "Yesterday"]);
    expect(dayTitle(days[2].day, now)).toContain("14");
    expect(dayTitle(days[2].day, now)).not.toContain("2026");
    expect(dayTitle(new Date(2025, 11, 14).getTime(), now)).toContain("2025");
});

// Running a build again leaves out its values at the job's defaults, so one
// who may not edit jobs isn't refused a default that holds a quote
test("running again sends only values that differ from the job's defaults", () => {
    const params = [{ MSG: "it's ok" }, { TARGET: "prod" }, { NEW: "x" }];
    expect(runValues(params, { MSG: "it's ok", TARGET: "staging" })).toEqual([
        ["TARGET", "prod"],
        ["NEW", "x"],
    ]);
    // Defaults not known yet: every value
    expect(runValues(params, null)).toHaveLength(3);
});

// A chip's search term: NAME=value, or the value alone for a name that
// NAME=value can't hold
test("a value chip searches name=value, or the value for an unusual name", () => {
    expect(searchTerm("BRANCH_LABEL", "main")).toBe("branch=main");
    expect(searchTerm("app.version", "1.2")).toBe("1.2");
    expect(searchTerm("TARGET", "a b")).toBe('"target=a b"');
});

test("a build's page has every param: the changed ones first, then the rest", () => {
    const params = [{ DEBUG: "" }, { BRANCH_LABEL: "main" }, { TARGET: "staging" }, { SHARDS: "8" }];
    const all = allValues(params, { defaults: { DEBUG: "", BRANCH_LABEL: "main", TARGET: "staging", SHARDS: "4" }, labels: [] });
    expect(all.map(({ name, title, unchanged }) => [name, title, Boolean(unchanged)])).toEqual([
        ["BRANCH_LABEL", "branch", false],
        ["SHARDS", "SHARDS", false],
        ["DEBUG", "DEBUG", true],
        ["TARGET", "TARGET", true],
    ]);
});
