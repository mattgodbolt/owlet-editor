import {expect, test} from "@playwright/test";
import {openRunning} from "./open-running.js";

const Program = ["VDU2", "FOR I%=1 TO 3:PRINT ;I%:NEXT", "VDU3", "END"].join("\n");
const Printed = "1\n2\n3\n";

const paper = page => page.locator("#printer-paper");
const button = page => page.locator("#printer-button");
const running = page => page.evaluate(() => window.theEmulator.running);

for (const [name, state] of [
    ["Model B", {}],
    ["Master 128", {model: "Master"}],
])
    test(`the Printer tab shows what a ${name} has printed, and the button says when there is some`, async ({
        page,
        baseURL,
    }) => {
        await openRunning(page, baseURL, Program, state);
        await expect(button(page)).toHaveAccessibleName("Printer: new output");
        await expect(button(page)).toHaveCSS("animation-name", "buttonPrompt");

        await button(page).click();

        await expect(paper(page)).toHaveText(Printed, {useInnerText: false});
        expect(await paper(page).textContent()).toBe(Printed);
        await expect(button(page)).toHaveAccessibleName("Printer");

        await button(page).click();

        await expect(page.locator("#screen")).toBeVisible();
        await expect(paper(page)).toBeHidden();
        await expect(button(page)).toHaveAccessibleName("Printer");
    });

test("the program carries on while the Printer tab is open, and a paused one stays paused", async ({
    page,
    baseURL,
}) => {
    await openRunning(page, baseURL, "VDU2\nREPEAT:PRINT TIME:UNTIL FALSE");
    await expect(button(page)).toHaveAccessibleName("Printer: new output");
    const screen = page.locator("#screen-button");
    await expect(screen).toHaveAccessibleName("Pause the emulator");

    await button(page).click();

    expect(await running(page)).toBe(true);
    await expect(screen).toHaveAccessibleName("Show the emulator");
    const lines = async () => (await paper(page).textContent()).split("\n").length;
    const shown = await lines();
    await expect.poll(lines).toBeGreaterThan(shown);

    await screen.click();
    await expect(page.locator("#screen")).toBeVisible();
    expect(await running(page)).toBe(true);
    await expect(screen).toHaveAccessibleName("Pause the emulator");

    await screen.click();
    expect(await running(page)).toBe(false);
    await button(page).click();
    await expect(paper(page)).toBeVisible();
    expect(await running(page)).toBe(false);
    await expect(screen).toHaveAccessibleName("Resume the emulator");
});

test("Copy and Clear do so, and there is nothing to copy or clear until something is printed", async ({
    page,
    baseURL,
}) => {
    await page.addInitScript(() => {
        navigator.clipboard.writeText = async text => (window.copied = text);
    });
    await openRunning(page, baseURL, Program);
    await expect(button(page)).toHaveAccessibleName("Printer: new output");
    await button(page).click();
    const copy = page.getByRole("button", {name: "Copy", exact: true});
    const clear = page.getByRole("button", {name: "Clear", exact: true});

    await copy.click();
    await expect(page.locator("#printer-status")).toHaveText("Copied");
    expect(await page.evaluate(() => window.copied)).toBe(Printed);

    await clear.click();
    await expect(paper(page)).toBeHidden();
    await expect(page.locator("#printer-empty")).toBeVisible();
    await expect(copy).toBeDisabled();
    await expect(clear).toBeDisabled();
});

test("Run starts the output afresh, and it is followed while the tab is open", async ({
    page,
    baseURL,
}) => {
    await openRunning(page, baseURL, Program);
    await expect(button(page)).toHaveAccessibleName("Printer: new output");
    await button(page).click();
    await expect(paper(page)).toHaveText(Printed);

    // Ctrl+Enter in the editor runs the program without leaving the tab.
    await page.evaluate(() => {
        window.emptied = false;
        new MutationObserver(() => {
            if (document.getElementById("printer-paper").hidden) window.emptied = true;
        }).observe(document.getElementById("printer-paper"), {attributes: true});
    });
    await page.locator("#editor .view-lines").click();
    await page.keyboard.press("Control+Enter");

    await expect.poll(() => page.evaluate(() => window.emptied)).toBe(true);
    await expect.poll(() => paper(page).textContent()).toBe(Printed);
    await expect(button(page)).toHaveAccessibleName("Printer");
});
