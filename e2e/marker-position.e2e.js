import {expect, test} from "@playwright/test";

const link = program => `/#${encodeURIComponent(JSON.stringify({v: 1, program}))}`;

const line = (page, text) => page.locator(".monaco-editor .view-line").filter({hasText: text});

// How long the editor waits after the last edit before it shows the markers of the lines the cursor has left.
const SquiggleWaitMs = 5000;

// A key at a time, as someone typing: Monaco's auto-closing and the colouring that follows an edit need the time.
const type = async (page, text) => {
    for (const key of text) {
        await page.keyboard.type(key);
        await page.waitForTimeout(40);
    }
};

test.describe("A line that ends where BASIC wants more", () => {
    test.beforeEach(async ({page, baseURL}) => {
        await page.route(
            url => url.origin !== new URL(baseURL).origin,
            route => route.fulfill({status: 204, body: ""}),
        );
        await page.goto(link("X=1"));
        await expect(line(page, "X=1")).toBeVisible();
    });

    // The warning is empty, just after the last token, so F8 puts the cursor there and what is typed carries on the
    // line, whatever spaces follow.
    for (const [typed, next, expected] of [
        ["GOTO", "10", "GOTO10"],
        ["GOTO ", "10", "GOTO10 "],
        ["XYZ=", "5", "XYZ=5"],
        ["GOTO   ", "10", "GOTO10   "],
        ["X=1:GOTO", "10", "X=1:GOTO10"],
    ]) {
        test(`${JSON.stringify(typed)} has F8 go to just after its last token`, async ({page}) => {
            await line(page, "X=1").click();
            await page.keyboard.press("End");
            await page.keyboard.press("Enter");
            await page.waitForTimeout(200);
            await type(page, typed);
            // The line is not marked while the cursor is on it.
            await page.keyboard.press("Enter");
            const squiggle = page.locator(".monaco-editor .squiggly-warning");
            await expect(squiggle.first()).toBeVisible({timeout: SquiggleWaitMs});
            expect((await squiggle.first().boundingBox()).width).toBeGreaterThan(0);

            await page.keyboard.press("F8");
            await type(page, next);
            await expect(line(page, expected)).toBeVisible();
        });
    }

    test("a word that could grow keeps a real range, over the word", async ({page}) => {
        await line(page, "X=1").click();
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        await page.waitForTimeout(200);
        await type(page, "PRI");
        await page.keyboard.press("Enter");
        const squiggle = page.locator(".monaco-editor .squiggly-warning");
        await expect(squiggle.first()).toBeVisible({timeout: SquiggleWaitMs});
        const [squiggled, word] = await Promise.all([
            squiggle.first().boundingBox(),
            line(page, "PRI").locator("span span").first().boundingBox(),
        ]);
        expect(squiggled.width).toBeGreaterThanOrEqual(word.width - 1);
    });
});
