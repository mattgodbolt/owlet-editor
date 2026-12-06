import {expect, test} from "@playwright/test";

const link = program => `/#${encodeURIComponent(JSON.stringify({v: 1, program}))}`;

const line = (page, text) => page.locator(".monaco-editor .view-line").filter({hasText: text});

const widgetMessage = page => page.locator(".marker-widget .message");

const KeyGapMs = 40;

const IdleMs = 2500;

const SyntaxMarkerDelayMs = 500;

// The fake clock replaces `performance` wholesale, which breaks Monaco's input latency sampling (it reads back the
// measures it just made), so the real marks and measures are put back; they take no part in any delay.
async function installFakeClock(page) {
    await page.addInitScript(() => {
        window.realPerformance = window.performance;
    });
    await page.clock.install();
    await page.addInitScript(() => {
        for (const method of ["mark", "measure", "getEntriesByName", "clearMarks", "clearMeasures"])
            window.performance[method] = window.realPerformance[method].bind(
                window.realPerformance,
            );
    });
}

const staleBox = page => page.locator(".marker-widget > .stale");

const textStyle = message =>
    message.evaluate(el => {
        const {textDecorationLine, fontStyle} = getComputedStyle(el);
        return {textDecorationLine, fontStyle};
    });

async function open(page, baseURL, program, visibleText) {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.fulfill({status: 204, body: ""}),
    );
    await page.goto(link(program));
    await expect(line(page, visibleText)).toBeVisible();
    // The markers come about half a second after the program loads.
    await page.waitForTimeout(1000);
}

test.describe("The problem widget", () => {
    test("closes when New replaces the program", async ({page, baseURL}) => {
        await open(page, baseURL, "10 PRINT 1\n20 PRINT )", "PRINT )");
        await line(page, "PRINT )").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await page.locator("[data-action=new]").click();
        await expect(widgetMessage(page)).toHaveCount(0);
    });

    test("closes once the problem is fixed and the cursor leaves its line", async ({
        page,
        baseURL,
    }) => {
        await open(page, baseURL, "10 PRINT 1\n20 PRINT )", "PRINT )");
        await line(page, "10 PRINT 1").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await page.keyboard.press("End");
        await page.keyboard.press("Backspace");
        await page.waitForTimeout(KeyGapMs);
        await page.keyboard.press("ArrowUp");
        await expect(widgetMessage(page)).toHaveCount(0);
    });

    test("stays open when the cursor leaves a problem that is still there", async ({
        page,
        baseURL,
    }) => {
        await open(page, baseURL, "10 PRINT 1\n20 PRINT )", "PRINT )");
        await line(page, "PRINT )").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await page.keyboard.press("ArrowUp");
        await page.waitForTimeout(1000);
        await expect(widgetMessage(page)).toBeVisible();
    });

    test("is not stale on a line that is still unfinished", async ({page, baseURL}) => {
        await open(page, baseURL, "10 GOSUB\n20 RETURN", "20 RETURN");
        await line(page, "20 RETURN").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await expect(widgetMessage(page)).toContainText("Expected a value after GOSUB");
        await page.waitForTimeout(1000);
        await expect(staleBox(page)).toHaveCount(0);
        expect(await textStyle(widgetMessage(page))).toEqual({
            textDecorationLine: "none",
            fontStyle: "normal",
        });
    });

    test("strikes through a problem that has gone, then closes after the idle delay", async ({
        page,
        baseURL,
    }) => {
        await open(page, baseURL, "10 PRINT 1\n20 GOTO", "20 GOTO");
        await line(page, "10 PRINT 1").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await page.keyboard.press("End");
        await page.keyboard.type("1", {delay: KeyGapMs});
        await page.keyboard.type("0", {delay: KeyGapMs});
        await expect(staleBox(page)).toHaveCount(1);
        expect(await textStyle(widgetMessage(page))).toEqual({
            textDecorationLine: "line-through",
            fontStyle: "normal",
        });
        await expect(widgetMessage(page)).toHaveCount(0, {timeout: IdleMs + 2000});
    });

    test("restarts the idle delay on each edit", async ({page, baseURL}) => {
        await installFakeClock(page);
        await open(page, baseURL, "10 PRINT 1\n20 GOSUB", "20 GOSUB");
        await line(page, "10 PRINT 1").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        // From here the page's timers run only when the test says, so no runner is too slow for the delays below.
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
        await page.keyboard.press("End");
        await page.keyboard.type("2");
        await page.clock.runFor(IdleMs - 1000);
        await page.keyboard.type("0");
        await page.clock.runFor(SyntaxMarkerDelayMs + 100);
        await expect(staleBox(page)).toHaveCount(1);
        // More than the delay since the first edit, less since the last.
        await page.clock.runFor(IdleMs - 1000);
        await expect(widgetMessage(page)).toBeVisible();
        await page.clock.runFor(1000);
        await expect(widgetMessage(page)).toHaveCount(0);
    });

    test("stays open on a problem that is still there however long since an edit", async ({
        page,
        baseURL,
    }) => {
        await open(page, baseURL, "10 PRINT 1\n20 PRINT )", "PRINT )");
        await line(page, "10 PRINT 1").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await page.keyboard.press("Home");
        await page.keyboard.type(" ", {delay: KeyGapMs});
        await page.waitForTimeout(IdleMs + 1000);
        await expect(widgetMessage(page)).toBeVisible();
        await expect(staleBox(page)).toHaveCount(0);
    });
});
