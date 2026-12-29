import {expect, test} from "@playwright/test";
import {Markers} from "../src/vdu-overlay.js";

const NoCursor = "VDU 23,1,0;0;0;0;";
// A red graphics window, with a white line across it from the previous point to the cursor.
const GraphicsProgram = (mode = 1) =>
    [
        `MODE ${mode}`,
        NoCursor,
        "VDU 29,640;512;",
        "VDU 24,-400;-300;400;300;",
        "GCOL 0,129",
        "CLG",
        "GCOL 0,3",
        "MOVE -300,-200",
        "DRAW 200,150",
        "REPEAT UNTIL FALSE",
    ].join("\n");
// White rows from the text window's second column to its last, which is where the window is.
const TeletextProgram = [
    "MODE 7",
    NoCursor,
    "VDU 28,3,20,30,10",
    "FOR R%=10 TO 20:A%=&7C00+R%*40:?(A%+2)=135:?(A%+3)=157",
    "FOR C%=4 TO 30:?(A%+C%)=32:NEXT:?(A%+31)=156:NEXT",
    "PRINT TAB(5,4);",
    "REPEAT UNTIL FALSE",
].join("\n");
// Moves the graphics cursor along a line, a step every few hundredths of a second.
const MovingProgram = [
    "MODE 1",
    "REPEAT",
    "X%=(X%+40) MOD 1200",
    "MOVE X%,100",
    "T%=TIME:REPEAT UNTIL TIME>T%+3",
    "UNTIL FALSE",
].join("\n");
// Draws at a random place, so that the graphics cursor and the previous point change at every frame.
const RandomProgram = [
    "MODE 2",
    NoCursor,
    "REPEAT",
    "GCOL 0,RND(7)",
    "PLOT 85,RND(1280),RND(1024)",
    "UNTIL FALSE",
].join("\n");
// Windows and an origin that set every field of the legend to a long value.
const WindowsProgram = [
    "MODE 2",
    NoCursor,
    "VDU 29,1272;1016;",
    "VDU 24,-1272;-1016;-8;-8;",
    "VDU 28,1,30,18,2",
    "REPEAT",
    "MOVE -RND(1200),-RND(1000)",
    "UNTIL FALSE",
].join("\n");
// Puts the origin on the screen and off it, a few frames each.
const OriginProgram = [
    "MODE 2",
    NoCursor,
    "REPEAT",
    "N%=N%+1",
    "IF N% AND 1 THEN VDU 29,-28283;-26251; ELSE VDU 29,0;0;",
    "T%=TIME:REPEAT UNTIL TIME>T%+3",
    "UNTIL FALSE",
].join("\n");
// Puts the graphics cursor, the previous point and the text cursor (after VDU 5) on the screen and, with the origin
// at the far end of its range, off it by as much as they can be.
const OffScreenProgram = [
    "MODE 2",
    NoCursor,
    "REPEAT",
    "N%=N%+1",
    "IF N% AND 1 THEN VDU 4,29,0;0;:MOVE 100,100:MOVE 200,200 ELSE VDU 5,29,32767;32767;:MOVE -32768,-32768:MOVE -32768,-32768",
    "T%=TIME:REPEAT UNTIL TIME>T%+3",
    "UNTIL FALSE",
].join("\n");
const ReprogrammedProgram = ["MODE 1", "VDU 23,0,1,20;0;0;0;", "REPEAT UNTIL FALSE"].join("\n");

const Machines = [
    {name: "Model B", state: {}, mode: 1},
    {name: "Master 128 in shadow MODE 129", state: {model: "Master"}, mode: 129},
];
const Colours = Object.fromEntries(Markers.map(({key, colour}) => [key, colour]));
// How far a mark may be from where the picture has the thing, in CSS pixels: the width of its stroke.
const Tolerance = 2.5;

const link = (program, state) =>
    `/#${encodeURIComponent(JSON.stringify({v: 1, program, ...state}))}`;

/** Opens the built page on a program, and fails the test on any page error or console error. */
async function open(page, baseURL, program, state) {
    const problems = [];
    page.on("pageerror", error => problems.push(`page error: ${error.message}`));
    page.on("console", message => {
        if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    // Nothing outside the page's own origin (analytics, example thumbnails) is needed, or wanted.
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.fulfill({status: 204, body: ""}),
    );
    await page.goto(link(program, state));
    await expect(page.locator("#machine option")).not.toHaveCount(0);
    return problems;
}

const debugButton = page => page.getByRole("button", {name: "Debug BASIC"});
const vduToggle = page => page.getByLabel("Show VDU positions");
const overlay = page => page.locator("#vdu-overlay");
const legend = page => page.locator("#debugger .debug-vdu");
const legendItems = page => legend(page).locator(".debug-vdu-item").allTextContents();

async function showOverlay(page) {
    await debugButton(page).click();
    await vduToggle(page).check();
    await expect(overlay(page)).toBeVisible();
}

/** Lets the emulator get through a good number of animation frames. */
const settle = page =>
    page.evaluate(
        () =>
            new Promise(resolve => {
                let frames = 0;
                const tick = () => (++frames < 40 ? requestAnimationFrame(tick) : resolve());
                requestAnimationFrame(tick);
            }),
    );

/**
 * The overlay's pixels that are `colour`, as the box round them in CSS pixels from the screen's top left and their
 * number; null if there are none, or the overlay is not drawn.
 */
const marksOf = (page, colour) =>
    page.evaluate(colour => {
        const canvas = document.getElementById("vdu-overlay");
        if (canvas.hidden || !canvas.width) return null;
        const wanted = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16));
        const {data, width, height} = canvas
            .getContext("2d")
            .getImageData(0, 0, canvas.width, canvas.height);
        const ratio = canvas.width / canvas.getBoundingClientRect().width;
        const box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, count: 0};
        for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
                const at = 4 * (y * width + x);
                const distance = Math.hypot(...wanted.map((c, i) => data[at + i] - c));
                if (data[at + 3] < 128 || distance > 40) continue;
                box.left = Math.min(box.left, x / ratio);
                box.top = Math.min(box.top, y / ratio);
                box.right = Math.max(box.right, (x + 1) / ratio);
                box.bottom = Math.max(box.bottom, (y + 1) / ratio);
                box.count++;
            }
        return box.count ? box : null;
    }, colour);

/** How many of the overlay's pixels are drawn at all. */
const drawnPixels = page =>
    page.evaluate(() => {
        const canvas = document.getElementById("vdu-overlay");
        if (!canvas.width) return 0;
        const {data} = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
        return data.filter((value, i) => i % 4 === 3 && value).length;
    });

/**
 * The box round the picture's pixels of `colour` (an ABGR word, as in the emulator's framebuffer), in CSS pixels from
 * the top left of the screen as the overlay is laid over it; null if there are none.
 */
const pictureBox = (page, colour) =>
    page.evaluate(async colour => {
        const emulator = window.theEmulator;
        const {left, top, right, bottom} = emulator.shownArea;
        const rect = document.getElementById("vdu-overlay").getBoundingClientRect();
        const toX = x => ((x - left) * rect.width) / (right - left);
        const toY = y => ((y - top) * rect.height) / (bottom - top);
        const bitmap = await createImageBitmap(await emulator.beeb.screenshot());
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
        context.drawImage(bitmap, 0, 0);
        const fb32 = new Uint32Array(
            context.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer,
        );
        const box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, count: 0};
        for (let i = 0; i < fb32.length; i++) {
            if (fb32[i] >>> 0 !== colour) continue;
            const [x, y] = [i % 1024, Math.floor(i / 1024)];
            box.left = Math.min(box.left, x);
            box.top = Math.min(box.top, y);
            box.right = Math.max(box.right, x + 1);
            box.bottom = Math.max(box.bottom, y + 1);
            box.count++;
        }
        if (!box.count) return null;
        return {
            left: toX(box.left),
            top: toY(box.top),
            right: toX(box.right),
            bottom: toY(box.bottom),
            // The picture's pixel at each of the line's two ends, from its corners, which are two framebuffer pixels
            // across in MODE 1.
            lowerLeft: {x: toX(box.left + 1), y: toY(box.bottom - 1)},
            upperRight: {x: toX(box.right - 1), y: toY(box.top + 1)},
        };
    }, colour);

const Red = 0xff0000ff;
const White = 0xffffffff;
// Teletext's white is not quite the palette's.
const TeletextWhite = 0xfff0f0f0;
const centre = ({left, top, right, bottom}) => ({x: (left + right) / 2, y: (top + bottom) / 2});

function expectNear(actual, expected, tolerance = Tolerance) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function expectBoxNear(actual, expected) {
    for (const edge of ["left", "top", "right", "bottom"]) expectNear(actual[edge], expected[edge]);
}

/** The overlay as laid over the screen's canvas, to within a pixel. */
const expectOverScreen = page =>
    page.evaluate(() => {
        const screen = window.theEmulator.screen.getBoundingClientRect();
        const overlay = document.getElementById("vdu-overlay").getBoundingClientRect();
        return ["left", "top", "width", "height"].map(edge =>
            Math.abs(screen[edge] - overlay[edge]),
        );
    });

async function expectGraphicsMarksOnPicture(page) {
    const [graphicsWindow, line] = [await pictureBox(page, Red), await pictureBox(page, White)];
    expect(graphicsWindow).not.toBeNull();
    expect(line).not.toBeNull();
    expectBoxNear(await marksOf(page, Colours.graphicsWindow), graphicsWindow);
    const cursor = centre(await marksOf(page, Colours.graphicsCursor));
    expectNear(cursor.x, line.upperRight.x, 1);
    expectNear(cursor.y, line.upperRight.y, 1);
    const previous = centre(await marksOf(page, Colours.previous));
    expectNear(previous.x, line.lowerLeft.x, 1);
    expectNear(previous.y, line.lowerLeft.y, 1);
    // The origin's mark is an L from its corner, over a ring: its corner is the origin, in the middle of the window.
    const origin = await marksOf(page, Colours.origin);
    expectNear(origin.left, centre(graphicsWindow).x, 8);
    expectNear(origin.bottom, centre(graphicsWindow).y, 8);
}

for (const {name, state, mode} of Machines) {
    test.describe(name, () => {
        test("Show VDU positions is off at first, and then nothing is drawn or read", async ({
            page,
            baseURL,
        }) => {
            const problems = await open(page, baseURL, GraphicsProgram(mode), state);
            await debugButton(page).click();
            await expect(vduToggle(page)).not.toBeChecked();
            await expect(legend(page)).toBeHidden();
            await expect(overlay(page)).toBeHidden();
            await settle(page);
            expect(await drawnPixels(page)).toBe(0);
            expect(await page.evaluate(() => window.theEmulator.onPaint)).toBeNull();
            expect(problems).toEqual([]);
        });

        test("marks the graphics positions and windows where the picture has them, and lists their values", async ({
            page,
            baseURL,
        }) => {
            const problems = await open(page, baseURL, GraphicsProgram(mode), state);
            await showOverlay(page);
            await expect.poll(() => marksOf(page, Colours.graphicsCursor)).not.toBeNull();
            await settle(page);

            await expectGraphicsMarksOnPicture(page);
            // Nothing is drawn again while nothing changes.
            await page.evaluate(() => {
                const proto = CanvasRenderingContext2D.prototype;
                const clearRect = proto.clearRect;
                window.overlayClears = 0;
                proto.clearRect = function (...args) {
                    if (this.canvas.id === "vdu-overlay") window.overlayClears++;
                    return clearRect.apply(this, args);
                };
            });
            await settle(page);
            expect(await page.evaluate(() => window.overlayClears)).toBe(0);
            expect(await legendItems(page)).toEqual([
                "Graphics cursor 200,150",
                "Previous point -300,-200",
                "Graphics origin 640,512",
                "Graphics window -400,-300,400,300",
                "Text cursor 0,0",
                "Text window whole screen",
            ]);
            await expect(legend(page).locator(".debug-vdu-note")).toBeEmpty();
            // No mark is of a colour the BBC Micro has.
            expect(await marksOf(page, "#ff0000")).toBeNull();
            expect(problems).toEqual([]);
        });

        test("stays over the screen when it is resized and the panel opens, and when the machine is paused", async ({
            page,
            baseURL,
        }) => {
            const problems = await open(page, baseURL, GraphicsProgram(mode), state);
            await showOverlay(page);
            await expect.poll(() => marksOf(page, Colours.graphicsCursor)).not.toBeNull();

            for (const size of [
                {width: 900, height: 700},
                {width: 1400, height: 900},
            ]) {
                await page.setViewportSize(size);
                await settle(page);
                for (const difference of await expectOverScreen(page))
                    expect(difference).toBeLessThanOrEqual(1);
                await expectGraphicsMarksOnPicture(page);
            }

            await page.locator("#play-pause").click();
            await settle(page);
            await expectGraphicsMarksOnPicture(page);
            expect(problems).toEqual([]);
        });

        test("follows a paused machine whose picture is shown down to the beam", async ({
            page,
            baseURL,
        }) => {
            const program = [`MODE ${mode}`, "REPEAT MOVE RND(1279),RND(1023):UNTIL FALSE"];
            await open(page, baseURL, program.join("\n"), state);
            await showOverlay(page);
            await page.getByRole("button", {name: "Show beam"}).click();
            await expect
                .poll(async () => (await legendItems(page)).join())
                .toMatch(/Graphics cursor \d/);
            await page.locator("#play-pause").click();
            await settle(page);
            const shown = await legendItems(page);
            // Ticking the box again reads the machine afresh.
            await vduToggle(page).uncheck();
            await vduToggle(page).check();
            await settle(page);
            expect(await legendItems(page)).toEqual(shown);
        });

        test("is remembered, and goes when it or Debug is switched off", async ({
            page,
            baseURL,
        }) => {
            const problems = await open(page, baseURL, GraphicsProgram(mode), state);
            await showOverlay(page);
            await expect(legend(page)).toBeVisible();
            await page.reload();
            await expect(page.locator("#machine option")).not.toHaveCount(0);
            await debugButton(page).click();
            await expect(vduToggle(page)).toBeChecked();
            await expect(overlay(page)).toBeVisible();

            await vduToggle(page).uncheck();
            await expect(overlay(page)).toBeHidden();
            await expect(legend(page)).toBeHidden();
            expect(await drawnPixels(page)).toBe(0);
            expect(await page.evaluate(() => window.theEmulator.onPaint)).toBeNull();
            // Its pixels are freed, not just hidden.
            expect(await overlay(page).evaluate(canvas => [canvas.width, canvas.height])).toEqual([
                0, 0,
            ]);

            await vduToggle(page).check();
            await expect(overlay(page)).toBeVisible();
            await expect(legend(page)).toBeVisible();
            expect(await page.evaluate(() => typeof window.theEmulator.onPaint)).toBe("function");
            await debugButton(page).click();
            await expect(overlay(page)).toBeHidden();
            await expect(legend(page)).toBeHidden();
            expect(await page.evaluate(() => window.theEmulator.onPaint)).toBeNull();
            expect(await overlay(page).evaluate(canvas => [canvas.width, canvas.height])).toEqual([
                0, 0,
            ]);
            expect(problems).toEqual([]);
        });
    });
}

test.describe("on a phone", () => {
    test.use({viewport: {width: 390, height: 844}});

    test("the whole legend shows, and the overlay stays over the screen", async ({
        page,
        baseURL,
    }) => {
        const problems = await open(page, baseURL, GraphicsProgram(1), {});
        await showOverlay(page);
        await expect.poll(() => marksOf(page, Colours.graphicsCursor)).not.toBeNull();
        await settle(page);

        const fit = await page.evaluate(() => {
            const panel = document.getElementById("debugger");
            const items = [...panel.querySelectorAll(".debug-vdu-item")];
            const last = items[items.length - 1].getBoundingClientRect();
            return {
                items: items.length,
                scrollable: panel.scrollHeight - panel.clientHeight,
                lastBelowPanel: last.bottom - panel.getBoundingClientRect().bottom,
            };
        });
        expect(fit.items).toBe(Markers.length);
        expect(fit.scrollable).toBeLessThanOrEqual(0);
        expect(fit.lastBelowPanel).toBeLessThanOrEqual(0);
        for (const difference of await expectOverScreen(page))
            expect(difference).toBeLessThanOrEqual(1);
        await expectGraphicsMarksOnPicture(page);
        expect(problems).toEqual([]);
    });
});

test.describe("a program that moves the cursor", () => {
    test("is followed while it runs, and stops being while paused", async ({page, baseURL}) => {
        const problems = await open(page, baseURL, MovingProgram, {});
        await showOverlay(page);
        const cursorText = async () => (await legendItems(page))[0];
        await expect.poll(cursorText).toMatch(/^Graphics cursor \d+,100$/);
        const first = await cursorText();
        await expect.poll(cursorText).not.toBe(first);
        const firstX = (await marksOf(page, Colours.graphicsCursor)).left;
        await expect
            .poll(async () => (await marksOf(page, Colours.graphicsCursor)).left)
            .not.toBe(firstX);

        await page.locator("#play-pause").click();
        await settle(page);
        const paused = [await cursorText(), await marksOf(page, Colours.graphicsCursor)];
        await settle(page);
        expect([await cursorText(), await marksOf(page, Colours.graphicsCursor)]).toEqual(paused);
        expect(problems).toEqual([]);
    });
});

test.describe("changing the machine", () => {
    test("marks the new machine's screen once it has painted", async ({page, baseURL}) => {
        const problems = await open(page, baseURL, GraphicsProgram(1), {});
        await showOverlay(page);
        await expect.poll(() => marksOf(page, Colours.graphicsCursor)).not.toBeNull();

        await page.locator("#machine").selectOption("Master");
        await expect(page.locator("#machine")).toHaveValue("Master");
        await expect(overlay(page)).toBeVisible();
        await expect.poll(() => marksOf(page, Colours.graphicsCursor)).not.toBeNull();
        await settle(page);
        await expectGraphicsMarksOnPicture(page);
        expect(problems).toEqual([]);
    });
});

test.describe("MODE 7", () => {
    test("is shown as far across the screen as the other modes", async ({page, baseURL}) => {
        const leftMargin = () =>
            page.evaluate(() => {
                const {shown, area} = window.theEmulator?.painted ?? {};
                return area && [area.teletext, area.x - shown.left];
            });
        await open(page, baseURL, "MODE 1\nREPEAT UNTIL FALSE", {});
        await expect.poll(async () => (await leftMargin())?.[0]).toBe(false);
        const [, margin] = await leftMargin();
        await page.goto("about:blank");
        await page.goto(link("MODE 7\nREPEAT UNTIL FALSE", {}));
        await expect.poll(leftMargin).toEqual([true, margin]);
    });

    test("marks only the text window and cursor, in character cells", async ({page, baseURL}) => {
        const problems = await open(page, baseURL, TeletextProgram, {});
        await showOverlay(page);
        await expect.poll(() => marksOf(page, Colours.textWindow)).not.toBeNull();
        await settle(page);

        // The window's white rows are lit from its first column.
        const lit = await pictureBox(page, TeletextWhite);
        expectBoxNear(await marksOf(page, Colours.textWindow), lit);
        const cursor = await marksOf(page, Colours.textCursor);
        const cell = {width: lit.right - lit.left, height: lit.bottom - lit.top};
        expectNear(cursor.left, lit.left + ((8 - 3) * cell.width) / 28, Tolerance);
        expectNear(cursor.top, lit.top + ((14 - 10) * cell.height) / 11, Tolerance);
        for (const key of ["graphicsCursor", "previous", "origin", "graphicsWindow"])
            expect(await marksOf(page, Colours[key])).toBeNull();
        expect(await legendItems(page)).toEqual([
            "Graphics cursor none in MODE 7",
            "Previous point none in MODE 7",
            "Graphics origin none in MODE 7",
            "Graphics window none in MODE 7",
            // After PRINT TAB(5,4), which is from the window's corner; the window is at 3,10 on the screen.
            "Text cursor 5,4",
            "Text window 3,20,30,10",
        ]);
        expect(problems).toEqual([]);
    });
});

test.describe("a program that reprograms the video chip", () => {
    test("is warned that the marks may not line up", async ({page, baseURL}) => {
        const problems = await open(page, baseURL, ReprogrammedProgram, {});
        await showOverlay(page);
        await expect(legend(page).locator(".debug-vdu-note")).toContainText(
            "not set up for MODE 1",
        );
        expect(problems).toEqual([]);
    });
});

test.describe("the legend's entries", () => {
    // The widths a phone, a tablet and a laptop have, and a sweep between them, since an entry that is only just wide
    // enough for its value wraps only at the windows where a column is at its narrowest.
    const Frames = 10;
    const Values = 4;
    const Widths = [
        1400,
        1100,
        900,
        700,
        390,
        ...Array.from({length: 16}, (_, i) => 1360 - 60 * i),
        320,
    ];
    const Programs = [
        {name: "a random graphics cursor", program: RandomProgram},
        {name: "explicit windows", program: WindowsProgram},
    ];

    /**
     * Each entry's text, width and the number of lines its text takes, at each animation frame until the cursor has
     * been seen at `values` places and there have been `frames` frames.
     */
    const sampleEntries = (page, frames, values, toggling = null) =>
        page.evaluate(
            ({frames, values, toggling}) =>
                new Promise(resolve => {
                    const limit = 600;
                    const samples = [];
                    const panel = document.getElementById("debugger");
                    const offScreen = toggling && new RegExp(toggling.pattern);
                    const sample = () => {
                        const panelBox = panel.getBoundingClientRect();
                        samples.push(
                            [...document.querySelectorAll("#debugger .debug-vdu-item")].map(
                                item => {
                                    const range = document.createRange();
                                    range.selectNodeContents(item);
                                    const tops = new Set(
                                        [...range.getClientRects()].map(rect =>
                                            Math.round(rect.top),
                                        ),
                                    );
                                    const box = item.getBoundingClientRect();
                                    return {
                                        text: item.textContent,
                                        width: box.width,
                                        box: [
                                            box.left - panelBox.left,
                                            box.top - panelBox.top,
                                            box.width,
                                            box.height,
                                        ],
                                        lines: tops.size,
                                        overflow: item.scrollWidth - item.clientWidth,
                                        panelOverflow: panel.scrollWidth - panel.clientWidth,
                                    };
                                },
                            ),
                        );
                        const seen = new Set(samples.map(entries => entries[0].text));
                        const texts = samples.map(entries => entries[toggling?.index ?? 0].text);
                        const toggled =
                            !toggling ||
                            (texts.some(text => offScreen.test(text)) &&
                                texts.some(text => !offScreen.test(text)));
                        if (
                            samples.length < frames ||
                            ((seen.size < values || !toggled) && samples.length < limit)
                        )
                            requestAnimationFrame(sample);
                        else resolve(samples);
                    };
                    requestAnimationFrame(sample);
                }),
            {frames, values, toggling},
        );

    for (const {name, program} of Programs)
        test(`never wrap or change width at any window width with ${name}`, async ({
            page,
            baseURL,
        }) => {
            test.setTimeout(180000);
            await page.setViewportSize({width: Widths[0], height: 900});
            const problems = await open(page, baseURL, program, {});
            await showOverlay(page);
            await expect.poll(() => marksOf(page, Colours.graphicsCursor)).not.toBeNull();

            for (const width of Widths) {
                await page.setViewportSize({width, height: width < 600 ? 844 : 900});
                await settle(page);
                const samples = await sampleEntries(page, Frames, Values);
                // The values do change while the widths are sampled, or the test shows nothing.
                const cursors = new Set(samples.map(entries => entries[0].text));
                expect(cursors.size, `${width} wide`).toBeGreaterThanOrEqual(Values);
                for (const entries of samples) {
                    expect(entries).toHaveLength(Markers.length);
                    entries.forEach((entry, i) => {
                        const where = `${width} wide: ${entry.text}`;
                        expect(entry.lines, where).toBe(1);
                        expect(entry.overflow, where).toBeLessThanOrEqual(0);
                        expect(entry.panelOverflow, where).toBeLessThanOrEqual(0);
                        expect(entry.width, where).toBe(samples[0][i].width);
                    });
                }
            }
            expect(problems).toEqual([]);
        });

    // Each of these puts what the entry shows on the screen and off it, which adds and removes a suffix, a few frames
    // apart; no entry may move or change size when it does.
    const TogglingPrograms = [
        {name: "an origin on and off the screen", program: OriginProgram, index: 2},
        {name: "a graphics cursor off the screen", program: OffScreenProgram, index: 0},
        {name: "a previous point off the screen", program: OffScreenProgram, index: 1},
        {name: "the text cursor after VDU 5", program: OffScreenProgram, index: 4},
    ];

    for (const {name, program, index} of TogglingPrograms)
        test(`keep every entry in place at any window width with ${name}`, async ({
            page,
            baseURL,
        }) => {
            test.setTimeout(180000);
            await page.setViewportSize({width: Widths[0], height: 900});
            const problems = await open(page, baseURL, program, {});
            await showOverlay(page);
            await expect
                .poll(async () => (await legendItems(page))[index], {timeout: 15000})
                .toMatch(/\(/);

            // "(off)" or "(VDU 5)" is what is added and taken away.
            const toggling = {index, pattern: "\\(\\S"};
            for (const width of Widths) {
                await page.setViewportSize({width, height: width < 600 ? 844 : 900});
                await settle(page);
                const samples = await sampleEntries(page, Frames, 1, toggling);
                const suffixes = new Set(samples.map(entries => /\(\S/.test(entries[index].text)));
                expect(suffixes.size, `${width} wide: the suffix comes and goes`).toBe(2);
                for (const entries of samples) {
                    expect(entries).toHaveLength(Markers.length);
                    entries.forEach((entry, i) => {
                        const where = `${width} wide: ${entry.text}`;
                        expect(entry.lines, where).toBe(1);
                        expect(entry.overflow, where).toBeLessThanOrEqual(0);
                        expect(entry.panelOverflow, where).toBeLessThanOrEqual(0);
                        expect(entry.box, where).toEqual(samples[0][i].box);
                    });
                }
            }
            expect(problems).toEqual([]);
        });

    test("keep their width however long the status line is", async ({page, baseURL}) => {
        const problems = await open(page, baseURL, GraphicsProgram(), {});
        await showOverlay(page);
        for (const width of [1400, 1000, 390]) {
            await page.setViewportSize({width, height: 900});
            const [short, long] = await page.evaluate(() => {
                const status = document.querySelector("#debugger .debug-status");
                const item = document.querySelector("#debugger .debug-vdu-item");
                return ["Running", "Running ".repeat(20)].map(text => {
                    status.textContent = text;
                    return item.getBoundingClientRect().width;
                });
            });
            expect(short, `${width} wide`).toBe(long);
        }
        expect(problems).toEqual([]);
    });

    test("says what a suffix means when it is hovered or read out", async ({page, baseURL}) => {
        const problems = await open(page, baseURL, OffScreenProgram, {});
        await showOverlay(page);
        const suffix = index => legend(page).locator(".debug-vdu-item").nth(index).locator("span");
        await expect.poll(() => suffix(0).count(), {timeout: 15000}).toBe(1);
        await expect(suffix(0)).toHaveAttribute("title", "off the screen");
        await expect(suffix(0)).toHaveAttribute("aria-label", "off the screen");
        await expect(suffix(0)).toHaveText("(off)");
        await expect
            .poll(() => suffix(4).getAttribute("title"), {timeout: 15000})
            .toBe("VDU 5: text goes at the graphics cursor");
        expect(problems).toEqual([]);
    });
});
