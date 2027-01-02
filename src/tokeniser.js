import {BasicIVDialect, ModelBDialect} from "./parser/dialect";
import {romBytes} from "./parser/lexer";
import {tokeniseLines} from "./parser/highlight";

/** The highest line number BASIC can have. */
export const MaxLineNumber = 32767;
// The Archimedes' BASIC V takes only a line number whose top byte is &FF for the end of the program.
const MaxBasicVLineNumber = 0xfeff;
const MaxTokenisedLength = 251;
// What is in place of the high byte of a line number after the last line.
const ProgramEnd = 0xff;
/** The step between the numbers the tokenisers give lines that have none, each the line's place in the text times it. */
export const ImplicitLineNumberStep = 10;

/** How many of the lines are the program's: all of them, blank ones included, up to the last that is not blank. */
export const programLineCount = lines => lines.findLastIndex(line => line.trim() !== "") + 1;

// The text with each blank line of the program given its number, or a tokeniser would leave it out. Throws if a line's
// number is above MaxLineNumber, as BASIC would take that line for the end of the program.
function numberBlankLines(text) {
    const lines = text.split("\n");
    return lines
        .slice(0, programLineCount(lines))
        .map((line, i) => {
            const own = line.match(/^[0-9]+/);
            const number = own ? parseInt(own[0]) : ImplicitLineNumberStep * (i + 1);
            if (number > MaxLineNumber)
                throw new Error(`Line number ${number} is above ${MaxLineNumber}`);
            return line.trim() ? line : `${number}`;
        })
        .join("\n");
}

function tokeniseAs(text, dialect) {
    let result = "";
    const lines = numberBlankLines(text)
        .split("\n")
        .map(line => line.match(/^([0-9]+)?(.*)/));
    const lineTokens = tokeniseLines(
        lines.map(([, , rest]) => rest),
        dialect,
    );
    lines.forEach(([line, number], i) => {
        if (!line) return;
        const lineNumber = number ? parseInt(number) : ImplicitLineNumberStep * (i + 1);
        const tokens = String.fromCharCode(...romBytes(lineTokens[i]));
        if (tokens.length > MaxTokenisedLength)
            throw new Error(
                `Line ${lineNumber} tokenised length ${tokens.length} > ${MaxTokenisedLength} bytes`,
            );
        result += `\r${String.fromCharCode(lineNumber >>> 8, lineNumber & 0xff, tokens.length + 4)}${tokens}`;
    });
    return `${result}\r\xff`;
}

// The parser's lexer, which lexfuzz checks against each machine's own ROM, and the highlighter's reading of COLOR.
export const tokeniseBasicII = text => tokeniseAs(text, ModelBDialect);
const tokeniseBasicIV = text => tokeniseAs(text, BasicIVDialect);

/** Whether a line on its own is short enough to tokenise, whatever its line number. */
export function lineFits(tokeniser, line) {
    try {
        tokeniser.tokenise(line.replace(/^\s*[0-9]*/, ""));
        return true;
    } catch (e) {
        return false;
    }
}

/**
 * Whether BASIC V can have the line numbers Archimedes Live gives the program: its own if every line has one, blank
 * lines aside, or else 10, 20, 30 and so on.
 */
export function fitsBasicV(text) {
    const lines = text.split("\n").filter(line => line.trim());
    const own = lines.map(line => parseInt(line.match(/^[0-9]+/)?.[0]));
    const numbers = own.some(isNaN) ? lines.map((_, i) => ImplicitLineNumberStep * (i + 1)) : own;
    return numbers.every(number => number <= MaxBasicVLineNumber);
}

/** The tokeniser of the BASIC that the model runs. */
export const tokeniserFor = model => ({
    tokenise: model.isMaster ? tokeniseBasicIV : tokeniseBasicII,
});

/**
 * Which line of the tokenised program, counting from 1, is the first that does not end within its first `room` bytes;
 * the last where only the program's end marker does not.
 */
export function firstLineBeyond(tokenised, room) {
    let line = 0;
    let end = 0;
    while (end <= room && tokenised.charCodeAt(end + 1) !== ProgramEnd) {
        end += tokenised.charCodeAt(end + 3);
        ++line;
    }
    return line;
}
