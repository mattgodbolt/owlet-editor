// A range of the emulated machine's memory, given as BASIC expressions, read as the program or the video sees it, and
// the text the Memory tab puts on the clipboard for it.
import {readPointers, readResidentIntegers, readVariables} from "jsbeeb/basic";
import {screenMemory} from "./disc-export";
import {evaluate, ExpressionError} from "./memory-expression";
import {owletChar} from "./tokens";

// The views of memory, by the name the Memory tab has for each; a sideways bank's is its number.
export const ProgramView = "";
export const AndyView = "andy";
export const MainView = "main";
export const ShadowView = "shadow";
export const AddressSpace = 0x10000;
const LineFeed = 0x0a;
const CarriageReturn = 0x0d;
const ShadowEnd = 0x8000;
const ResidentName = /^[A-Z]%$/;
const NoBank = "empty";
const RomStart = 0x8000;
const RomBytes = 0x4000;

export const hex = (value, digits = 4) =>
    `${value < 0 ? "-" : ""}&${Math.abs(value).toString(16).toUpperCase().padStart(digits, "0")}`;

/** The bytes a line of a BASIC program cannot hold as they are. */
export const breaksLine = byte => byte === LineFeed || byte === CarriageReturn;

/**
 * A function giving the number `PAGE`, `TOP`, `HIMEM`, `LOMEM`, a resident integer `A%` to `Z%` or one of the
 * program's numeric variables names, from BASIC's workspace as `peek` reads it, or undefined for any other name.
 */
export function basicNames(peek) {
    const {page, top, himem, lomem} = readPointers(peek);
    const named = new Map([
        ["PAGE", page],
        ["TOP", top],
        ["HIMEM", himem],
        ["LOMEM", lomem],
    ]);
    // Every resident integer exists, as 0 until written; other variables only once the program has made them.
    for (const {name, value} of readResidentIntegers(peek))
        if (ResidentName.test(name)) named.set(name, Number(value));
    for (const {name, value} of readVariables(peek).variables)
        if (!name.endsWith("$") && !name.endsWith(")")) named.set(name, Number(value));
    return name => named.get(name);
}

function bankViews({memory}) {
    return memory.banks().flatMap(({bank, holds}) => {
        const unused =
            holds === NoBank ||
            memory.peekRange(RomStart, RomBytes, {bank}).every(byte => byte === 0);
        const name = bank.toString(16).toUpperCase();
        return unused
            ? []
            : [{view: String(bank), label: `Bank ${name} (${holds}), &8000 to &BFFF`}];
    });
}

/**
 * The views of memory the Memory tab offers on `machine`, as {view, label}: the program's, then each sideways bank
 * with a ROM or anything but zeros in it, then on a Master ANDY and the main and shadow RAM.
 */
export function memoryViews(machine) {
    const views = [{view: ProgramView, label: "As the program sees it"}, ...bankViews(machine)];
    if (machine.model.isMaster)
        views.push(
            {view: AndyView, label: "ANDY, &8000 to &8FFF"},
            {view: MainView, label: "Main RAM, &3000 to &7FFF"},
            {view: ShadowView, label: "Shadow RAM (the screen in a shadow mode), &3000 to &7FFF"},
        );
    return views;
}

function whereOf(view) {
    switch (view) {
        case ProgramView:
            return undefined;
        case AndyView:
            return {bank: "andy"};
        case MainView:
        case ShadowView:
            return {shadow: view === ShadowView};
        default:
            return {bank: Number(view)};
    }
}

/** The bytes from `start` to `end` as `view` shows them, and outside the memory it covers as the program sees them. */
export const readRange = ({memory}, view, {start, end}) =>
    memory.peekRange(start, end - start + 1, whereOf(view));

/**
 * Whether the video is showing shadow RAM, which the program's view does not read, over some of `start` to `end`: the
 * mode's screen memory, from its base to &7FFF (MODE 7's 1K at &7C00 to the big modes' 20K at &3000).
 */
export const screenIsShadow = (machine, {start, end}) =>
    machine.model.isMaster &&
    machine.video.state().shadow &&
    start < ShadowEnd &&
    end >= screenMemory(machine).base;

/**
 * The text the clipboard gets for `bytes`: each as the character BBC BASIC shows it as, which for the bytes Owlet
 * cannot show as themselves is the one 256 higher (`owletChar`), including &0A, as it is data here.
 */
export const clipboardText = bytes =>
    Array.from(bytes, byte => owletChar(byte, {dataNewline: true})).join("");

function evaluateIn(what, text, context) {
    try {
        const value = evaluate(text, context);
        if (!Number.isFinite(value)) throw new ExpressionError("Not a finite number");
        return value;
    } catch (e) {
        if (e instanceof ExpressionError) throw new ExpressionError(`${what}: ${e.message}`);
        throw e;
    }
}

/** The address `first` gives with `context` (see evaluate), or an ExpressionError where it does not give one. */
export function resolveStart(first, context) {
    const start = evaluateIn("Start", first, context);
    if (start < 0 || start >= AddressSpace)
        throw new ExpressionError(`The start, ${hex(start)}, is not an address (&0000 to &FFFF)`);
    return start;
}

/**
 * The range {start, end} that `first`, and `second` as the last address or (with `byLength`) the length, give with
 * `context` (see evaluate). Throws an ExpressionError saying what is wrong where they do not give one inside memory.
 */
export function resolveRange({first, second, byLength}, context) {
    const start = resolveStart(first, context);
    const other = evaluateIn(byLength ? "Length" : "End", second, context);
    if (byLength && other < 1) throw new ExpressionError(`The length is ${other}`);
    const end = byLength ? start + other - 1 : other;
    if (end < start) throw new ExpressionError(`The end, ${hex(end)}, is before the start`);
    if (end >= AddressSpace) throw new ExpressionError(`The range runs past &FFFF, to ${hex(end)}`);
    return {start, end};
}
