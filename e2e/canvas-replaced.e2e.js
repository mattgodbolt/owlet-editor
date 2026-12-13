import {expect, test} from "@playwright/test";
import {litPixels} from "./lit-pixels.js";

// WebGL has claimed the page's canvas by the time a shader fails, so jsbeeb draws on a copy put in its place.
test("when WebGL starts and then fails, the picture shows in 2D and follows the panel, the mouse and a change of machine", async ({
    page,
    baseURL,
}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.addInitScript(() => {
        // jsbeeb turns down WebGL drawn in software, which is all a machine with no GPU has, and never claims the canvas.
        const {getContext} = HTMLCanvasElement.prototype;
        HTMLCanvasElement.prototype.getContext = function (type, options) {
            const context = getContext.call(this, type, {
                ...options,
                failIfMajorPerformanceCaveat: false,
            });
            if (context && type.startsWith("webgl")) window.claimed = this;
            return context;
        };
        WebGLRenderingContext.prototype.getShaderParameter = () => false;
        window.WebGL2RenderingContext.prototype.getShaderParameter = () => false;
    });
    await page.goto("/");
    const shows = async () => {
        await expect
            .poll(() => page.evaluate(() => !!window.theEmulator?.beeb?.running))
            .toBe(true);
        await expect.poll(() => page.evaluate(litPixels)).toBeGreaterThan(1000);
    };
    await shows();
    expect(await page.evaluate(() => window.claimed && !window.claimed.isConnected)).toBe(true);

    const width = async () => (await page.locator(".screen").boundingBox()).width;
    const before = await width();
    await page.setViewportSize({width: 900, height: 500});
    await expect.poll(width).not.toBe(before);

    await page.locator(".screen").hover();
    await expect(page.locator("#emu_status")).toContainText("Text: (");

    const first = await page.evaluateHandle(() => window.theEmulator.beeb);
    await page.locator("#machine").selectOption({index: 1});
    await expect
        .poll(() =>
            page.evaluate(
                beeb =>
                    window.theEmulator.beeb !== beeb &&
                    window.theEmulator.painted?.beeb === window.theEmulator.beeb,
                first,
            ),
        )
        .toBe(true);
    await shows();
});
