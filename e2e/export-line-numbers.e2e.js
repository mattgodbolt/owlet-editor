import {expect, test} from "@playwright/test";

const link = program => `/#${encodeURIComponent(JSON.stringify({v: 1, program}))}`;

// The sites that each export button opens the program in.
const Sites = {
    jsbeeb: "https://bbc.xania.org",
    Virtualbeeb: "https://virtual.bbcmic.ro",
    Archimedes: "https://archi.medes.live",
};

test.describe("The exports to emulators and a program with a high line number", () => {
    for (const [number, allowed] of [
        [32767, ["jsbeeb", "Virtualbeeb", "Archimedes"]],
        [32768, ["Archimedes"]],
        [65279, ["Archimedes"]],
        [65280, []],
    ]) {
        test(`open line ${number} in ${allowed.join(", ") || "none of them"}`, async ({
            page,
            baseURL,
        }) => {
            await page.route(
                url => url.origin !== new URL(baseURL).origin,
                route => route.fulfill({status: 204, body: ""}),
            );
            await page.addInitScript(() => {
                window.opened = [];
                window.open = url => window.opened.push(new URL(url).origin);
            });
            await page.goto(link(`10 PRINT\n${number} END`));
            const share = page.locator("#share");
            for (const name of Object.keys(Sites)) {
                // The buttons only work once the emulator has started, so retry until the dialog opens.
                await expect(async () => {
                    await page.getByRole("button", {name: "Share your code"}).click();
                    await expect(share).toBeVisible({timeout: 1000});
                }).toPass();
                await share.getByRole("button", {name}).click();
                await expect(share).toBeHidden();
            }
            expect(await page.evaluate(() => window.opened)).toEqual(
                allowed.map(name => Sites[name]),
            );
        });
    }
});
