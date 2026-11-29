import {expect, test} from "@playwright/test";

const link = program => `/#${encodeURIComponent(JSON.stringify({v: 1, program}))}`;

const line = (page, text) => page.locator(".monaco-editor .view-line").filter({hasText: text});

const widgetMessage = page => page.locator(".marker-widget .message");

const KeyGapMs = 40;

const prefix = message =>
    message.evaluate(el => getComputedStyle(el.firstElementChild, "::before").content);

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

    test("says so when the problem it shows no longer applies", async ({page, baseURL}) => {
        await open(page, baseURL, "10 PRINT 1\n20 GOTO", "20 GOTO");
        await line(page, "10 PRINT 1").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await page.keyboard.press("End");
        await page.keyboard.type("1", {delay: KeyGapMs});
        await page.keyboard.type("0", {delay: KeyGapMs});
        await expect(page.locator(".marker-widget > .stale")).toHaveCount(1);
        expect(await prefix(widgetMessage(page))).toBe('"(no longer applies) "');
    });

    test("does not say so about a problem that is still there", async ({page, baseURL}) => {
        await open(page, baseURL, "10 PRINT 1\n20 PRINT )", "PRINT )");
        await line(page, "PRINT )").click();
        await page.keyboard.press("F8");
        await expect(widgetMessage(page)).toBeVisible();
        await expect(page.locator(".marker-widget > .stale")).toHaveCount(0);
        expect(await prefix(widgetMessage(page))).toBe("none");
    });
});
