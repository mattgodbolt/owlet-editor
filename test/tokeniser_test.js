// @vitest-environment node
import {describe, expect, it} from "vitest";
import {findModel} from "jsbeeb";
import {
    firstLineBeyond,
    fitsBasicV,
    lineFits,
    tokeniseBasicII,
    tokeniserFor,
} from "../src/tokeniser";
import {BasicIIDialect, BasicIVDialect, ModelBDialect} from "../src/parser/dialect";
import {romBytes} from "../src/parser/lexer";
import {readLines, tokeniseLines} from "../src/parser/highlight";
import {LenientThanRom, RomTokens} from "./rom-tables";

const hex = text => [...text].map(c => c.charCodeAt(0).toString(16).padStart(2, "0")).join(" ");
// The bytes of a one-line program after its header (CR, line number, length) and before its end (CR, &FF).
const lineBytes = program => hex(program).split(" ").slice(4, -2).join(" ");
const bytesOf = (text, dialect) =>
    hex(String.fromCharCode(...romBytes(tokeniseLines([text], dialect)[0])));

describe("Tokeniser", () => {
    it("should choose the tokeniser of the machine's BASIC", () => {
        expect(lineBytes(tokeniserFor({isMaster: false}).tokenise("EDIT"))).toBe("45 44 49 54");
        expect(lineBytes(tokeniserFor({isMaster: true}).tokenise("EDIT"))).toBe("ce");
    });

    it("should tokenise each line as BASIC II does", () => {
        const wrong = RomTokens.filter(([text]) => !/^\d/.test(text))
            .map(([text, recorded]) => ({
                text,
                recorded,
                ours: lineBytes(tokeniseBasicII(text)),
            }))
            .filter(({recorded, ours}) => ours !== recorded);
        expect(wrong.map(({text}) => text)).toEqual(
            RomTokens.map(([text]) => text).filter(text => LenientThanRom.includes(text)),
        );
    });

    it("should give BASIC II's own bytes for every recorded row, as the ROM does", () => {
        const wrong = RomTokens.filter(([text]) => !/^\d/.test(text))
            .map(([text, recorded]) => ({text, recorded, ours: bytesOf(text, BasicIIDialect)}))
            .filter(({recorded, ours}) => ours !== recorded);
        expect(wrong).toEqual([]);
    });

    it.each([
        ["ED.", "45 44 2e"],
        ["EDIT", "45 44 49 54"],
        ["COLOUR 1", "fb 20 31"],
    ])("should not read %s as a Master's keyword", (text, bytes) => {
        expect(lineBytes(tokeniseBasicII(text))).toBe(bytes);
    });

    it("should follow the Model B's BASIC next to a reader of the Master's", () => {
        expect(bytesOf("COLORS=7", BasicIVDialect)).toBe("fb 53 3d 37");
        expect(lineBytes(tokeniseBasicII("COLOR 1"))).toBe("fb 20 31");
        expect(lineBytes(tokeniseBasicII("COLORS=7"))).toBe("43 4f 4c 4f 52 53 3d 37");
        expect(bytesOf("COLORS=7", BasicIVDialect)).toBe("fb 53 3d 37");
    });

    it("should lay a program out as BASIC stores it", () => {
        expect(hex(tokeniseBasicII("10 REM a\n\n300 END"))).toBe(
            "0d 00 0a 08 20 f4 20 61 0d 00 14 04 0d 01 2c 06 20 e0 0d ff",
        );
        expect(() => tokeniseBasicII(`10 REM ${"x".repeat(300)}`)).toThrow(/> 251/);
    });

    it.each(["B", "Master"])(
        "should keep the blank lines inside a program, but not those at its end, on a %s",
        async machine => {
            const tokeniser = tokeniserFor(findModel(machine));
            const bare = number => `0d 00 ${number} 04`;
            expect(hex(tokeniser.tokenise("\n\nEND\n\n \n"))).toBe(
                `${bare("0a")} ${bare("14")} 0d 00 1e 05 e0 0d ff`,
            );
            expect(hex(tokeniser.tokenise("\n \n"))).toBe("0d ff");
        },
    );

    it.each(["B", "Master"])(
        "should refuse a program with a line numbered above 32767 on a %s",
        async machine => {
            const tokeniser = tokeniserFor(findModel(machine));
            const cases = [
                ["10 PRINT\n32767 END", null],
                ["10 PRINT\n32768 END\n20 END", 32768],
                ["10 PRINT\n32768", 32768],
                ["99999999999 END", 99999999999],
                // \xf1 is a PRINT token, which the Master's ROM is not given.
                ["32768 \xf1", 32768],
                [`${"\n".repeat(3275)}END\n\n`, null],
                [`${"\n".repeat(3276)}END`, 32770],
                [`${"\n".repeat(3277)}10 END`, 32770],
            ];
            for (const [text, tooHigh] of cases) {
                const tokenise = () => tokeniser.tokenise(text);
                if (tooHigh === null) expect(tokenise).not.toThrow();
                else expect(tokenise).toThrow(`Line number ${tooHigh} is above 32767`);
            }
        },
    );

    it.each([
        ["10 END\n32768 END", true],
        ["10 END\n65279 END", true],
        ["10 END\n65280 END", false],
        ["10 END\n\n65280 END", false],
        // Archimedes Live renumbers a program with a line that has no number.
        ["PRINT\n65280 END", true],
        ["", true],
    ])("should say whether BASIC V can have the line numbers of %j", (text, fits) => {
        expect(fitsBasicV(text)).toBe(fits);
    });

    it("should count the lines of a program Archimedes Live renumbers, but not the blank ones", () => {
        const program = lines => `${"P.\n\n".repeat(lines - 1)}10 END`;
        expect(fitsBasicV(program(6527))).toBe(true);
        expect(fitsBasicV(program(6528))).toBe(false);
    });

    it("should find the line that the room for the program runs out at", () => {
        // Lines of 7, 5 and 6 bytes, then 2 for the end of the program.
        const program = tokeniseBasicII('P."a\nEND\nREMx');
        expect(program.length).toBe(7 + 5 + 6 + 2);
        for (const [room, line] of [
            [0, 1],
            [6, 1],
            [7, 2],
            [12, 3],
            [19, 3],
        ])
            expect(firstLineBeyond(program, room), `${room} bytes`).toBe(line);
    });

    it("should judge whether a line fits by its length, not its number", () => {
        const tokeniser = {tokenise: tokeniseBasicII};
        const longest = "x".repeat(251);
        for (const number of ["", "10", "40000", " 40000"]) {
            expect(lineFits(tokeniser, `${number}${longest}`)).toBe(true);
            expect(lineFits(tokeniser, `${number}${longest}x`)).toBe(false);
        }
    });
});

// COLOR, the US spelling of COLOUR, is read as it on the Model B where it starts a statement, is followed by an expression
// and then the end of the statement, and could not be a variable; BASIC II's ROM says Mistake to it
// (docs/rom-deviations.md).
describe("COLOR on a Model B", () => {
    // The text, and the text as if the COLOR that is COLOUR were written so.
    it.each([
        ["COLOR 7", "COLOUR 7"],
        ["COLOR7", "COLOUR7"],
        ["COLOR X", "COLOUR X"],
        ["COLOR7.5", "COLOUR7.5"],
        ["COLOR(1)", "COLOUR(1)"],
        ["COLOR?1", "COLOUR?1"],
        ["COLOR 7:COLOR 1", "COLOUR 7:COLOUR 1"],
        ["IFC%COLORC%ELSECOLORD%:NEXT", "IFC%COLOURC%ELSECOLOURD%:NEXT"],
        ["X=1:REP.COLORX:P.;X:X=X+1:U.X>7", "X=1:REP.COLOURX:P.;X:X=X+1:U.X>7"],
        ["ONERRORCOLOR7:GOTO1000", "ONERRORCOLOUR7:GOTO1000"],
        ["LETCOLOR=3:COLORCOLOR", "LETCOLOR=3:COLOURCOLOR"],
        ["IFX THEN COLOR 1 ELSE COLOR 2", "IFX THEN COLOUR 1 ELSE COLOUR 2"],
        ["  COLOR 7", "  COLOUR 7"],
    ])("should tokenise %s as %s", (text, written) => {
        expect(bytesOf(text, ModelBDialect)).toBe(bytesOf(written, BasicIIDialect));
    });

    // The text is what BASIC II's ROM makes of it, the characters as they are.
    it.each([
        "COLORS=7",
        "LETCOLOR=3",
        "COLOR=7",
        "COLOR(1)=7",
        "COLOR?1=7",
        "COLOR",
        "COLOR 1,2",
        "COLOR 1 2",
        "COLOR 7=",
        "PRINT COLOR",
        "X=COLOR",
        "X=1:Y=COLOR 1",
        "color 7",
        "GCOLOR 1",
        "EDITED=FALSE",
        "REM COLOR 7",
        'PRINT "COLOR 7"',
        "DATA COLOR 7",
        "*COLOR 7",
        "[OPT0:\\ COLOR 7",
        'X$="COLOR":COLORS=1',
    ])("should leave %s as the ROM tokenises it", text => {
        expect(bytesOf(text, ModelBDialect)).toBe(bytesOf(text, BasicIIDialect));
    });

    it("should run the same decision as the highlighter on a program, line by line", () => {
        const program = '10 COLOR 1\n20 COLORS=7\n30 PRINT "OK"';
        expect(hex(tokeniseBasicII(program))).toBe(
            hex(tokeniseBasicII('10 COLOUR 1\n20 COLORS=7\n30 PRINT "OK"')),
        );
    });
});

// The stored program's lines as the hex of their tokens, after each header (CR, line number, length) and the space
// after the line number.
function storedLines(program) {
    const lines = [];
    for (let at = 0; program.charCodeAt(at + 1) !== 0xff; at += program.charCodeAt(at + 3)) {
        const length = program.charCodeAt(at + 3);
        lines.push(hex(program.slice(at + 4, at + length)).replace(/^20 /, ""));
    }
    return lines;
}
const rom = text => RomTokens.find(([row]) => row === text)[1];
const colour = "fb 20 31";

// BASIC II's ROM tokenises each line on its own, so inside an assembler block COLOR is the characters that are there;
// Owlet's own reading of COLOR as COLOUR is not taken where the highlighter has a block open, as it is not a statement.
describe("COLOR in an assembler block on a Model B", () => {
    it("should read COLOR as COLOUR outside a block", () => {
        expect(storedLines(tokeniseBasicII("10 COLOR 1\n20 [OPT0:]\n30 COLOR 1"))).toEqual([
            colour,
            hex("[OPT0:]"),
            colour,
        ]);
    });

    it("should leave COLOR as the ROM tokenises it on a line in the middle of a block", () => {
        expect(storedLines(tokeniseBasicII("10 [\n20 COLOR 1\n30 ]\n40 COLOR 1"))).toEqual([
            hex("["),
            rom("COLOR 1"),
            rom("]"),
            colour,
        ]);
    });

    it("should read a block that is opened and closed on one line as closed for the next", () => {
        expect(storedLines(tokeniseBasicII("10 [OPT0:LDA #1:]\n20 COLOR 1"))[1]).toBe(colour);
        expect(storedLines(tokeniseBasicII("10 [OPT0:COLOR 1:]"))).toEqual([
            rom("[OPT0:COLOR 1:]"),
        ]);
    });

    it("should take COLOR after the ] that closes a block on the same line", () => {
        expect(storedLines(tokeniseBasicII("10 [OPT0:]:COLOR 1"))[0]).toMatch(/3a fb 20 31$/);
    });

    it("should leave COLOR as it is in a block that is never closed", () => {
        expect(storedLines(tokeniseBasicII("10 [\n20 COLOR 1\n30 COLOR 2")).slice(1)).toEqual([
            rom("COLOR 1"),
            hex("COLOR 2"),
        ]);
    });

    it("should carry the block past blank lines and lines of its own", () => {
        expect(storedLines(tokeniseBasicII("10 [\n\n20 .l COLOR 1\n30 COLOR 1\n40 ]"))[3]).toBe(
            rom("COLOR 1"),
        );
    });

    // What the highlighter decides for each line (a COLOR it reads as the keyword) and what the tokeniser writes (a
    // COLOUR token) are the same, for programs that have no COLOUR of their own.
    it.each([
        "10 COLOR 1\n20 PRINT 1",
        "10 [\n20 COLOR 1\n30 ]\n40 COLOR 2",
        "10 [OPT0:LDA #1:]\n20 COLOR 1",
        "10 [OPT0:]:COLOR 1",
        "10 [COLOR 1\n20 COLOR 2:COLOR 3\n30 ]:COLOR 4",
        "10 [\n20 COLOR 1\n30 COLOR 2",
        "10 [\n\n20 COLOR 1\n30 ]\n\n40 COLOR 1",
        '10 [\n20 \\ COLOR 1\n30 .COLOR\n40 EQUS "COLOR 1"\n50 ]\n60 COLOR 1',
        "10 FOR O%=0 TO 3 STEP 3\n20 P%=&2000\n30 [OPT O%\n40 COLOR 1\n50 LDA #1\n60 ]\n70 NEXT\n80 COLOR 2",
        "10 [:]\n20 [\n30 COLOR 1\n40 ]\n50 IFX THEN COLOR 1 ELSE COLOR 2",
        '10 REM [\n20 COLOR 1\n30 PRINT "["\n40 COLOR 2',
    ])("should decide each COLOR of %j as the highlighter does", program => {
        const read = readLines(program, ModelBDialect).filter(({lexer}) => lexer.text);
        const highlighted = read.map(
            ({tokens}) => tokens.filter(t => t.kw?.keyword === "COLOR").length,
        );
        const written = storedLines(tokeniseBasicII(program))
            .filter(bytes => bytes)
            .map(bytes => bytes.split(" ").filter(byte => byte === "fb").length);
        expect(written).toEqual(highlighted);
    });
});
