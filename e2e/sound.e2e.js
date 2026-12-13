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
