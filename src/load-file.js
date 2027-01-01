import {owletChar, owletText} from "./tokens.js";
import {detokenise} from "./detokenise.js";

// Far more than any machine here can hold, but not enough to hang the editor.
const MaxFileBytes = 256 * 1024;
const Return = 0x0d;
const EndOfProgram = 0xff;
const LineHeaderBytes = 4;

/**
 * The lines of a program as SAVE writes it (&0D, two bytes of line number, the line's length, its text, and at the end
 * &0D &FF), and how many bytes follow its end. Null if `bytes` is not one.
 */
function tokenisedProgram(bytes) {
    const lines = [];
    let at = 0;
    while (bytes[at] === Return) {
        if (bytes[at + 1] === EndOfProgram) return {lines, extra: bytes.length - at - 2};
        const length = bytes[at + 3];
        if (!(length >= LineHeaderBytes)) break;
        lines.push({
            number: (bytes[at + 1] << 8) | bytes[at + 2],
            body: bytes.subarray(at + LineHeaderBytes, at + length),
        });
        at += length;
    }
    return null;
}

function listing({number, body}, dialect) {
    // A line can hold &0A, which must not end it here.
    const text = Array.from(body, byte => owletChar(byte, {dataNewline: true})).join("");
    const code = detokenise(text, dialect);
    // A digit here would be read as more of the line number.
    return /^[0-9]/.test(code) ? `${number} ${code}` : `${number}${code}`;
}

function textProgram(bytes) {
    if (bytes.includes(0)) throw new Error("it is not a BASIC program");
    let text;
    try {
        text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    } catch (e) {
        // A Beeb's own bytes, such as teletext codes in a spooled listing.
        text = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
    }
    // *SPOOL ends its lines with a line feed then a return.
    text = text.replace(/\r\n|\n\r|\r/g, "\n").replace(/\n$/, "");
    return owletText(text).replace(/[\u201c\u201d]/g, '"');
}

/** The editor's text for the file's bytes, tokenised or plain, and a note of anything in the file that was left out. */
export async function programFromFile(file, dialect) {
    // Before reading it, which for a big enough file would take the tab down.
    if (file.size > MaxFileBytes) throw new Error("it is too big to be a BASIC program");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const tokenised = tokenisedProgram(bytes);
    if (!tokenised) return {text: textProgram(bytes)};
    const {lines, extra} = tokenised;
    return {
        text: lines.map(line => listing(line, dialect)).join("\n"),
        note: extra
            ? `Loaded the BASIC only: ${extra} bytes after the end of the program were left out.`
            : undefined,
    };
}

/** What Save writes for the editor's text: its last line is ended, as `programFromFile` expects. */
export const programFile = text => `${text}\n`;

const carriesFiles = event => event.dataTransfer?.types.includes("Files");

/** Calls `onFile` with a file dropped anywhere on the page, which the browser would otherwise open instead. */
export function acceptDroppedFiles(onFile) {
    // Captured, so that the editor does not also take the drop.
    const take = (type, handle) =>
        window.addEventListener(
            type,
            event => {
                if (!carriesFiles(event)) return;
                event.preventDefault();
                event.stopPropagation();
                handle?.(event);
            },
            true,
        );
    take("dragenter");
    take("dragover", event => (event.dataTransfer.dropEffect = "copy"));
    take("drop", event => {
        const [file] = event.dataTransfer.files;
        if (file) onFile(file);
    });
}
