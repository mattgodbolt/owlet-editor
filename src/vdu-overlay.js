// The MOS's VDU variables, which the BBC Micro and the Master both keep in main RAM.
const GraphicsWindow = 0x300;
const TextWindow = 0x308;
const GraphicsOrigin = 0x30c;
const GraphicsCursorUnits = 0x310;
const PreviousGraphicsCursor = 0x314;
const TextCursor = 0x318;
const GraphicsCursor = 0x324;
const ScreenMode = 0x355;
const VduStatus = 0xd0;
const VduStatusPrintAtGraphicsCursor = 0x20;

const ModeMask = 7;
const UnitsAcross = 1280;
const UnitsPerPixelDown = 4;
const PixelsDown = 256;
// What the 6845 displays in every mode: this many pixels across, and the mode's rows high.
const DisplayedWidth = 640;
const PixelRowsPerGraphicsScreen = 512;
const PixelRowsPerTextScreen = 500;
// jsbeeb draws teletext three 1MHz characters after where the 6845's timing puts it.
const TeletextDelayPixels = 48;
const PixelsPerCharacter = {fast: 8, slow: 16};
// The 6845's registers, as jsbeeb's video keeps them in `regs`.
const Crtc = {
    HorizontalTotal: 0,
    HorizontalDisplayed: 1,
    HorizontalSyncPosition: 2,
    SyncWidths: 3,
    VerticalTotal: 4,
    VerticalAdjust: 5,
    VerticalDisplayed: 6,
    VerticalSyncPosition: 7,
    InterlaceMode: 8,
    ScanLinesPerRow: 9,
};
const HorizontalSyncWidthMask = 0x0f;
const VerticalAdjustMask = 0x1f;
const InterlaceMask = 3;
const InterlaceSyncAndVideo = 3;
// jsbeeb's beam is this many pixels short of the middle of the horizontal sync, and four more if its width is odd.
const BeamLagPixels = 8;
const OddSyncPixels = 4;
// jsbeeb's framebuffer has two rows for each scan line.
const FramebufferRowsPerScanLine = 2;
const MarkerLineWidth = 1.5;
const OutlineWidthRatio = 3;
const WindowDash = [6, 3];
// In CSS pixels: the arms of each mark from its centre, and the origin's axes and ring (the ring's radius a fraction of
// its arm).
const OriginSize = 10;
const PreviousSize = 6;
const CursorSize = 8;
const AxisLengthRatio = 2;
const RingRadiusRatio = 3;

// Each mode's character cells, the pixels across a graphics line (0 for a mode without graphics) and the framebuffer
// rows the picture takes.
const Modes = [
    {columns: 80, rows: 32, pixelsAcross: 640, height: PixelRowsPerGraphicsScreen},
    {columns: 40, rows: 32, pixelsAcross: 320, height: PixelRowsPerGraphicsScreen},
    {columns: 20, rows: 32, pixelsAcross: 160, height: PixelRowsPerGraphicsScreen},
    {columns: 80, rows: 25, pixelsAcross: 0, height: PixelRowsPerTextScreen},
    {columns: 40, rows: 32, pixelsAcross: 320, height: PixelRowsPerGraphicsScreen},
    {columns: 20, rows: 32, pixelsAcross: 160, height: PixelRowsPerGraphicsScreen},
    {columns: 40, rows: 25, pixelsAcross: 0, height: PixelRowsPerTextScreen},
    {columns: 40, rows: 25, pixelsAcross: 0, height: PixelRowsPerTextScreen},
];
const TeletextMode = 7;

// Deliberately none of the BBC Micro's eight colours (each of red, green and blue fully on or off), so that a mark is
// never taken for the program's own output.
export const Markers = [
    {key: "graphicsCursor", label: "Graphics cursor", colour: "#ff6b8a"},
    {key: "previous", label: "Previous point", colour: "#e69a2e"},
    {key: "origin", label: "Graphics origin", colour: "#4f9cf0"},
    {key: "graphicsWindow", label: "Graphics window", colour: "#8fd44a"},
    {key: "textCursor", label: "Text cursor", colour: "#b48cff"},
    {key: "textWindow", label: "Text window", colour: "#2fbfa8"},
];

function signed16(peek, address) {
    const value = peek(address) | (peek(address + 1) << 8);
    return value & 0x8000 ? value - 0x10000 : value;
}

const points = (peek, address, count) =>
    Array.from({length: count}, (_, i) => signed16(peek, address + 2 * i));

/**
 * Where the VDU driver's cursors and windows are, from its variables: graphics positions in the mode's pixels from the
 * screen's bottom left (as the MOS keeps them), the origin and the cursor as MOVE was given it in OS units, and text
 * positions in character cells from the top left of the screen.
 */
export function readVduState(peek) {
    const [left, bottom, right, top] = points(peek, GraphicsWindow, 4);
    const [textLeft, textBottom, textRight, textTop] = [0, 1, 2, 3].map(i => peek(TextWindow + i));
    const [graphicsX, graphicsY] = points(peek, GraphicsCursor, 2);
    const [previousX, previousY] = points(peek, PreviousGraphicsCursor, 2);
    const [originX, originY] = points(peek, GraphicsOrigin, 2);
    const [unitsX, unitsY] = points(peek, GraphicsCursorUnits, 2);
    return {
        mode: peek(ScreenMode) & ModeMask,
        graphicsWindow: {left, bottom, right, top},
        textWindow: {left: textLeft, bottom: textBottom, right: textRight, top: textTop},
        graphicsCursor: {x: graphicsX, y: graphicsY},
        graphicsCursorUnits: {x: unitsX, y: unitsY},
        previous: {x: previousX, y: previousY},
        origin: {x: originX, y: originY},
        textCursor: {x: peek(TextCursor), y: peek(TextCursor + 1)},
        printAtGraphicsCursor: !!(peek(VduStatus) & VduStatusPrintAtGraphicsCursor),
    };
}

/**
 * Where the 6845's displayed area lands in jsbeeb's framebuffer, worked out from its registers the way jsbeeb's video
 * moves the beam: across from the middle of the horizontal sync, down from the start of the vertical sync.
 */
export function displayedArea(video) {
    const regs = video.regs;
    const pixelsPerCharacter = video.halfClock ? PixelsPerCharacter.slow : PixelsPerCharacter.fast;
    const hsyncWidth = regs[Crtc.SyncWidths] & HorizontalSyncWidthMask;
    const halfHsyncWidth = hsyncWidth >> 1;
    let x =
        (regs[Crtc.HorizontalTotal] + 1 - regs[Crtc.HorizontalSyncPosition] - halfHsyncWidth) *
            pixelsPerCharacter -
        BeamLagPixels;
    if (hsyncWidth & 1) x -= OddSyncPixels;
    if (video.teletextMode) x += TeletextDelayPixels;
    const interlacedVideo = (regs[Crtc.InterlaceMode] & InterlaceMask) === InterlaceSyncAndVideo;
    const scanLinesPerRow = regs[Crtc.ScanLinesPerRow];
    const linesPerRow = interlacedVideo ? (scanLinesPerRow >> 1) + 1 : scanLinesPerRow + 1;
    const rowsBeforePicture = regs[Crtc.VerticalTotal] + 1 - regs[Crtc.VerticalSyncPosition];
    const y =
        FramebufferRowsPerScanLine *
        (rowsBeforePicture * linesPerRow + (regs[Crtc.VerticalAdjust] & VerticalAdjustMask));
    return {
        x,
        y,
        width: regs[Crtc.HorizontalDisplayed] * pixelsPerCharacter,
        height: regs[Crtc.VerticalDisplayed] * linesPerRow * FramebufferRowsPerScanLine,
        teletext: !!video.teletextMode,
    };
}

/** Whether the video chip is set up for the mode the MOS thinks the screen is in: the size of the picture, and teletext. */
export const crtcMatchesMode = (state, area) =>
    area.width === DisplayedWidth &&
    area.height === Modes[state.mode].height &&
    area.teletext === (state.mode === TeletextMode);

const isWholeTextScreen = ({textWindow, mode}) =>
    textWindow.left === 0 &&
    textWindow.top === 0 &&
    textWindow.right === Modes[mode].columns - 1 &&
    textWindow.bottom === Modes[mode].rows - 1;

const isWholeGraphicsScreen = ({graphicsWindow, mode}) =>
    graphicsWindow.left === 0 &&
    graphicsWindow.bottom === 0 &&
    graphicsWindow.right === Modes[mode].pixelsAcross - 1 &&
    graphicsWindow.top === PixelsDown - 1;

const isOnScreen = ({mode}, {x, y}) =>
    x >= 0 && x < Modes[mode].pixelsAcross && y >= 0 && y < PixelsDown;

const isInTextScreen = ({mode}, {x, y}) =>
    x >= 0 && x < Modes[mode].columns && y >= 0 && y < Modes[mode].rows;

/**
 * The marks' positions in the framebuffer, given where the displayed area `area` lands in it: the text window and
 * cursor as rectangles, the graphics window as one, and the graphics origin, previous point and cursor as the centre of
 * the pixel they are at. Each is null if it is not to be drawn: a window that is the whole screen, a text cursor that
 * is at the graphics cursor (after VDU 5), anything off the screen, and every graphics mark in a mode without graphics.
 */
export function vduGeometry(state, area) {
    const {columns, rows, pixelsAcross} = Modes[state.mode];
    const cellWidth = area.width / columns;
    const cellHeight = area.height / rows;
    const cells = (left, top, right, bottom) => ({
        left: area.x + left * cellWidth,
        top: area.y + top * cellHeight,
        right: area.x + (right + 1) * cellWidth,
        bottom: area.y + (bottom + 1) * cellHeight,
    });
    const {textWindow, textCursor} = state;
    const geometry = {
        textWindow: isWholeTextScreen(state)
            ? null
            : cells(textWindow.left, textWindow.top, textWindow.right, textWindow.bottom),
        textCursor:
            state.printAtGraphicsCursor || !isInTextScreen(state, textCursor)
                ? null
                : cells(textCursor.x, textCursor.y, textCursor.x, textCursor.y),
        graphicsWindow: null,
        origin: null,
        previous: null,
        graphicsCursor: null,
    };
    if (!pixelsAcross) return geometry;

    const pixelWidth = area.width / pixelsAcross;
    const pixelHeight = area.height / PixelsDown;
    // The edges of the pixel at x, y, counting rows up from the bottom of the screen as the MOS does.
    const left = x => area.x + x * pixelWidth;
    const top = y => area.y + (PixelsDown - 1 - y) * pixelHeight;
    const centre = pixel =>
        isOnScreen(state, pixel)
            ? {x: left(pixel.x) + pixelWidth / 2, y: top(pixel.y) + pixelHeight / 2}
            : null;
    const unitsPerPixel = UnitsAcross / pixelsAcross;
    const {graphicsWindow: window, origin} = state;
    if (!isWholeGraphicsScreen(state))
        geometry.graphicsWindow = {
            left: left(window.left),
            top: top(window.top),
            right: left(window.right + 1),
            bottom: top(window.bottom - 1),
        };
    geometry.origin = centre({
        x: Math.floor(origin.x / unitsPerPixel),
        y: Math.floor(origin.y / UnitsPerPixelDown),
    });
    geometry.previous = centre(state.previous);
    geometry.graphicsCursor = centre(state.graphicsCursor);
    return geometry;
}

// The longest entry that is shown in the legend's fixed-width cells: "Graphics window -1280,-1023,1279,1023". One with
// more (a window with longer values) takes a row to itself.
export const LegendEntryChars = 37;
const OffScreen = " (off)";
const PrintAtGraphicsCursor = " (VDU 5)";
// What each suffix means, for a tooltip and a screen reader.
const SuffixMeanings = {
    [OffScreen]: "off the screen",
    [PrintAtGraphicsCursor]: "VDU 5: text goes at the graphics cursor",
};

/**
 * The values the overlay marks, by marker, in the units the VDU commands take: graphics positions and the graphics
 * window as MOVE, DRAW and VDU 24 take them now, that is in OS units from the graphics origin (the previous point only
 * to the pixel, which is all the MOS keeps of it, and the window's edges to a pixel's), the origin as VDU 29 takes it,
 * from the bottom left of the screen, the text cursor in character cells from the text window's top left, as VDU 31,
 * TAB, POS and VPOS take it (the MOS keeps it from the screen's), and the text window in character cells from the
 * screen's top left, as VDU 28 takes it.
 */
export function describeVduState(state) {
    const {mode, textWindow, textCursor, origin, previous, graphicsWindow} = state;
    const inWindow = `${textCursor.x - textWindow.left},${textCursor.y - textWindow.top}`;
    const text = {
        textCursor: state.printAtGraphicsCursor
            ? `${inWindow}${PrintAtGraphicsCursor}`
            : `${inWindow}${isInTextScreen(state, textCursor) ? "" : OffScreen}`,
        textWindow: isWholeTextScreen(state)
            ? "whole screen"
            : `${textWindow.left},${textWindow.bottom},${textWindow.right},${textWindow.top}`,
    };
    const {pixelsAcross} = Modes[mode];
    if (!pixelsAcross) {
        const none = `none in MODE ${mode}`;
        return {...text, graphicsCursor: none, previous: none, origin: none, graphicsWindow: none};
    }
    const unitsPerPixel = UnitsAcross / pixelsAcross;
    const fromOrigin = ({x, y}) =>
        `${x * unitsPerPixel - origin.x},${y * UnitsPerPixelDown - origin.y}`;
    const where = (pixel, text) => text + (isOnScreen(state, pixel) ? "" : OffScreen);
    const originPixel = {
        x: Math.floor(origin.x / unitsPerPixel),
        y: Math.floor(origin.y / UnitsPerPixelDown),
    };
    return {
        ...text,
        graphicsCursor: where(
            state.graphicsCursor,
            `${state.graphicsCursorUnits.x},${state.graphicsCursorUnits.y}`,
        ),
        previous: where(previous, fromOrigin(previous)),
        origin: where(originPixel, `${origin.x},${origin.y}`),
        graphicsWindow: isWholeGraphicsScreen(state)
            ? "whole screen"
            : [
                  fromOrigin({x: graphicsWindow.left, y: graphicsWindow.bottom}),
                  fromOrigin({x: graphicsWindow.right, y: graphicsWindow.top}),
              ].join(","),
    };
}

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
};

/**
 * Marks the VDU driver's cursors, origin and windows on a transparent canvas laid over the emulator's screen, and lists
 * their values in `legend`. While it is not shown it reads nothing from the machine and paints nothing.
 */
export class VduOverlay {
    constructor(emulator, canvas, legend) {
        this.emulator = emulator;
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.legend = legend;
        this.items = Markers.map(({colour}) => {
            const item = element("div", "debug-vdu-item", "");
            item.style.setProperty("--marker-colour", colour);
            return item;
        });
        this.note = element("div", "debug-vdu-note", "");
        legend.style.setProperty("--entry-chars", String(LegendEntryChars));
        legend.replaceChildren(...this.items, this.note);
        this.on = false;
        this.forget();
    }

    forget() {
        // The machine as it was when the picture was last painted, which the marks match.
        this.painted = null;
        this.drawn = null;
    }

    /** Starts or stops marking the screen. */
    show(on) {
        if (on === this.on) return;
        this.on = on;
        this.forget();
        this.emulator.onPaint = on ? (video, shown) => this.read(video, shown) : null;
        if (on) this.update();
        else this.hide();
    }

    hide() {
        this.legend.hidden = true;
        if (this.canvas.hidden) return;
        this.canvas.hidden = true;
        // Frees the canvas's pixels.
        this.canvas.width = this.canvas.height = 0;
        this.drawn = null;
    }

    read(video, shown) {
        const peek = address => this.emulator.cpu.peekmemAsLanguage(address);
        this.painted = {video, shown, state: readVduState(peek), area: displayedArea(video)};
    }

    /** Draws the marks again if the machine, the picture or the screen's place has changed; a cheap check otherwise. */
    update() {
        if (!this.on) return;
        const {cpu, rebuilding, painted: picture} = this.emulator;
        // A machine that has just been replaced shows the last one's picture until it paints its own.
        if (!cpu || rebuilding || picture?.video !== cpu.video) {
            this.painted = null;
            return this.hide();
        }
        // Read here only until a paint of this machine has been taken, so a paused machine shows its last paint.
        if (this.painted?.video !== cpu.video) this.read(cpu.video, this.emulator.shownArea);
        this.draw(this.painted);
    }

    draw({state, area, shown}) {
        const screen = this.emulator.canvas.element;
        const parent = this.canvas.parentElement;
        const rect = screen.getBoundingClientRect();
        const origin = parent.getBoundingClientRect();
        const ratio = window.devicePixelRatio || 1;
        const place = {
            left: rect.left - origin.left - parent.clientLeft,
            top: rect.top - origin.top - parent.clientTop,
            width: rect.width,
            height: rect.height,
        };
        if (!place.width || !place.height) return this.hide();
        const key = JSON.stringify([state, area, shown, place, ratio]);
        if (key === this.drawn) return;
        this.drawn = key;
        this.showLegend(state, area);
        this.legend.hidden = false;
        this.place(place, ratio);
        this.paintMarks(vduGeometry(state, area), shown, ratio);
    }

    showLegend(state, area) {
        const values = describeVduState(state);
        Markers.forEach(({key, label}, i) => {
            const text = `${label} ${values[key]}`;
            const item = this.items[i];
            if (item.textContent !== text) {
                const suffix = Object.keys(SuffixMeanings).find(ending => text.endsWith(ending));
                if (!suffix) item.textContent = text;
                else {
                    const note = element("span", "debug-vdu-suffix", suffix.trim());
                    note.title = SuffixMeanings[suffix];
                    note.setAttribute("aria-label", SuffixMeanings[suffix]);
                    // The suffix's leading space stays outside the span.
                    item.replaceChildren(text.slice(0, 1 - suffix.length), note);
                }
            }
            item.classList.toggle("debug-vdu-long", text.length > LegendEntryChars);
        });
        this.note.textContent = crtcMatchesMode(state, area)
            ? ""
            : `The video chip is not set up for MODE ${state.mode}, so the marks may not line up with the picture.`;
    }

    place({left, top, width, height}, ratio) {
        const {canvas} = this;
        canvas.hidden = false;
        Object.assign(canvas.style, {
            left: `${left}px`,
            top: `${top}px`,
            width: `${width}px`,
            height: `${height}px`,
        });
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
    }

    paintMarks(geometry, shown, ratio) {
        const {ctx, canvas} = this;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.lineWidth = Math.max(MarkerLineWidth, MarkerLineWidth * ratio);
        // From framebuffer pixels to the overlay's.
        const scaleX = canvas.width / (shown.right - shown.left);
        const scaleY = canvas.height / (shown.bottom - shown.top);
        const toX = x => (x - shown.left) * scaleX;
        const toY = y => (y - shown.top) * scaleY;
        const rect = ({left, top, right, bottom}, key, dash) =>
            this.rect([toX(left), toY(top), toX(right), toY(bottom)], key, dash);
        const point = ({x, y}) => [toX(x), toY(y)];
        const {textWindow, textCursor, graphicsWindow, origin, previous, graphicsCursor} = geometry;
        const colour = Object.fromEntries(Markers.map(marker => [marker.key, marker.colour]));
        if (textWindow) rect(textWindow, colour.textWindow, WindowDash);
        if (textCursor) rect(textCursor, colour.textCursor, []);
        if (graphicsWindow) rect(graphicsWindow, colour.graphicsWindow, WindowDash);
        if (origin) this.axes(point(origin), colour.origin, OriginSize * ratio);
        if (previous) this.cross(point(previous), colour.previous, PreviousSize * ratio, true);
        if (graphicsCursor)
            this.cross(point(graphicsCursor), colour.graphicsCursor, CursorSize * ratio, false);
    }

    /** Strokes the path `trace` makes in `strokeStyle` over a black edge, so it shows on any colour. */
    stroke(strokeStyle, dash, trace) {
        const ctx = this.ctx;
        const width = ctx.lineWidth;
        ctx.save();
        ctx.beginPath();
        trace(ctx);
        ctx.strokeStyle = "black";
        ctx.lineWidth = OutlineWidthRatio * width;
        ctx.stroke();
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = width;
        ctx.setLineDash(dash.map(length => length * width));
        ctx.stroke();
        ctx.restore();
    }

    rect([left, top, right, bottom], strokeStyle, dash) {
        const inset = this.ctx.lineWidth / 2;
        this.stroke(strokeStyle, dash, ctx =>
            ctx.rect(left + inset, top + inset, right - left - 2 * inset, bottom - top - 2 * inset),
        );
    }

    cross([x, y], strokeStyle, size, diagonal) {
        this.stroke(strokeStyle, [], ctx => {
            if (diagonal) {
                ctx.moveTo(x - size, y - size);
                ctx.lineTo(x + size, y + size);
                ctx.moveTo(x - size, y + size);
                ctx.lineTo(x + size, y - size);
            } else {
                ctx.moveTo(x - size, y);
                ctx.lineTo(x + size, y);
                ctx.moveTo(x, y - size);
                ctx.lineTo(x, y + size);
            }
        });
    }

    /** An L of the x and y axes, pointing right and up from the origin, with a ring on it. */
    axes([x, y], strokeStyle, size) {
        this.stroke(strokeStyle, [], ctx => {
            const ringRadius = size / RingRadiusRatio;
            ctx.moveTo(x + AxisLengthRatio * size, y);
            ctx.lineTo(x, y);
            ctx.lineTo(x, y - AxisLengthRatio * size);
            ctx.moveTo(x + ringRadius, y);
            ctx.arc(x, y, ringRadius, 0, 2 * Math.PI);
        });
    }
}
