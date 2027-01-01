// The Debug panel's Memory tab: the machine's memory, to browse as the program runs, with a range of it to copy as text
// for a program line, or to download. The bytes a program line cannot hold are picked out.
import ResizeObserver from "resize-observer-polyfill";
import {toClipboard} from "./clipboard";
import {downloadBlob} from "./download";
import {ExpressionError} from "./memory-expression";
import {
    AddressSpace,
    basicNames,
    breaksLine,
    clipboardText,
    hex,
    memoryViews,
    ProgramView,
    readRange,
    resolveRange,
    resolveStart,
    screenIsShadow,
    ShadowView,
} from "./memory-range";

const WideRowBytes = 16;
const NarrowRowBytes = 8;
// What a row of 16 takes in characters: the address, three for each byte, one for each in the text, and the gaps.
const WideRowCharacters = 71;
const RowsBeforeFound = 2;
// A tenth of a second of the machine running: reading a range as big as 64K on every frame would slow the page.
const RecountCycles = 200000;

const byId = id => document.getElementById(id);
const noNames = () => undefined;
const plural = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;
const bareHex = (value, digits) => hex(value, digits).slice(1);
const isText = byte => byte >= 0x20 && byte < 0x7f;

/** What the text column has for `byte`: nothing that is not ASCII is shown as a character that is. */
function textFor(byte) {
    if (isText(byte)) return String.fromCharCode(byte);
    if (byte === 0) return "·";
    // As MODE 7 shows it.
    if (byte === 0xff) return "■";
    return "▫";
}

function element(tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    return node;
}

/** One row of the dump, which changes only the bytes that differ from those it last showed. */
class Row {
    constructor(byteCount) {
        this.node = element("div", "memory-row");
        this.address = element("span", "memory-address");
        const text = element("span", "memory-text");
        this.cells = Array.from({length: byteCount}, () => ({
            byte: element("span", "memory-byte"),
            character: element("span", "memory-character"),
            shown: null,
        }));
        text.append(...this.cells.map(({character}) => character));
        this.node.append(this.address, ...this.cells.map(({byte}) => byte), text);
    }

    show(start, bytes, {range, found}) {
        this.address.textContent = hex(start);
        for (const [i, cell] of this.cells.entries()) {
            const address = start + i;
            const inRange = !!range && address >= range.start && address <= range.end;
            const shown = `${address} ${bytes[i]} ${inRange} ${address === found}`;
            if (shown === cell.shown) continue;
            cell.shown = shown;
            cell.byte.textContent = bareHex(bytes[i], 2);
            cell.byte.title = `${hex(address)}: ${bytes[i]}`;
            cell.character.textContent = textFor(bytes[i]);
            cell.character.classList.toggle("not-text", !isText(bytes[i]));
            for (const node of [cell.byte, cell.character]) {
                node.classList.toggle("in-range", inRange);
                node.classList.toggle("found", address === found);
                if (breaksLine(bytes[i])) node.dataset.byte = bareHex(bytes[i], 2);
                else delete node.dataset.byte;
            }
        }
    }
}

export class MemoryTab {
    constructor(emulator) {
        this.emulator = emulator;
        this.start = byId("memory-start");
        this.mode = byId("memory-mode");
        this.second = byId("memory-second");
        this.view = byId("memory-view");
        this.summary = byId("memory-summary");
        this.nextButton = byId("memory-next");
        this.result = byId("memory-result");
        this.shadowNote = byId("memory-shadow");
        this.dump = byId("memory-dump");
        this.space = this.dump.querySelector(".memory-space");
        this.rowsNode = this.dump.querySelector(".memory-rows");
        this.copyButton = byId("memory-copy");
        this.saveButton = byId("memory-save");
        this.shown = false;
        this.beeb = null;
        this.basic = false;
        this.range = null;
        this.found = null;
        // What the summary was last counted for.
        this.counted = null;
        this.rows = [];
        this.rowBytes = WideRowBytes;
        this.rowHeight = 0;
        // Whether to go to the start address once it has a value, which it may not until the program has run.
        this.seeking = true;
        this.start.value = "PAGE";
        this.mode.value = "length";
        this.second.value = "TOP-PAGE";

        for (const input of [this.start, this.mode, this.second, this.view])
            input.addEventListener("input", () => this.rangeChanged());
        this.start.addEventListener("input", () => this.seek());
        this.start.addEventListener("keydown", event => {
            if (event.key === "Enter") this.seek();
        });
        for (const browsing of ["wheel", "pointerdown", "keydown"])
            this.dump.addEventListener(browsing, () => (this.seeking = false), {passive: true});
        this.nextButton.addEventListener("click", () => this.findNext());
        this.copyButton.addEventListener("click", () => this.copy());
        this.saveButton.addEventListener("click", () => this.save());
        new ResizeObserver(() => this.layOut()).observe(this.dump);
    }

    setShown(shown) {
        this.shown = shown;
        if (shown && this.beeb) this.listViews();
    }

    rangeChanged() {
        this.found = null;
        this.result.textContent = "";
    }

    seek() {
        this.seeking = true;
    }

    /** Offers the machine's views, keeping the one chosen where this machine has it. */
    listViews() {
        const chosen = this.view.value;
        const views = memoryViews(this.beeb);
        this.view.replaceChildren(...views.map(({view, label}) => new Option(label, view)));
        this.view.value = views.some(({view}) => view === chosen) ? chosen : ProgramView;
    }

    /** Fits the rows to the dump's size, keeping the address at its top. */
    layOut() {
        const {clientWidth, clientHeight} = this.dump;
        if (!clientWidth || !clientHeight) return;
        const top = this.topAddress;
        const probe = new Row(WideRowBytes);
        probe.address.textContent = "0".repeat(WideRowCharacters);
        this.rowsNode.replaceChildren(probe.node);
        this.rowHeight = probe.node.offsetHeight;
        this.rowBytes = probe.address.offsetWidth <= clientWidth ? WideRowBytes : NarrowRowBytes;
        const rowCount = Math.ceil(clientHeight / this.rowHeight) + 1;
        this.rows = Array.from({length: rowCount}, () => new Row(this.rowBytes));
        this.rowsNode.replaceChildren(...this.rows.map(({node}) => node));
        this.space.style.height = `${(AddressSpace / this.rowBytes) * this.rowHeight}px`;
        this.goTo(top);
        this.showDump();
    }

    get topAddress() {
        if (!this.rowHeight) return 0;
        return Math.floor(this.dump.scrollTop / this.rowHeight) * this.rowBytes;
    }

    goTo(address, rowsBefore = 0) {
        const row = Math.floor(address / this.rowBytes) - rowsBefore;
        this.dump.scrollTop = Math.max(0, row) * this.rowHeight;
    }

    /** Shows the machine's memory as it is now, called on each animation frame; `basic` is whether BASIC is running. */
    update(basic) {
        if (!this.shown) return;
        const {beeb} = this.emulator;
        this.basic = basic;
        if (beeb !== this.beeb) {
            this.beeb = beeb;
            this.listViews();
        }
        this.resolve();
        this.showDump();
    }

    get context() {
        const {peek} = this.beeb.memory;
        return {names: this.basic ? basicNames(peek) : noNames, peek};
    }

    resolve() {
        const {context} = this;
        if (this.seeking && this.rowHeight) this.goToStart(context);
        try {
            this.range = resolveRange(
                {
                    first: this.start.value,
                    second: this.second.value,
                    byLength: this.mode.value === "length",
                },
                context,
            );
            if (this.recountDue()) this.describe();
        } catch (e) {
            if (!(e instanceof ExpressionError)) throw e;
            this.range = null;
            this.counted = null;
            this.nextButton.hidden = true;
            this.showSummary(e.message, "error");
        }
        this.copyButton.disabled = this.saveButton.disabled = !this.range;
        this.shadowNote.hidden =
            !this.range || this.view.value === ShadowView || !screenIsShadow(this.beeb, this.range);
    }

    goToStart(context) {
        try {
            this.goTo(resolveStart(this.start.value, context));
            this.seeking = false;
        } catch (e) {
            if (!(e instanceof ExpressionError)) throw e;
        }
    }

    rangeBytes() {
        return readRange(this.beeb, this.view.value, this.range);
    }

    /** Whether the range is not the one last counted, or its bytes may have changed since and it is time to look. */
    recountDue() {
        const {beeb, counted, range, view} = this;
        const same =
            counted?.beeb === beeb &&
            counted.view === view.value &&
            counted.start === range.start &&
            counted.end === range.end;
        const ran = same ? Math.abs(beeb.cycles - counted.cycles) : 0;
        if (same && ran < (this.emulator.running ? RecountCycles : 1)) return false;
        this.counted = {...range, beeb, view: view.value, cycles: beeb.cycles};
        return true;
    }

    describe() {
        const {start, end} = this.range;
        const bytes = this.rangeBytes();
        const counts = new Map();
        for (const byte of bytes)
            if (breaksLine(byte)) counts.set(byte, (counts.get(byte) ?? 0) + 1);
        const range = `${plural(bytes.length, "byte")}, ${hex(start)} to ${hex(end)}`;
        this.nextButton.hidden = !counts.size;
        if (!counts.size) return this.showSummary(`${range}: no &0A or &0D`, "ok");
        const listed = [...counts]
            .sort(([a], [b]) => a - b)
            .map(([byte, count]) => `${count} x ${hex(byte, 2)}`);
        this.showSummary(`${range}: ${listed.join(" and ")} can break a program line`, "problem");
    }

    showSummary(text, state) {
        if (this.summary.textContent !== text) this.summary.textContent = text;
        this.summary.dataset.state = state;
    }

    showDump() {
        if (!this.rows.length || !this.beeb) return;
        const {rowBytes, rows} = this;
        const shownBytes = rows.length * rowBytes;
        const top = Math.min(this.topAddress, AddressSpace - shownBytes);
        const bytes = readRange(this.beeb, this.view.value, {
            start: top,
            end: top + shownBytes - 1,
        });
        this.rowsNode.style.top = `${(top / rowBytes) * this.rowHeight}px`;
        for (const [i, row] of rows.entries())
            row.show(top + i * rowBytes, bytes.subarray(i * rowBytes, (i + 1) * rowBytes), this);
    }

    /** Goes to the next byte in the range that can break a program line, and from the last back to the first. */
    findNext() {
        const {start} = this.range;
        const problems = [...this.rangeBytes().entries()]
            .filter(([, byte]) => breaksLine(byte))
            .map(([offset]) => start + offset);
        if (!problems.length) return;
        this.found = problems.find(address => address > (this.found ?? -1)) ?? problems[0];
        this.seeking = false;
        this.goTo(this.found, RowsBeforeFound);
        this.showDump();
    }

    /** The range and its bytes as of now, rather than as of the last frame, or null where there is not one. */
    take() {
        this.resolve();
        return this.range && {...this.range, bytes: this.rangeBytes()};
    }

    async copy() {
        const taken = this.take();
        if (!taken) return;
        try {
            await toClipboard(clipboardText(taken.bytes));
            this.result.textContent = "Copied";
        } catch (e) {
            this.result.textContent = `Could not copy to the clipboard: ${e.message}`;
        }
    }

    save() {
        const taken = this.take();
        if (!taken) return;
        const {start, end, bytes} = taken;
        downloadBlob(new Blob([bytes]), `memory-${bareHex(start)}-${bareHex(end)}.bin`);
    }
}
