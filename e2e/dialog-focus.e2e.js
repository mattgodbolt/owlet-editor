import {expect, test} from "@playwright/test";
import {tabStops as findTabStops} from "../src/wrap-tab.js";

const Program = ['10 PRINT "A&B"', "20 GOTO 40", '40 PRINT "X Y"'].join("\n");
const link = program => `/#${encodeURIComponent(JSON.stringify({v: 1, program}))}`;

// Real key presses, a little apart, as a person types them.
const KeyDelay = 30;
const ExtraTabs = 6;

const Dialogs = [
    {
        name: "Share",
        opener: "Share your code",
        selector: "#share",
        title: "#share-title",
        start: "Copy as URL",
    },
    {
        name: "Save memory",
        opener: "Save memory from the emulator",
        selector: "#save",
        title: "#save-title",
        start: "saveStartAddr",
    },
];

const opener = (page, dialog) => page.getByRole("button", {name: dialog.opener});

/** Opens the dialog from its toolbar button, which does nothing until the page has set up. */
async function openDialog(page, context, baseURL, dialog, beforeOpening = async () => {}) {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.fulfill({status: 204, body: ""}),
    );
    await page.goto(link(Program));
    await beforeOpening(page);
    await expect(async () => {
        await opener(page, dialog).click();
        await expect(page.locator(dialog.selector)).toBeVisible({timeout: 1000});
    }).toPass();
}

/** Waits for the program to end, as the Debug panel shows, so that nothing is still starting up. */
async function settle(page) {
    const debug = page.getByRole("button", {name: "Debug BASIC"});
    await expect(async () => {
        await debug.click();
        await expect(debug).toHaveAttribute("aria-pressed", "true", {timeout: 1000});
    }).toPass();
    await expect(page.locator("#debugger .debug-status")).toHaveText("At BASIC's prompt", {
        timeout: 20000,
    });
}

const press = (page, key) => page.keyboard.press(key, {delay: KeyDelay});

/** The controls a person can Tab to in the dialog, in order, as the dialog itself finds them. */
const tabStops = async (page, dialog) => {
    const found = await page.locator(dialog.selector).evaluateHandle(findTabStops);
    return found.evaluate(nodes =>
        nodes.map(node => node.id || node.textContent.trim() || node.getAttribute("aria-label")),
    );
};

/** What has focus, as `tabStops` names it, and whether it is inside the dialog. */
const focused = (page, dialog) =>
    page.locator(dialog.selector).evaluate(root => {
        const node = document.activeElement;
        return {
            inside: root.contains(node),
            name: node.id || node.textContent.trim() || node.getAttribute("aria-label"),
        };
    });

for (const dialog of Dialogs) {
    test.describe(`${dialog.name} dialog keeps the keyboard (#380)`, () => {
        test.setTimeout(60000);

        test("puts focus on its starting control when it opens, with a mouse", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            expect(await focused(page, dialog)).toEqual({inside: true, name: dialog.start});
        });

        test("keeps Tab and Shift+Tab inside it, however many times they are pressed", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            const stops = await tabStops(page, dialog);
            for (const key of ["Tab", "Shift+Tab"]) {
                for (let i = 0; i < stops.length + ExtraTabs; i++) {
                    await press(page, key);
                    expect((await focused(page, dialog)).inside, `${key} press ${i + 1}`).toBe(
                        true,
                    );
                }
            }
        });

        test("wraps Shift+Tab from the first control to the last, and Tab back again", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            const stops = await tabStops(page, dialog);
            await page.locator(dialog.selector).locator("input").first().focus();
            await press(page, "Shift+Tab");
            expect(await focused(page, dialog)).toEqual({inside: true, name: stops.at(-1)});
            await press(page, "Tab");
            expect(await focused(page, dialog)).toEqual({inside: true, name: stops[0]});
        });

        test("wraps Tab and Shift+Tab after a click on the dialog's text, which focuses no control", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            const stops = await tabStops(page, dialog);
            for (const [key, name] of [
                ["Shift+Tab", stops.at(-1)],
                ["Tab", stops[0]],
            ]) {
                await page.locator(dialog.title).click();
                expect((await focused(page, dialog)).name, `after the click`).not.toBe(name);
                await press(page, key);
                expect(await focused(page, dialog), key).toEqual({inside: true, name});
            }
        });

        test("does not let the page behind take focus or typed text", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            const behind = page.locator(".monaco-editor textarea").first();
            await behind.evaluate(node => node.focus());
            await page.keyboard.type("ZQZQ", {delay: KeyDelay});
            expect((await focused(page, dialog)).inside).toBe(true);
            await expect(page.locator(".monaco-editor .view-lines")).not.toContainText("ZQ");
            await expect(page.locator(".monaco-editor .view-lines")).toContainText("PRINT");
        });

        test("closes on Escape and returns focus to the button that opened it", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            await press(page, "Escape");
            await expect(page.locator(dialog.selector)).toBeHidden();
            await expect(opener(page, dialog)).toBeFocused();
        });

        test("closes on Cancel and returns focus to the button that opened it", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            await page.locator(dialog.selector).getByRole("button", {name: "Cancel"}).click();
            await expect(page.locator(dialog.selector)).toBeHidden();
            await expect(opener(page, dialog)).toBeFocused();
        });

        test("can be opened again after it was closed with Escape", async ({
            page,
            context,
            baseURL,
        }) => {
            await openDialog(page, context, baseURL, dialog);
            await press(page, "Escape");
            await expect(page.locator(dialog.selector)).toBeHidden();
            await opener(page, dialog).click();
            await expect(page.locator(dialog.selector)).toBeVisible();
            expect(await focused(page, dialog)).toEqual({inside: true, name: dialog.start});
        });
    });
}

test.describe("Save memory dialog and the emulator (#380)", () => {
    test("runs the emulator again when it is closed with Escape", async ({
        page,
        context,
        baseURL,
    }) => {
        await openDialog(page, context, baseURL, Dialogs[1], settle);
        await press(page, "Escape");
        await expect(page.locator("#save")).toBeHidden();
        await expect.poll(() => page.evaluate(() => window.theEmulator.running)).toBe(true);
    });
});

test.describe("Save memory dialog on a touch screen (#380)", () => {
    test.use({hasTouch: true, isMobile: true});
    test.setTimeout(60000);

    test("opens and reopens with Cancel focused, so that the keyboard stays down", async ({
        page,
        context,
        baseURL,
    }) => {
        const dialog = Dialogs[1];
        await openDialog(page, context, baseURL, dialog);
        expect(await page.evaluate(() => matchMedia("(pointer: fine)").matches)).toBe(false);
        expect(await focused(page, dialog)).toEqual({inside: true, name: "Cancel"});
        await press(page, "Escape");
        await expect(page.locator(dialog.selector)).toBeHidden();
        await opener(page, dialog).tap();
        await expect(page.locator(dialog.selector)).toBeVisible();
        expect(await focused(page, dialog)).toEqual({inside: true, name: "Cancel"});
    });
});
