import {expect, test} from "@playwright/test";

const Program = ["A%=GET", "REPEAT UNTIL FALSE"].join("\n");
const AsciiHash = 35;
const ResidentA = 0x0404;

test("a character typed with Alt and a number reaches the program", async ({page, baseURL}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.goto(`/#${encodeURIComponent(JSON.stringify({v: 1, program: Program}))}`);
    await page.waitForFunction(() => window.theEmulator?.beeb?.running);
    await page.locator(".screen").focus();
    const typed = () =>
        page.evaluate(async address => {
            const screen = document.querySelector(".screen");
            // As a UK Mac gives #.
            const key = {key: "#", code: "Digit3", altKey: true, bubbles: true, cancelable: true};
            screen.dispatchEvent(new KeyboardEvent("keydown", key));
            await new Promise(resolve => setTimeout(resolve, 100));
            screen.dispatchEvent(new KeyboardEvent("keyup", key));
            return window.theEmulator.beeb.memory.peek(address);
        }, ResidentA);
    // Pressed again until the program has started and is waiting for it.
    await expect.poll(typed).toBe(AsciiHash);
});
