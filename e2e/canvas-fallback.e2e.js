import {expect, test} from "@playwright/test";

// With no WebGL, jsbeeb's 2D canvas draws on a copy of the element that it puts in the page.
test.use({launchOptions: {args: ["--disable-gpu", "--disable-webgl", "--disable-3d-apis"]}});

const litPixels = () => {
    const canvas = document.querySelector(".screen");
    const {data} = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) lit++;
    return lit;
};

test("the picture shows on the page's own canvas when WebGL is not available", async ({
    page,
    baseURL,
}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.goto("/");

    await expect
        .poll(() =>
            page.evaluate(
                () => !!window.theEmulator?.beeb && !!window.theEmulator.screen.getContext("2d"),
            ),
        )
        .toBe(true);
    expect(
        await page.evaluate(() => window.theEmulator.screen === document.querySelector(".screen")),
    ).toBe(true);
    await expect.poll(() => page.evaluate(litPixels)).toBeGreaterThan(1000);
    // The resizer sizes the element the page now holds, not the one that was replaced.
    expect(await page.evaluate(() => document.querySelector(".screen").style.width)).not.toBe("");
});
