import {expect, test} from "@playwright/test";
import {openRunning} from "./open-running.js";

test.describe("the emulator button", () => {
    test("is named for whether the emulator is running, even when it stops itself", async ({
        page,
        baseURL,
    }) => {
        // Sending to beebjit pauses the emulator, and a failed request leaves it paused with the screen still shown.
        await openRunning(page, baseURL, 'PRINT "HELLO"');
        const button = running =>
            page.getByRole("button", {
                name: running ? "Pause the emulator" : "Resume the emulator",
            });
        await expect(button(true)).toBeVisible();
        const showsRunning = async running => {
            await expect(page.locator("#screen-button .play-icon")).toBeVisible({visible: running});
            await expect(page.locator("#screen-button .pause-icon")).toBeVisible({
                visible: !running,
            });
        };
        await showsRunning(true);

        await page.locator("#rocket").dispatchEvent("click");

        await expect(button(false)).toBeVisible();
        await showsRunning(false);

        await button(false).click();

        await expect(button(true)).toBeVisible();
        await showsRunning(true);
    });
});

test("the toolbar marks which of the screen, Printer, Examples, Docs or About is showing", async ({
    page,
    baseURL,
}) => {
    await openRunning(page, baseURL, 'PRINT "HELLO"');
    const current = page.locator("#emu_toolbar [aria-current]");
    await expect(current).toHaveId("screen-button");
    for (const name of ["Printer", "Examples", "Docs", "About"]) {
        const button = page.locator("#emu_toolbar").getByRole("button", {name, exact: true});
        await button.click();
        await expect(current).toHaveText(name);
        await expect(button).toHaveClass(/selected/);
    }
});

const Viewports = {desktop: {width: 1400, height: 900}, phone: {width: 390, height: 844}};
const SoundStates = ["off", "armed", "on", "unavailable"];

for (const [name, viewport] of Object.entries(Viewports)) {
    test.describe(`on a ${name}`, () => {
        test.use({viewport});

        test("the buttons that change with their state keep their width, so their neighbours stay put", async ({
            page,
            baseURL,
        }) => {
            await openRunning(page, baseURL, 'PRINT "HELLO"');
            const place = async (button, neighbour) => ({
                width: (await page.locator(button).boundingBox()).width,
                neighbourX: (await page.locator(neighbour).boundingBox()).x,
            });
            const emulator = () => place("#screen-button", "#examples-button");
            const sound = () => place("#sound", "#debug");

            const running = await emulator();
            await page.locator("#rocket").dispatchEvent("click");
            await expect(page.locator("#screen-button")).toHaveAttribute("data-state", "paused");
            expect(await emulator()).toEqual(running);

            // "Click for sound" only comes from a link that asked for sound, so it is not allowed for: the button is
            // the width of "Sound on" and "Sound off", and may widen once while it says the longer words.
            const states = {};
            for (const state of SoundStates) {
                await page.evaluate(state => window.theEmulator.sound.setState(state), state);
                await expect(page.locator("#sound")).toHaveAttribute("data-state", state);
                states[state] = await sound();
            }
            const {armed, ...usual} = states;
            expect(usual).toEqual({off: usual.off, on: usual.off, unavailable: usual.off});
            if (await page.locator("#sound-label").isVisible()) {
                expect(armed.width).toBeGreaterThan(usual.off.width);
            } else {
                expect(armed).toEqual(usual.off);
            }
        });
    });
}
