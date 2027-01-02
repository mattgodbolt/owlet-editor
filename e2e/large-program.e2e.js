import {expect, test} from "@playwright/test";

const link = state => `/#${encodeURIComponent(JSON.stringify({v: 1, ...state}))}`;
// 27,000 bytes of lines, which a Master has room for and a Model B does not.
const program = Array(108)
    .fill(`REM${"x".repeat(245)}`)
    .join("\n");

const screenText = page =>
    page.evaluate(() =>
        Array.from(window.theEmulator?.beeb?.memory.peekRange(0x7c00, 1000) ?? [], byte =>
            String.fromCharCode(byte & 0x7f),
        ).join(""),
    );

for (const [model, fits] of [
    ["B", false],
    ["Master", true],
])
    test(`a program of 27,000 bytes ${fits ? "runs" : "is marked as too big"} on a ${model}`, async ({
        page,
        baseURL,
    }) => {
        await page.route(
            url => url.origin !== new URL(baseURL).origin,
            route => route.fulfill({status: 204, body: ""}),
        );
        await page.goto(link({program, model}));
        const problems = page.locator("#problems");
        if (fits) {
            await expect.poll(() => screenText(page)).toContain(">RUN");
            await expect(problems).toBeHidden();
        } else {
            await expect(problems).toHaveText("1 error");
            await expect(problems).toHaveAttribute("title", /27002 bytes .* room for 24576/);
            expect(await screenText(page)).toContain("BASIC");
            expect(await screenText(page)).not.toContain("RUN");
        }
    });
