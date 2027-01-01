// @vitest-environment node
import {programFile, programFromFile} from "../src/load-file";
import {createTokenisers} from "../src/tokeniser";
import {BasicIVDialect, ModelBDialect} from "../src/parser/dialect";
import Examples from "../src/examples.yaml";
import {beforeAll, describe, expect, it} from "vitest";

const bytes = text => Uint8Array.from(text, c => c.charCodeAt(0));
const load = text => programFromFile(new Blob([bytes(text)]), ModelBDialect);

describe("Loading a file", () => {
    let tokenisers;
    beforeAll(async () => (tokenisers = await createTokenisers()));

    it.each([
        ["b", ModelBDialect],
        ["master", BasicIVDialect],
    ])("lists a saved program so that it saves as the same bytes (%s)", async (name, dialect) => {
        const programs = [
            ...Examples.examples.filter(e => e.basic).map(e => e.basic),
            '10MODE7:PRINT"\u0081Red":GOTO10\n20DATA a,\u0184\n30\n40IFTIME>0THEN10ELSEPRINTERR OR1',
            '10PRINT"\u010a":DATA\u010a\n20REM\u010a',
        ];
        for (const program of programs) {
            const saved = tokenisers[name].tokenise(program);
            const {text, note} = await programFromFile(new Blob([bytes(saved)]), dialect);
            expect(tokenisers[name].tokenise(text)).toBe(saved);
            expect(note).toBeUndefined();
        }
    });

    it("reads the line numbers and keywords of a saved program", async () => {
        expect((await load('\r\x00\x0a\x0b \xf1 "HI"\r\x01\x00\x06 \xe0\r\xff')).text).toBe(
            '10 PRINT "HI"\n256 END',
        );
    });

    it("keeps a digit at the start of a line apart from its number", async () => {
        expect((await load("\r\x00\x0a\x051\r\xff")).text).toBe("10 1");
    });

    it("says what follows the end of a saved program", async () => {
        expect(await load("\r\xffjunk")).toEqual({
            text: "",
            note: expect.stringContaining("4 bytes"),
        });
    });

    it.each([
        ["Unix", "10 CLS\n20 END\n"],
        ["Windows", "10 CLS\r\n20 END\r\n"],
        ["BBC", "10 CLS\r20 END\r"],
        ["*SPOOL", "10 CLS\n\r20 END\n\r"],
    ])("reads text with %s line endings", async (_, text) => {
        expect((await load(text)).text).toBe("10 CLS\n20 END");
    });

    it("reads text that starts with a blank line ending in a return as text", async () => {
        expect((await load("\r\nCLS\r\n")).text).toBe("\nCLS");
    });

    it.each([
        ["no lines", ""],
        ["blank lines at the end", "CLS\n\n"],
        [
            "control codes, tokens and data newlines",
            '10 PRINT "\u0181\u010a\u010d"\n20 \u00f1 "hi"',
        ],
    ])("reads back what Save writes for a program with %s", async (_, text) => {
        const file = new Blob([programFile(text)]);
        expect((await programFromFile(file, ModelBDialect)).text).toBe(text);
    });

    it("reads UTF-8, and otherwise a Beeb's own bytes", async () => {
        const utf8 = new TextEncoder().encode('PRINT "\u0181"');
        expect((await programFromFile(new Blob([utf8]), ModelBDialect)).text).toBe(
            'PRINT "\u0181"',
        );
        expect((await load('PRINT "\x81"')).text).toBe('PRINT "\u0181"');
    });

    it.each([
        ["binary", "\x89PNG\0\0"],
        ["a cut-off saved program", "\r\x00\x0a\x20\xf1\0"],
        ["huge", "A".repeat(256 * 1024 + 1)],
    ])("refuses a file that is %s", async (_, text) => {
        await expect(load(text)).rejects.toThrow();
    });
});
