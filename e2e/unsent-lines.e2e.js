import {expect, test} from "@playwright/test";

const link = program => `/#${encodeURIComponent(JSON.stringify({v: 1, program}))}`;

const greyed = page =>
    page
        .locator(".monaco-editor .line-numbers.dimmed-line-number")
        .allTextContents()
        .then(numbers => numbers.map(Number).sort((a, b) => a - b));

test("the numbers of the blank lines at the end are grey, and no others", async ({
    page,
    baseURL,
}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.fulfill({status: 204, body: ""}),
    );
    await page.goto(link('P."HELLO"\n\nP."WORLD"\n \n\n'));
    await expect.poll(() => greyed(page)).toEqual([40, 50, 60]);

    await page.locator(".monaco-editor .view-line").last().click();
    await page.keyboard.type("END");
    await expect.poll(() => greyed(page)).toEqual([]);
});
