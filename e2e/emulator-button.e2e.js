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
        await expect(page.locator("#play-pause")).not.toHaveClass(/play/);

        await page.locator("#rocket").dispatchEvent("click");

        await expect(button(false)).toBeVisible();
        await expect(page.locator("#play-pause")).toHaveClass(/play/);

        await button(false).click();

        await expect(button(true)).toBeVisible();
        await expect(page.locator("#play-pause")).not.toHaveClass(/play/);
    });
});
