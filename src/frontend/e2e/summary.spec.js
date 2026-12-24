import { test, expect } from "./fixtures.js";

// What a job writes to $WAKE_SUMMARY, shown as Markdown on the build's page.
// It can hold text from logs or pull requests, so its HTML is cleaned

// openSummary runs a job that writes text as its summary and opens the build
async function openSummary(page, wake, text) {
    const encoded = Buffer.from(text).toString("base64");
    const id = await wake.runJob(await wake.createJob(`tasks:\n  - name: Report\n    run: echo ${encoded} | base64 -d > "$WAKE_SUMMARY"\n`));
    await wake.openBuild(id);
    return page.getByTestId("summary-text");
}

const REPORT = `### vsec diff

**A** merge base<br>
**B** detached HEAD

<details><summary>Still open: 2</summary>

| Severity | Package | Vulnerability |
|---|:---:|---|
| High | curl | [CVE-2026-82209](https://nvd.nist.gov/vuln/detail/CVE-2026-82209) |
| Low | vue | [CVE-2024-9506](https://nvd.nist.gov/vuln/detail/CVE-2024-9506) |

</details>
`;

test("should show a summary as Markdown, with its table folded", async ({ page, wake }) => {
    const summary = await openSummary(page, wake, REPORT);
    await expect(summary.getByRole("heading", { name: "vsec diff" })).toBeVisible();
    await expect(summary.locator("strong")).toHaveText(["A", "B"]);
    // Its line ends with <br> and a line break, which is one break
    expect(await summary.locator("p").first().innerText()).toBe("A merge base\nB detached HEAD");
    await expect(summary.getByRole("table")).toBeHidden();
    await summary.getByText("Still open: 2").click();
    await expect(summary.getByRole("row")).toHaveCount(3);
    await expect(summary.locator("td[align=center]")).toHaveText(["curl", "vue"]);
    const link = summary.getByRole("link", { name: "CVE-2026-82209" });
    await expect(link).toHaveAttribute("href", "https://nvd.nist.gov/vuln/detail/CVE-2026-82209");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("should show a summary's source as the job wrote it", async ({ page, wake }) => {
    const summary = await openSummary(page, wake, REPORT);
    await page.getByRole("button", { name: "Show source" }).click();
    expect(await summary.textContent()).toBe(REPORT);
    await page.getByRole("button", { name: "Show formatted" }).click();
    await expect(summary.getByRole("heading", { name: "vsec diff" })).toBeVisible();
});

test("should keep the lines of a plain summary, and show its task list", async ({ page, wake }) => {
    const summary = await openSummary(page, wake, "Tests ran\nReport sent\n\n- [x] built\n- [ ] deployed\n");
    expect(await summary.locator("p").innerText()).toBe("Tests ran\nReport sent");
    await expect(summary.getByRole("listitem")).toHaveText([/☑\s*built/, /☐\s*deployed/]);
});

test("should keep a wide table inside the page on a phone", async ({ page, wake }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const cells = Array.from({ length: 12 }, (_, n) => `column-number-${n}`);
    const row = `| ${cells.join(" | ")} |`;
    const summary = await openSummary(page, wake, `${row}\n|${"---|".repeat(12)}\n${row}\n`);
    await expect(summary.getByRole("table")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await summary.locator("table").evaluate((table) => table.scrollWidth > table.clientWidth)).toBe(true);
});

test("should take out what a hostile summary could do harm with", async ({ page, wake }) => {
    const requests = [];
    page.on("request", (request) => requests.push(request.url()));
    const summary = await openSummary(
        page,
        wake,
        `Start

<script>window.pwned = 1</script>
<img src="x-raw.png" onerror="window.pwned = 1">
<img src="https://evil.example/raw.png" alt="raw image">
<svg onload="window.pwned = 1"><a href="https://evil.example"><text>svg</text></a></svg>
<math><mtext><table><mglyph><style><img src=x-math onerror="window.pwned = 1"></style></mglyph></table></mtext></math>
<iframe src="/settings"></iframe>
<object data="/settings"></object>
<style>body { display: none }</style>
<form action="/auth/logout" method="post"><input name="password" type="password"><button>Sign in</button></form>
<details open ontoggle="window.pwned = 1"><summary>folded</summary>inside</details>
<div class="btn" id="app" data-cy="fake" aria-label="fake" style="position: fixed; inset: 0">cover</div>
<a href="javascript:window.pwned = 1" onclick="window.pwned = 1">html js</a>

![image](https://evil.example/pixel.png)
[![badge](https://evil.example/badge.png)](https://ci.example/)
![js image](javascript:window.pwned=1)
[js link](javascript:window.pwned=1) [entity](java&#115;cript:window.pwned=1) [data](data:text/html,x) [here](/settings)

End
`,
    );
    await expect(summary).toContainText("Start");
    await expect(summary).toContainText("End");
    await expect(summary).toContainText("cover");

    // Everything that is left, by name: a tag or attribute not here is a hole
    const left = await summary.evaluate((root) => {
        const all = [...root.querySelectorAll("*")];
        return {
            tags: [...new Set(all.map((el) => el.localName))].sort(),
            attributes: [...new Set(all.flatMap((el) => el.getAttributeNames()))].sort(),
            links: all.filter((el) => el.hasAttribute("href")).map((el) => [el.textContent, el.getAttribute("href")]),
        };
    });
    const tags = ["a", "br", "details", "div", "p", "summary", "table", "tbody"];
    expect(left.tags.filter((tag) => !tags.includes(tag))).toEqual([]);
    expect(left.attributes).toEqual(["href", "open", "rel", "target"]);
    expect(left.links).toEqual([
        ["raw image", "https://evil.example/raw.png"],
        ["image", "https://evil.example/pixel.png"],
        ["badge", "https://ci.example/"],
    ]);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    expect(requests.filter((url) => /evil\.example|x-raw|x-math|\/settings$/.test(url))).toEqual([]);
});

// 64 KB is the most a summary holds. Too deep for the parser, it shows as text
test("should show a summary that can't be parsed as text", async ({ page, wake }) => {
    const text = `${">".repeat(60000)} deep`;
    const id = await wake.runJob(
        await wake.createJob(`tasks:\n  - name: Report\n    run: (head -c 60000 /dev/zero | tr '\\0' '>'; printf ' deep') > "$WAKE_SUMMARY"\n`),
    );
    await wake.openBuild(id);
    await expect(page.locator("pre[data-cy=summary-text]")).toHaveText(text);
    await expect(page.getByRole("button", { name: "Show source" })).toHaveCount(0);
});
