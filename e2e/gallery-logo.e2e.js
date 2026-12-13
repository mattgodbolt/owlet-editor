import {expect, test} from "@playwright/test";

const logoHeight = page => page.locator("#logo").evaluate(el => getComputedStyle(el).height);

test("the gallery logo is 48px high with ?t and not otherwise", async ({page}) => {
    await page.route("https://bbcmic.ro/state/*", route => route.fulfill({status: 404}));
    await page.goto("/");
    await expect(page.locator("#logo")).toBeVisible();
    expect(await logoHeight(page)).not.toBe("48px");

    await page.goto("/?t=1");
    await expect(page.locator("#logo")).toHaveAttribute("alt", "BBC Microbot gallery");
    expect(await logoHeight(page)).toBe("48px");
});
