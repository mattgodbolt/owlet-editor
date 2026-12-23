// @vitest-environment node
import {describe, expect, it} from "vitest";
import {MachineSession} from "jsbeeb/machine-session";
import {
    crtcMatchesMode,
    describeVduState,
    LegendEntryChars,
    Markers,
    readVduState,
    vduGeometry,
} from "../src/vdu-overlay";

const Graphics = {left: 0, bottom: 0, top: 255};
const WholeScreens = {
    0: {columns: 80, rows: 32, pixelsAcross: 640},
    1: {columns: 40, rows: 32, pixelsAcross: 320},
    2: {columns: 20, rows: 32, pixelsAcross: 160},
    3: {columns: 80, rows: 25, pixelsAcross: 0},
    4: {columns: 40, rows: 32, pixelsAcross: 320},
    7: {columns: 40, rows: 25, pixelsAcross: 0},
};

/** The VDU state of a mode with the whole screen as both windows, the cursors at the origin, and `changes` on top. */
function vdu(mode, changes = {}) {
    const {columns, rows, pixelsAcross} = WholeScreens[mode === 129 ? 1 : mode];
    return {
        mode: mode & 7,
        graphicsWindow: {...Graphics, right: pixelsAcross - 1},
        textWindow: {left: 0, bottom: rows - 1, right: columns - 1, top: 0},
        graphicsCursor: {x: 0, y: 0},
        graphicsCursorUnits: {x: 0, y: 0},
        previous: {x: 0, y: 0},
        origin: {x: 0, y: 0},
        textCursor: {x: 0, y: 0},
        printAtGraphicsCursor: false,
        ...changes,
    };
}

// Where jsbeeb draws the picture in its framebuffer in the usual modes, and in MODE 7.
const Graphical = {x: 200, y: 64, width: 640, height: 512, teletext: false};
const Teletext = {x: 216, y: 64, width: 640, height: 500, teletext: true};
const nothing = {
    textWindow: null,
    textCursor: null,
    graphicsWindow: null,
    origin: null,
    previous: null,
    graphicsCursor: null,
};

describe("vduGeometry", () => {
    // The origin, in OS units, is at pixel (160, 128) in MODEs 1 and 4, (320, 128) in MODE 0 and (80, 128) in MODE 2.
    const cases = [
        [
            "MODE 0: 1 by 2 pixels, 8 by 16 cells",
            vdu(0, {
                origin: {x: 640, y: 512},
                graphicsCursor: {x: 330, y: 140},
                previous: {x: 310, y: 100},
                graphicsWindow: {left: 100, bottom: 50, right: 500, top: 200},
                textWindow: {left: 10, bottom: 20, right: 30, top: 5},
                textCursor: {x: 12, y: 7},
            }),
            Graphical,
            {
                textWindow: {left: 280, top: 144, right: 448, bottom: 400},
                textCursor: {left: 296, top: 176, right: 304, bottom: 192},
                graphicsWindow: {left: 300, top: 174, right: 701, bottom: 476},
                origin: {x: 520.5, y: 319},
                previous: {x: 510.5, y: 375},
                graphicsCursor: {x: 530.5, y: 295},
            },
        ],
        [
            "MODE 1: 2 by 2 pixels, 16 by 16 cells",
            vdu(1, {
                origin: {x: 640, y: 512},
                graphicsCursor: {x: 170, y: 140},
                previous: {x: 150, y: 100},
                graphicsWindow: {left: 60, bottom: 53, right: 260, top: 203},
                textCursor: {x: 3, y: 4},
            }),
            Graphical,
            {
                textCursor: {left: 248, top: 128, right: 264, bottom: 144},
                graphicsWindow: {left: 320, top: 168, right: 722, bottom: 470},
                origin: {x: 521, y: 319},
                previous: {x: 501, y: 375},
                graphicsCursor: {x: 541, y: 295},
            },
        ],
        [
            "MODE 129 on the Master, which is MODE 1 to the MOS",
            vdu(129, {origin: {x: 0, y: 0}, graphicsCursor: {x: 319, y: 255}}),
            Graphical,
            {
                textCursor: {left: 200, top: 64, right: 216, bottom: 80},
                origin: {x: 201, y: 575},
                previous: {x: 201, y: 575},
                graphicsCursor: {x: 839, y: 65},
            },
        ],
        [
            "MODE 2: 4 by 2 pixels, 32 by 16 cells; a previous point off the screen and text after VDU 5 are not marked",
            vdu(2, {
                origin: {x: 640, y: 512},
                graphicsCursor: {x: 90, y: 10},
                previous: {x: -1, y: 5},
                printAtGraphicsCursor: true,
            }),
            Graphical,
            {
                origin: {x: 522, y: 319},
                graphicsCursor: {x: 562, y: 555},
            },
        ],
        [
            "MODE 4: an origin and a cursor off the screen are not marked",
            vdu(4, {origin: {x: 1280, y: 0}, graphicsCursor: {x: 10, y: 256}}),
            Graphical,
            {
                textCursor: {left: 200, top: 64, right: 216, bottom: 80},
                previous: {x: 201, y: 575},
            },
        ],
        [
            "MODE 7: 16 by 20 cells, and nothing graphical",
            vdu(7, {
                textWindow: {left: 5, bottom: 20, right: 30, top: 10},
                textCursor: {x: 8, y: 14},
            }),
            Teletext,
            {
                textWindow: {left: 296, top: 264, right: 712, bottom: 484},
                textCursor: {left: 344, top: 344, right: 360, bottom: 364},
            },
        ],
    ];
    it.each(cases)("%s", (_name, state, area, marked) => {
        expect(vduGeometry(state, area)).toEqual({...nothing, ...marked});
    });
});

describe("describeVduState", () => {
    const cases = [
        [
            "values as the VDU commands take them now",
            vdu(1, {
                origin: {x: 640, y: 512},
                graphicsWindow: {left: 60, bottom: 53, right: 260, top: 203},
                graphicsCursorUnits: {x: -200, y: 100},
                // Kept in pixels, so the y of 50 given to MOVE comes back as 48.
                previous: {x: 185, y: 140},
                textWindow: {left: 5, bottom: 20, right: 30, top: 10},
                textCursor: {x: 8, y: 14},
            }),
            {
                graphicsCursor: "-200,100",
                previous: "100,48",
                origin: "640,512",
                graphicsWindow: "-400,-300,400,300",
                // The MOS keeps the cursor from the screen's corner; VDU 31, TAB and POS take it from the window's.
                textCursor: "3,4",
                textWindow: "5,20,30,10",
            },
        ],
        [
            "whole screens",
            vdu(0),
            {
                graphicsCursor: "0,0",
                previous: "0,0",
                origin: "0,0",
                graphicsWindow: "whole screen",
                textCursor: "0,0",
                textWindow: "whole screen",
            },
        ],
        [
            "positions off the screen, and text after VDU 5",
            vdu(2, {
                origin: {x: 2000, y: 0},
                graphicsCursor: {x: -3, y: 0},
                graphicsCursorUnits: {x: -2000, y: 1100},
                previous: {x: 10, y: 300},
                printAtGraphicsCursor: true,
            }),
            {
                graphicsCursor: "-2000,1100 (off)",
                previous: "-1920,1200 (off)",
                origin: "2000,0 (off)",
                graphicsWindow: "whole screen",
                textCursor: "0,0 (VDU 5)",
                textWindow: "whole screen",
            },
        ],
        [
            "a mode without graphics",
            vdu(7, {textCursor: {x: 39, y: 24}}),
            {
                graphicsCursor: "none in MODE 7",
                previous: "none in MODE 7",
                origin: "none in MODE 7",
                graphicsWindow: "none in MODE 7",
                textCursor: "39,24",
                textWindow: "whole screen",
            },
        ],
    ];
    it.each(cases)("%s", (_name, state, expected) => {
        expect(describeVduState(state)).toEqual(expected);
    });
});

describe("the legend's cell width", () => {
    const Extremes = [-32768, 32767];
    const Bytes = [0, 255];
    const Positions = Extremes.flatMap(x => Extremes.map(y => ({x, y})));
    const Modes = [0, 1, 2, 4];
    const label = key => Markers.find(marker => marker.key === key).label;
    const longest = (key, states) =>
        Math.max(...states.map(state => `${label(key)} ${describeVduState(state)[key]}`.length));

    // Every graphics position, in every graphics mode, at the ends of what the MOS can keep, which is also what takes
    // each of them off the screen; and the same with each one on it.
    const graphicsStates = Modes.flatMap(mode =>
        [...Positions, {x: 0, y: 0}].flatMap(origin =>
            [...Positions, {x: 0, y: 0}].flatMap(position =>
                [...Positions, {x: 0, y: 0}].map(units =>
                    vdu(mode, {
                        origin,
                        previous: position,
                        graphicsCursor: position,
                        graphicsCursorUnits: units,
                    }),
                ),
            ),
        ),
    );
    const textStates = [0, 3, 7].flatMap(mode =>
        [false, true].flatMap(printAtGraphicsCursor =>
            Bytes.flatMap(left =>
                Bytes.flatMap(top =>
                    Bytes.flatMap(x =>
                        Bytes.map(y =>
                            vdu(mode, {
                                printAtGraphicsCursor,
                                textWindow: {left, top, right: 255, bottom: 255},
                                textCursor: {x, y},
                            }),
                        ),
                    ),
                ),
            ),
        ),
    );

    it.each(["graphicsCursor", "previous", "origin"])(
        "holds the %s at any value, on the screen or off it",
        key => {
            expect(longest(key, graphicsStates)).toBeLessThanOrEqual(LegendEntryChars);
        },
    );

    it("holds the text cursor at any value, with the VDU 5 note and off the screen", () => {
        expect(longest("textCursor", textStates)).toBeLessThanOrEqual(LegendEntryChars);
    });

    it("reaches the widest values and the suffix, so the check above is not vacuous", () => {
        const widest = vdu(2, {
            origin: {x: 32767, y: 32767},
            previous: {x: -32768, y: -32768},
        });
        expect(describeVduState(widest).previous).toMatch(/^-294911,-163839 \(/);
        expect(describeVduState(vdu(2, {origin: {x: -28283, y: -26251}})).origin).toMatch(
            /^-28283,-26251 \(/,
        );
        expect(
            describeVduState(vdu(2, {textCursor: {x: 255, y: 255}, printAtGraphicsCursor: true}))
                .textCursor,
        ).toMatch(/^255,255 \(/);
    });

    it("is as wide as the graphics window at the widest the default range gives", () => {
        const defaultRange = "Graphics window -1280,-1023,1279,1023";
        expect(defaultRange.length).toBe(LegendEntryChars);
    });
});

describe("crtcMatchesMode", () => {
    it.each([
        ["MODE 1 as the MOS sets it up", 1, Graphical, true],
        ["MODE 1 shifted, as *TV does", 1, {...Graphical, x: 180, y: 90}, true],
        ["MODE 3's 25 rows of 10 lines", 3, {...Graphical, height: 500}, true],
        ["MODE 7", 7, Teletext, true],
        ["MODE 1 with R1 changed", 1, {...Graphical, width: 320}, false],
        ["MODE 1 with R6 changed", 1, {...Graphical, height: 256}, false],
        ["MODE 0 as the picture of a 40 column mode", 0, {...Graphical, width: 320}, false],
        ["MODE 7 with a graphical picture", 7, {...Teletext, teletext: false}, false],
        ["MODE 1 with teletext on", 1, {...Graphical, teletext: true}, false],
    ])("%s", (_name, mode, area, expected) => {
        expect(crtcMatchesMode(vdu(mode), area)).toBe(expected);
    });
});

describe("Markers", () => {
    const BbcColours = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [
        (i & 1) * 255,
        ((i >> 1) & 1) * 255,
        ((i >> 2) & 1) * 255,
    ]);
    const rgb = colour => [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16));
    // A colour is taken for a BBC one if it is a small fraction of the colour cube's diagonal from it.
    const MinimumDistance = 100;
    // Two marks are told apart by colour when they are at least this far apart.
    const MinimumMarkerDistance = 80;

    it("have colours that are not near any of the BBC Micro's", () => {
        const nearest = Markers.map(({colour}) =>
            Math.min(
                ...BbcColours.map(bbc => Math.hypot(...rgb(colour).map((c, i) => c - bbc[i]))),
            ),
        );
        expect(Math.min(...nearest)).toBeGreaterThanOrEqual(MinimumDistance);
    });

    it("have colours that are not near each other", () => {
        const distances = Markers.flatMap(({colour: a}, i) =>
            Markers.slice(i + 1).map(({colour: b}) =>
                Math.hypot(...rgb(a).map((c, k) => c - rgb(b)[k])),
            ),
        );
        expect(Math.min(...distances)).toBeGreaterThanOrEqual(MinimumMarkerDistance);
    });
});

describe("readVduState", () => {
    it("reads the variables the MOS keeps at &300", () => {
        const memory = new Uint8Array(0x10000);
        const set = (address, ...values) => values.forEach((v, i) => (memory[address + i] = v));
        set(0x300, 0x3c, 0, 0x35, 0, 0x04, 0x01, 0xcb, 0);
        set(0x308, 5, 20, 30, 10);
        set(0x30c, 0x80, 0x02, 0, 0x02);
        set(0x310, 0x38, 0xff, 100, 0);
        set(0x314, 185, 0, 140, 0);
        set(0x318, 8, 14);
        set(0x324, 110, 0, 153, 0);
        // MODE 129 on the Master reads 1.
        set(0x355, 129);
        set(0xd0, 0x20);
        expect(readVduState(address => memory[address])).toEqual({
            mode: 1,
            graphicsWindow: {left: 60, bottom: 53, right: 260, top: 203},
            textWindow: {left: 5, bottom: 20, right: 30, top: 10},
            graphicsCursor: {x: 110, y: 153},
            graphicsCursorUnits: {x: -200, y: 100},
            previous: {x: 185, y: 140},
            origin: {x: 640, y: 512},
            textCursor: {x: 8, y: 14},
            printAtGraphicsCursor: true,
        });
    });
});

const FramebufferWidth = 1024;
const FramebufferHeight = 625;
const FramesToSettle = 20;
// Each test boots a machine and runs BASIC on it, which a busy machine running the suite in parallel can make slow.
const MachineTestTimeout = 240000;
const NoCursor = "VDU 23,1,0;0;0;0;";
// Makes logical colour 1, whatever the mode, white.
const WhiteForeground = "VDU 19,1,7;0;";

async function session(model) {
    const machine = new MachineSession(model);
    await machine.initialise();
    await machine.runUntilPrompt();
    return machine;
}

/** Runs the program `lines` on the machine from a reset, and leaves it running its last line. */
async function run(machine, lines) {
    machine.reset(true);
    await machine.runUntilPrompt();
    await machine.loadBasic(`${[...lines, "REPEAT UNTIL FALSE"].join("\n")}\n`);
    await machine.type("RUN");
    let last;
    const hook = machine.video.onFrame(({pixels, displayed}) => {
        last = {pixels: new Uint32Array(pixels.slice().buffer), displayed};
    });
    await machine.runFrames(FramesToSettle);
    hook.remove();
    return last;
}

/** The lit (not black) pixels of `frame`, as [x, y]. */
function litPixels({pixels}) {
    const lit = [];
    for (let y = 0; y < FramebufferHeight; y++)
        for (let x = 0; x < FramebufferWidth; x++)
            if (pixels[y * FramebufferWidth + x] & 0xffffff) lit.push([x, y]);
    return lit;
}

/** The edges of the smallest rectangle round `pixels`, the right and bottom edges being those of the last pixel. */
function boundingBox(pixels) {
    const box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity};
    for (const [x, y] of pixels) {
        box.left = Math.min(box.left, x);
        box.top = Math.min(box.top, y);
        box.right = Math.max(box.right, x + 1);
        box.bottom = Math.max(box.bottom, y + 1);
    }
    return box;
}

/** What the overlay would mark, from the machine as it is and the last `frame` it painted. */
function marked(machine, {displayed: area}) {
    const state = readVduState(machine.memory.peek);
    expect(crtcMatchesMode(state, area)).toBe(true);
    return {state, area, geometry: vduGeometry(state, area)};
}

const centred = ({x, y}, width, height) => ({
    left: x - width / 2,
    top: y - height / 2,
    right: x + width / 2,
    bottom: y + height / 2,
});

// The same OS units in every mode, which a mode with wider pixels rounds to its own.
function graphicsPrograms(mode) {
    const setup = [`MODE ${mode}`, NoCursor, WhiteForeground];
    return {
        window: [...setup, "VDU 29,640;512;", "VDU 24,-400;-300;400;300;", "GCOL 0,129", "CLG"],
        points: [
            ...setup,
            "VDU 29,640;512;",
            "GCOL 0,1",
            "PLOT 69,0,0",
            "PLOT 69,-300,-200",
            "PLOT 69,200,150",
        ],
        textWindow: [...setup, "VDU 28,3,20,14,10", "COLOUR 129", "CLS"],
        textCursor: [...setup, "COLOUR 129", 'PRINT TAB(7,12);" ";', "VDU 8"],
    };
}

async function checkGraphicsMode(machine, mode) {
    const programs = graphicsPrograms(mode);

    let frame = await run(machine, programs.window);
    let {state, geometry} = marked(machine, frame);
    expect(state.graphicsWindow).not.toEqual(vdu(mode).graphicsWindow);
    expect(boundingBox(litPixels(frame))).toEqual(geometry.graphicsWindow);

    frame = await run(machine, programs.points);
    let area;
    ({geometry, area} = marked(machine, frame));
    const pixelWidth = area.width / WholeScreens[mode === 129 ? 1 : mode].pixelsAcross;
    const pixelHeight = area.height / 256;
    const points = [geometry.origin, geometry.previous, geometry.graphicsCursor];
    // Each lit pixel belongs to the point whose centre is nearest, and the pixels of each make up the one pixel there.
    const groups = points.map(() => []);
    for (const pixel of litPixels(frame)) {
        const distances = points.map(({x, y}) =>
            Math.hypot(pixel[0] + 0.5 - x, pixel[1] + 0.5 - y),
        );
        groups[distances.indexOf(Math.min(...distances))].push(pixel);
    }
    points.forEach((point, i) =>
        expect(boundingBox(groups[i])).toEqual(centred(point, pixelWidth, pixelHeight)),
    );
    expect(groups.flat().length).toBe(3 * pixelWidth * pixelHeight);

    frame = await run(machine, programs.textWindow);
    ({geometry} = marked(machine, frame));
    expect(boundingBox(litPixels(frame))).toEqual(geometry.textWindow);

    frame = await run(machine, programs.textCursor);
    ({geometry} = marked(machine, frame));
    expect(boundingBox(litPixels(frame))).toEqual(geometry.textCursor);
}

// A white background from the cell `column` to the one before `end` on each row, which teletext draws from the cell
// of a "new background" code to the next code, whatever the text window.
const teletextCells = (rows, column, end) =>
    `FOR R%=${rows}:A%=&7C00+R%*40:?(A%+${column - 1})=135:?(A%+${column})=157:` +
    `FOR C%=${column + 1} TO ${end - 1}:?(A%+C%)=32:NEXT:?(A%+${end})=156:NEXT`;

async function checkTeletextMode(machine) {
    const setup = ["MODE 7", NoCursor];
    let frame = await run(machine, [
        ...setup,
        "VDU 28,3,20,30,10",
        teletextCells("10 TO 20", 3, 31),
    ]);
    let {geometry, state} = marked(machine, frame);
    expect(state.textWindow).toEqual({left: 3, bottom: 20, right: 30, top: 10});
    expect(boundingBox(litPixels(frame))).toEqual(geometry.textWindow);

    frame = await run(machine, [...setup, "PRINT TAB(8,14);", teletextCells("14 TO 14", 8, 9)]);
    ({geometry, state} = marked(machine, frame));
    expect(state.textCursor).toEqual({x: 8, y: 14});
    expect(boundingBox(litPixels(frame))).toEqual(geometry.textCursor);
    expect(geometry.origin).toBeNull();
}

describe("the marks against the emulator's picture", () => {
    it(
        "land on the pixels the Model B draws, in MODEs 0, 1, 2, 4 and 7",
        async () => {
            const machine = await session("B-DFS1.2");
            for (const mode of [0, 1, 2, 4]) await checkGraphicsMode(machine, mode);
            await checkTeletextMode(machine);
        },
        MachineTestTimeout,
    );

    it(
        "land on the pixels the Master draws in the shadow MODE 129",
        async () => {
            const machine = await session("Master");
            await checkGraphicsMode(machine, 129);
        },
        MachineTestTimeout,
    );

    it(
        "land on the pixels the Master draws in MODE 7",
        async () => {
            await checkTeletextMode(await session("Master"));
        },
        MachineTestTimeout,
    );

    it(
        "are flagged when a program changes the characters across, and not when *TV moves the picture",
        async () => {
            const machine = await session("B-DFS1.2");
            let frame = await run(machine, ["*TV 3", "MODE 1", "VDU 19,0,7;0;", NoCursor]);
            const {area, geometry} = marked(machine, frame);
            expect(area.y).not.toBe(Graphical.y);
            expect(boundingBox(litPixels(frame))).toEqual({
                left: area.x,
                top: area.y,
                right: area.x + area.width,
                bottom: area.y + area.height,
            });
            expect(geometry.graphicsCursor.x).toBeGreaterThan(area.x);

            frame = await run(machine, ["MODE 1", "VDU 23,0,1,20;0;0;0;"]);
            const state = readVduState(machine.memory.peek);
            expect(crtcMatchesMode(state, frame.displayed)).toBe(false);
        },
        MachineTestTimeout,
    );
});
