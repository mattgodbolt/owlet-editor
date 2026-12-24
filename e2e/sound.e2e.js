import {expect, test} from "@playwright/test";

test("the sound button says so when the sound could not be set up", async ({page, baseURL}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    // Playwright does not see a worklet's own request, to fail that.
    await page.addInitScript(() => {
        AudioWorklet.prototype.addModule = () => Promise.reject(new Error("Blocked"));
    });
    await page.goto("/");
    const button = page.locator("#sound");
    await expect(button).toHaveAccessibleName("Sound off");
    await page.waitForFunction(() => window.theEmulator?.ready);

    await button.click();

    await expect(button).toHaveAccessibleName("No sound");
    await expect(button).toHaveAttribute(
        "title",
        /the audio system could not be started \(Blocked\)/,
    );
});

test("the sound turns on, and fetches nothing that the build leaves out", async ({
    page,
    baseURL,
}) => {
    const missing = [];
    page.on("response", response => {
        const {pathname} = new URL(response.url());
        // The preview server answers a path it does not have with the page itself.
        if (/\.(mp3|rom)$/.test(pathname) && /html/.test(response.headers()["content-type"] ?? ""))
            missing.push(pathname);
    });
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.goto("/");
    await page.waitForFunction(() => window.theEmulator?.ready);

    await page.locator("#sound").click();

    await expect(page.locator("#sound")).toHaveAccessibleName("Sound on");
    expect(missing).toEqual([]);
});

test("the sound button is coloured by its state", async ({page, baseURL}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.goto("/");
    await page.waitForFunction(() => window.theEmulator?.ready);
    const colours = locator =>
        locator.evaluate(element => {
            const {backgroundColor, color} = getComputedStyle(element);
            return {backgroundColor, color};
        });
    const sound = page.locator("#sound");
    const setState = async state => {
        await page.evaluate(state => window.theEmulator.sound.setState(state), state);
        await expect(sound).toHaveAttribute("data-state", state);
        // The mouse over a button must not be what is being measured.
        await page.mouse.move(0, 0);
        return colours(sound);
    };

    const ordinary = await colours(page.locator("#debug"));
    await page.locator("#debug").click();
    await expect(page.locator("#debug")).toHaveAttribute("aria-pressed", "true");
    const debugOn = await colours(page.locator("#debug"));
    expect(debugOn.backgroundColor).not.toBe(ordinary.backgroundColor);

    expect(await setState("off")).toEqual(ordinary);
    expect(await setState("on")).toEqual(debugOn);
    const unavailable = await setState("unavailable");
    expect(unavailable.backgroundColor).not.toBe(ordinary.backgroundColor);
    expect(unavailable.backgroundColor).not.toBe(debugOn.backgroundColor);
    expect(unavailable.color).toBe(ordinary.color);
    await setState("armed");
    await expect(sound).toHaveCSS("animation-name", "buttonPrompt");
});
