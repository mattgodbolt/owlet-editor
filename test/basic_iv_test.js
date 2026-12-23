import {afterEach, beforeEach, describe, expect, it} from "vitest";
import assert from "assert";
import {editor} from "monaco-editor/editor/editor.api";
import {getSyntaxMarkers, getWarnings, registerBbcBasicLanguage} from "../src/bbcbasic";
import {completionContext} from "../src/completions";
import {BasicIIDialect, BasicIVDialect, ModelBDialect} from "../src/parser/dialect";
import {highlightLine, programProblems, readLines} from "../src/parser/highlight";
import {lexLine, romBytes} from "../src/parser/lexer";
import {
    MasterTokens,
    MasterVerdicts,
    masterVerdicts,
    verdicts,
    wrongMessages,
    wrongRows,
} from "./rom-tables";

const hex = bytes => bytes.map(b => b.toString(16).padStart(2, "0")).join(" ");
// Whether the recogniser says BASIC stops at the line, or would if the line ended there.
const stops = (text, dialect) =>
    programProblems(readLines(text, dialect)).some(problem => !problem.stricter);

// Lines BASIC IV runs that are marked on purpose (see docs/rom-deviations.md): what follows a complete instruction is
// ignored, an operand that BASIC reads as the accumulator and ignores the rest of, and an ELSE that no IF is waiting
// for.
const StricterThanRom = [
    "[OPT0:STAPAGE:]",
    "[OPT0:LDAGET:]",
    "[OPT0:ASLTOP,X:]",
    "[OPT0:LDATIME:]",
    "[OPT0:ADCLEN:]",
    "[OPT0:LDAPAGE+1:]",
    "[OPT0:STAPAGE,X:]",
    "[OPT0:LDAPAGE,Y:]",
    "[OPT0:LDAGET$:]",
    "[OPT0:LDAHIMEM:]",
    "[OPT0:LDAFNa:]",
    "[OPT0:NOPPAGE:]",
    "[OPT0:LDAPAGE]",
    "[OPT0:LDAPI:]",
    "[OPT0:LDAPAGE ,X:]",
    "[OPT0:EQUBPAGE:]",
    "[OPT0:LDATOP:]",
    "[OPT0:LDATOP.:]",
    "[OPT0:LDAGETX:]",
    "[OPT0:LDATOPX:]",
    "[OPT0:LDATOP%:]",
    "[OPT0:LDATOP%+1:]",
    "[OPT0:LDAPAGE%:]",
    "[OPT0:LDAEND:]",
    "[OPT0:LDATOX:]",
    "[OPT0:LDAPRINT:]",
    "[OPT0:LDALEN%:]",
    "[OPT0:LDATOP$:]",
    "[OPT0:LDAERL:]",
    "[OPT0:LDARND:]",
    "[OPT0:ASL a%:]",
    "[OPT0:ASL A%/0:]",
    "[OPT0:ASL A$:]",
    "[OPT0:ASL A(1):]",
    "[OPT0:ASL A?1:]",
    "[OPT0:ASL A!1:]",
    "[OPT0:ASL A+1:]",
    "[OPT0:ASL a(1):]",
    "[OPT0:ASL A,X:]",
    "[OPT0:ASL A AND 1:]",
    "[OPT0:ASL A +1:]",
    "[OPT0:ASL A hello:]",
    "[OPT0:ASL A+1 \\ note:]",
    "[OPT0:ASL A+1 hello:]",
    "[OPT0:ROR A%:]",
    "[OPT0:ASL a.:]",
    "[OPT0:ASL a%,X:]",
    "[OPT0:INC a%:]",
    "ON 2 PROC ELSE Y=1",
    "ON 2 PROC:X=1 ELSE Y=1",
    "ON 2 PROC,PROCp",
    "ON 2 PROC,PROCp,PROC ELSE END",
    "ON 4 PROC,PROCp,PROC ELSE END",
    "ON 2 PROC,PROCp ELSE PROC",
    "ON 1 PROCp,PROC",
    "ON 1 PROCp,PROC(",
    "ON 1 PROCp,PROC(1)",
    "X%=6ELSE7",
    "PRINT 1 ELSE PRINT 2",
    "A=1:B=2 ELSE C=3",
    "X%=6ELSE )",
    "IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3",
    "IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE )",
    "X=1:DEF PROC",
    "X=1:DEF FN",
    "IF 1 THEN DEF FN",
    "X=1:DEF PROCa",
    "X=1:DEF FNa=1",
    "X=1:DEFPROCa(Y):P.1",
    "X=1:DEFFNa(Y)=Y",
    "IF 1 THEN DEF PROCa",
    "IF 1 THEN DEF PROCa(Y):P.1 ELSE P.2",
    "IF 0 THEN X=1 ELSE DEF PROCa",
    "IF 0 THEN X=1 ELSE DEF FNa=1:P.1",
    "REPEAT DEF PROCa:UNTIL 1",
    "X=1:DEF X",
    "DEFFModd(x)=x MOD2",
    'DEF PROVtock:PRINT"Tock":E.',
    'DEFtick:P."Tick":E.',
    "DEFEATS=DEFEATS+1",
    "DEF ",
    "DEF",
    "DEF GOSUB30:RETURN",
    "DEF X",
    'DEF "x"',
    "DEF 1",
    "DEF F",
    "DEF P",
    "DEF PRO",
    "DEF.",
    "DEFEND",
    'DEFPRINT"hi"',
    "  DEFtick",
    "DEF REM x",
    "DEF DATA 1",
    "DEF ELSE P.1",
    "X=1:DEFtick",
    "IF 1 THEN DEF ELSE P.1",
    "IF 0 THEN P.1 ELSE DEF PROCa:P.1:P.2",
    "IF 0 THEN A=1 ELSE C=3:D=4 ELSE E=5",
    'IF0THENIF1PRINT"X"ELSEPRINT"Y"ELSEPRINT"UNREACHABLE"',
    'IF0ELSEELSEPRINT"UNREACHABLE"',
    'IF1ELSEELSEPRINT"UNREACHABLE"',
    "DIM P% 99:IF 0 THEN B=1 ELSE [NOP ELSE X=1",
    "DIM P% 99:IF 0 THEN B=1 ELSE [NOP:LDA #1 ELSE X=1:]",
    "[NOP ELSE X=1",
    "IF 1 THEN IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3",
    "IF 0 THEN IF 1 THEN PRINT 1 ELSE PRINT 2 ELSE )",
    "IF 0 THEN ON A GOTO 10,20 ELSE PRINT 3 ELSE PRINT 4",
    "ON 1 GOTO 10E1",
    "ON 1 GOTO 10 JUNK",
    "ON 1 GOTO 10+X",
    "ON 1 GOSUB 10E1",
    "ON 1 GOSUB 10 JUNK",
    "ON 1 PROCp JUNK",
    "ON 1 PROCp 5",
    "ON 1 PROCq(1)JUNK",
    "ON 1 PROCq(1) JUNK",
    "ON 2 PROCp,PROCp JUNK",
    "ON 5 PROCp,PROCp JUNK ELSE PRINT 1",
    "ON 2 PROCp,PROCq(1)JUNK",
    "ON 1 PROCp,,PROCq",
    "ON 1 PROCp,,PROCq ELSE PRINT",
    "ON 1 PROCp, ELSE PRINT",
    "ON 1 PROCp,PROCq,,",
    "ON 1 PROCp, ,PROCq",
    "ON 1 PROCp,,",
    "ON 3 PROCp, ELSE PRINT",
    "ON X PROCp,,PROCq",
    "ON X PROCp,,PROCq ELSE PRINT",
    "ON X% PROCp,,PROCq,PROCr,",
    "[OPT0:NOP;x:]",
    "[OPT0:NOP ;x:]",
    "[OPT0:BNE &70;x:]",
    "[OPT0:JMP &70 ;x:]",
    "[OPT0:EQUB 1;x:]",
    '[OPT0:EQUS "a";x:]',
    "[OPT0:ASL A;x:]",
    "[OPT0:LDA (&70),Y;x:]",
    "[OPT0:LDA #1;PRINT:]",
    "[OPT0:LDA #1;:NOP:]",
    "[OPT0:LDA #1;x",
    "[OPT0:LDA #1|x:]",
    "[OPT0:ADC (&70)+1:]",
    "[OPT0:AND (&70)+1:]",
    "[OPT0:CMP (&70)+1:]",
    "[OPT0:EOR (&70)+1:]",
    "[OPT0:LDA (&70)+1:]",
    "[OPT0:ORA (&70)+1:]",
    "[OPT0:SBC (&70)+1:]",
    "[OPT0:STA (&70)+1:]",
    "[OPT0:JMP (&70)+1:]",
    ...["(1)+(2,X)", "(1)+2", "(1)+(2)", "(1) LDA 2", "(1))+2", "(1)(2)", "(1)+(2,Y)"].map(
        o => `[OPT0:JMP ${o}:]`,
    ),
    "[OPT0:JMP (1)+(2,X)]",
    "[OPT0:LDA (&70),Ya:]",
    "[OPT0:LDA (&70),y,x:]",
    "[OPT0:INC A,X:]",
    "[OPT0:ST: &70:]",
    "[OPT0:ST:ply:]",
    "[OPT0:STAH.,X:]",
    ...["CPX", "CPY", "TRB", "TSB"].flatMap(m =>
        ["&70,X", "&70,x", "&1234,Y", "&1234,y", "(&70),Y", "(&70),y"].map(
            o => `[OPT0:${m} ${o}:]`,
        ),
    ),
    "[OPT0:TSB &70,Y:]",
];
// What BASIC II rejects and BASIC IV runs, each a row of both recorded tables.
const OnlyOnBasicIV = [
    "VDU 23,255,255|",
    "V.7|",
    "VDU 7|8",
    "VDU 7,8|",
    "VDU 7|:PRINT",
    "VDU 7|X",
    "VDU 7 |",
    "VDU 1 2|",
    "VDU 1|2|3|",
    "EXT#X=1",
    "EXT #X=1",
    "IF 1 THEN EXT#0=0",
    "COLOR 1",
    "COLOR1",
    "COLOR.",
    "COLOR 1:COLOR.",
    "ON 1 PROCp",
    "ON X PROCp,PROCq",
    "ON 1 PROCp ELSE PRINT",
    "ON 1 PROCp,",
    'TIME$="a"',
    'TIME$ ="a"',
    "X$=TIME$",
    'X$=TIME$+"a"',
    "PRINT TIME$",
    "PRINT TIME$;TIME$",
    "PRINT LEN TIME$",
    "[OPT0:BRA P%:]",
    "[OPT0:PHX:]",
    "[OPT0:PHY:]",
    "[OPT0:PLX:]",
    "[OPT0:PLY:]",
    "[OPT0:INA:]",
    "[OPT0:DEA:]",
    "[OPT0:STZ &70:]",
    "[OPT0:STZ &70,X:]",
    "[OPT0:STZ &1234:]",
    "[OPT0:STZ &70,x:]",
    "[OPT0:TRB &70:]",
    "[OPT0:TSB &1234:]",
    "[OPT0:BIT #1:]",
    "[OPT0:LDA (&70):]",
    "[OPT0:STA (&70):]",
    "[OPT0:LDA &70,x:]",
    "[OPT0:LDA &1234,y:]",
    "[OPT0:LDA (&70,x):]",
    "[OPT0:LDA (&70),y:]",
    "[OPT0:equb 1:]",
    "[OPT0:EQUb 1:]",
    "[OPT0:EQUw 1:]",
    "[OPT0:ORa 1:]",
];
// What both run, and what neither does.
const OnBothBasics = [
    "COLOUR.",
    "COLO.1",
    "[OPT0:LDA #1:]",
    "[OPT0:INC A:]",
    "[OPT0:ASL A:]",
    "[OPT0:LDA (&70,X):]",
    "[OPT0:LDA (&70),Y:]",
    "[OPT0:JMP (&1234):]",
    "[OPT0:LDX &1234,Y:]",
    "[OPT0:NOP:]",
];
const OnNeitherBasic = [
    "VDU|",
    "VDU 7;|",
    "VDU 7|;",
    "VDU 7||",
    "VDU 7,|",
    "VDU 7|,7",
    "PRINT 7|",
    "X=7|",
    'ERROR 5,"x"',
    "ERROR 5",
    "EXT X=0",
    "EXT=1",
    "EXT#",
    "COLOR",
    "COLOR 1,2",
    "ON 1 FNf",
    "ON 1 PROCq(",
    "TIME$=",
    "TIME$$",
    "[OPT0:LDX &70,x:]",
    "[OPT0:LDY &70,y:]",
    "[OPT0:STZ &1234,Y:]",
    "[OPT0:STZ #1:]",
    "[OPT0:BRA #1:]",
    "[OPT0:JMP (&1234,Y):]",
    "[OPT0:JMP (&1234,Xa):]",
    "[OPT0:LDA (&70),Z:]",
    "[OPT0:LDA (&70,Y):]",
    "[OPT0:LDA (&70:]",
    "[OPT0:LDA (&70,Xa):]",
    "[OPT0:EQUq 1:]",
    "[OPT0:RMB0 &70:]",
    "[OPT0:WAI:]",
    "[OPT0:BBR0 &70,P%:]",
];

describe("BASIC IV", () => {
    it("should tokenise each line as the Master's BASIC does", () => {
        const wrong = MasterTokens.flatMap(([text, recorded]) => {
            const ours = hex(romBytes(lexLine(text, BasicIVDialect)));
            return ours === recorded.replace(/( 20)+$/, "") ? [] : [{text, recorded, ours}];
        });
        assert.deepStrictEqual(wrong, []);
    });
    it("should mark an error in each line BASIC IV stops at with one, and none where it runs", () => {
        assert.deepStrictEqual(
            wrongRows(MasterVerdicts, {
                stricter: StricterThanRom,
                dialect: BasicIVDialect,
            }),
            [],
        );
    });
    it("should give the error BASIC IV gives, or none where it does not know it", () => {
        assert.deepStrictEqual(wrongMessages(MasterVerdicts, [], BasicIVDialect), []);
    });
    // TIME$ is a string on BASIC IV, so what is given a string or a number is marked, and TIME alone is a number (#331).
    it.each([
        ["X=CHR$ TIME$", ["TIME"]],
        ["X=ABS TIME$", ["TIME"]],
        ["X=1+TIME$", ["TIME"]],
        ["X=ASC TIME", ["TIME"]],
        ["X=ASC TIME$", []],
        ["X=LEN TIME$", []],
        ["X$=TIME$+A$", []],
        ["X=CHR$ TIME", ["="]],
        ["X$=CHR$ TIME", []],
        ["TIME$=1", ["="]],
        ["TIME$=A", ["="]],
        ['TIME$="x"', []],
        ["TIME$=A$", []],
        ["A$=TIME$", []],
        ["A=TIME$", ["="]],
        ["EXT#0=A$", ["="]],
        ["EXT#0=A", []],
    ])("should type %s: marks %j", (text, expected) => {
        const marked = programProblems(readLines(text, BasicIVDialect))
            .filter(problem => problem.stricter)
            .map(problem => text.slice(problem.start, problem.end));
        expect(marked).toEqual(expected);
    });
    // TIME at the end of the statement the cursor is in may become TIME$, so A$=TIME is red only once the cursor leaves it.
    it.each([
        ["A$=TIME", 7, false],
        ["A$=TIME", null, true],
        ["A$=TIME:X=1", 7, false],
        ["A$=TIME:X=1", 11, true],
        ["A$=TIME:X=1", 2, true],
        ["A$=TIME ", 8, false],
        ["A$=TIME+1", 9, true],
    ])("%s with the cursor at %s should be red: %s", (text, at, red) => {
        const line = highlightLine(text, BasicIVDialect, false, at);
        assert.strictEqual(
            line.tokens.some(token => token.type.startsWith("invalid")),
            red,
        );
        assert.strictEqual(line.endsAtCursor, !red && at !== null);
    });
    it("should wait for a $ after a lone name given to TIME$ while the cursor is at its end", () => {
        const red = at =>
            highlightLine("TIME$=B", BasicIVDialect, false, at).tokens.some(token =>
                token.type.startsWith("invalid"),
            );
        assert.strictEqual(red(7), false);
        assert.strictEqual(red(null), true);
    });
    it.each([["EDITED=FALSE"], ["EDIT 10"], ["A=1:ED."], ["IF A THEN EDIT"]])(
        "should say Syntax error at %j, where a program starts a statement with EDIT",
        text => {
            expect(getSyntaxMarkers(text, BasicIVDialect).map(m => m.message)).toEqual([
                expect.stringContaining("(BASIC: Syntax error)"),
            ]);
        },
    );
    describe.each([
        ["BASIC II", ModelBDialect],
        ["BASIC IV", BasicIVDialect],
    ])("a command or a name that starts with one, in a program on %s", (_, dialect) => {
        const Command = keyword =>
            `Command ${keyword} cannot be used in a program (BASIC: Syntax error)`;
        const NameLed = (name, keyword) =>
            `BASIC reads the start of ${name} as the command ${keyword}, which cannot be used in a program: rename the variable, for example _${name} or E${name}, or use lower case (${name.toLowerCase()}) (BASIC: Syntax error)`;
        // The columns the marker covers, which run to the end of the statement.
        it.each([
            ["LIST", 1, 5, Command("LIST")],
            ["LIST 1,2", 1, 9, Command("LIST")],
            ["  NEW", 3, 6, Command("NEW")],
            ["OLD", 1, 4, Command("OLD")],
            ["AUTO 100,5", 1, 11, Command("AUTO")],
            ["DELETE 1,2", 1, 11, Command("DELETE")],
            ["RENUMBER 100", 1, 13, Command("RENUMBER")],
            ['LOAD "X"', 1, 9, Command("LOAD")],
            ['SAVE "X"', 1, 9, Command("SAVE")],
            ["L.", 1, 3, Command("LIST")],
            ["LIS. 1", 1, 7, Command("LIST")],
            ["O.", 1, 3, Command("OLD")],
            ["A=1:LIST 1:PRINT", 5, 11, Command("LIST")],
            ["IF A THEN LIST", 11, 15, Command("LIST")],
            ["IF 0 THEN PRINT 1 ELSE NEW", 24, 27, Command("NEW")],
            ["REPEAT LIST", 8, 12, Command("LIST")],
            ["ON ERROR LIST:PRINT", 10, 14, Command("LIST")],
            ["LISTED=1", 1, 9, NameLed("LISTED", "LIST")],
            ["AUTOMATIC=1", 1, 12, NameLed("AUTOMATIC", "AUTO")],
            ["DELETED=1", 1, 10, NameLed("DELETED", "DELETE")],
            ["LOADING=1", 1, 10, NameLed("LOADING", "LOAD")],
            ["RENUMBERING=1", 1, 14, NameLed("RENUMBERING", "RENUMBER")],
            ["SAVED=1", 1, 8, NameLed("SAVED", "SAVE")],
            ["LIST%=1", 1, 8, NameLed("LIST%", "LIST")],
            ["LIST1=1", 1, 8, NameLed("LIST1", "LIST")],
            ['LISTX$="a"', 1, 11, NameLed("LISTX$", "LIST")],
            ["LISTED(1)=1", 1, 12, NameLed("LISTED", "LIST")],
            ["NEW%=1", 1, 7, NameLed("NEW%", "NEW")],
            ["A=1:AUTOMATIC=1", 5, 16, NameLed("AUTOMATIC", "AUTO")],
        ])("should mark %j from column %i to %i", (text, startColumn, endColumn, message) => {
            expect(
                getSyntaxMarkers(text, dialect).map(m => [m.startColumn, m.endColumn, m.message]),
            ).toEqual([[startColumn, endColumn, message]]);
        });
        it.each([["NEWER=1"], ["OLDER=1"]])(
            "should be red while %j is typed only where it is the bare NEW or OLD",
            full => {
                const red = Array.from({length: full.length}, (_, i) => i + 1)
                    .filter(length =>
                        highlightLine(full.slice(0, length), dialect, false, length).tokens.some(
                            token => token.type.includes("invalid"),
                        ),
                    )
                    .map(length => full.slice(0, length));
                expect(red).toEqual([full.slice(0, 3)]);
            },
        );
        it.each([
            ["NEWLY=1"],
            ["NEWER=1"],
            ["OLDER=1"],
            ["NEW1=1"],
            ["NEW_X=1"],
            ["listed=1"],
            ["List=1"],
            ["ELISTED=1"],
            ["_LISTED=1:PRINT _LISTED"],
            ["REM LISTED=1"],
            ['PRINT "LISTED=1"'],
            ["DATA LIST"],
            ["*LIST X"],
        ])("should not mark %j, which BASIC runs", text => {
            expect(getSyntaxMarkers(text, dialect)).toEqual([]);
        });
    });
    it("should word EDIT in a program as the other commands", () => {
        expect(getSyntaxMarkers("EDIT 10", BasicIVDialect).map(m => m.message)).toEqual([
            "Command EDIT cannot be used in a program (BASIC: Syntax error)",
        ]);
    });
    it("should not mark EDIT where BASIC IV does not stop at it", () => {
        expect(getSyntaxMarkers("edited=FALSE", BasicIVDialect)).toEqual([]);
        expect(getSyntaxMarkers("REM EDIT 10", BasicIVDialect)).toEqual([]);
        expect(getSyntaxMarkers("EDITED=FALSE", ModelBDialect)).toEqual([]);
    });
    it("should word a bad hexadecimal number as BASIC IV does", () => {
        const [{message}] = getSyntaxMarkers("X=&G", BasicIVDialect);
        expect(message).toMatch(/^Expected a hex digit .*\(BASIC: Bad Hex\)$/);
        expect(getSyntaxMarkers("X=&G", ModelBDialect)[0].message).toContain("Bad HEX");
    });
    it.each([
        ["ON 1 PRINT", false, "Expected GOTO or GOSUB here, not PRINT (BASIC: ON syntax)"],
        ["ON 1 PRINT", true, "Expected GOTO, GOSUB or PROC here, not PRINT (BASIC: ON syntax)"],
        ["ON 1 PROCp", false, "Expected GOTO or GOSUB here, not PROC (BASIC: ON syntax)"],
        ["ON 1 PROCp", true, null],
    ])("should name only what ON accepts: %j on BASIC IV %j", (text, basicIV, expected) => {
        const dialect = basicIV ? BasicIVDialect : ModelBDialect;
        expect(getSyntaxMarkers(text, dialect)[0]?.message ?? null).toBe(expected);
    });
});

describe("Each BASIC's own recorded rows", () => {
    it.each(OnlyOnBasicIV)("%j is red for BASIC II and runs on BASIC IV", text => {
        expect(verdicts.get(text)).not.toBe("ok");
        expect(masterVerdicts.get(text)).toBe("ok");
        expect(stops(text, BasicIIDialect)).toBe(true);
        expect(stops(text, BasicIVDialect)).toBe(false);
    });
    it.each(["[OPT0:JMP (&1234,X):]", "[OPT0:JMP (&1234,x):]"])(
        "%j is an Index error on BASIC II and runs on BASIC IV",
        text => {
            expect(verdicts.get(text)).toBe("Index");
            expect(masterVerdicts.get(text)).toBe("ok");
            expect(stops(text, ModelBDialect)).toBe(true);
            expect(stops(text, BasicIVDialect)).toBe(false);
        },
    );
    // A ( after JMP is indirect addressing: what follows the ) is ignored on both BASICs.
    it.each([
        ["[OPT0:JMP (1)+(2,X):]", "ok", "ok"],
        ["[OPT0:JMP (1)+2:]", "ok", "ok"],
        ["[OPT0:JMP (1) LDA 2:]", "ok", "ok"],
        ["[OPT0:JMP (1,X):]", "Index", "ok"],
        ["[OPT0:JMP (1)+(2,Y):]", "ok", "ok"],
        ["[OPT0:JMP (&1234,Y):]", "Index", "Index"],
        ["[OPT0:JMP (1:]", "Index", "Index"],
        ["[OPT0:JSR (1)+(2,X):]", "Missing )", "Missing )"],
    ])("%j is %s on BASIC II and %s on BASIC IV", (text, basicII, basicIV) => {
        expect(verdicts.get(text)).toBe(basicII);
        expect(masterVerdicts.get(text)).toBe(basicIV);
        const message = dialect =>
            programProblems(readLines(text, dialect)).find(problem => !problem.stricter)?.message;
        expect(stops(text, ModelBDialect)).toBe(basicII !== "ok");
        if (basicII !== "ok") expect(message(ModelBDialect)).toBe(basicII);
        expect(stops(text, BasicIVDialect)).toBe(basicIV !== "ok");
        if (basicIV !== "ok") expect(message(BasicIVDialect)).toBe(basicIV);
    });
    it.each(OnBothBasics)("%j runs on both", text => {
        expect(masterVerdicts.get(text)).toBe("ok");
        expect(stops(text, ModelBDialect)).toBe(false);
        expect(stops(text, BasicIVDialect)).toBe(false);
    });
    it.each(OnNeitherBasic)("%j stops both", text => {
        expect(verdicts.get(text) ?? masterVerdicts.get(text)).not.toBe("ok");
        expect(masterVerdicts.get(text)).not.toBe("ok");
        const marked = (text, dialect) =>
            stops(text, dialect) || getSyntaxMarkers(text, dialect).length > 0;
        expect(marked(text, ModelBDialect)).toBe(true);
        expect(marked(text, BasicIVDialect)).toBe(true);
    });
});

describe("The editor on the Master", () => {
    beforeEach(() => registerBbcBasicLanguage(ModelBDialect));
    afterEach(() => registerBbcBasicLanguage(ModelBDialect));

    // The colour of the character at the offset in the editor's own reading of the line.
    const colourAt = (text, offset) => {
        const model = editor.createModel(text, "BBCBASIC");
        try {
            model.tokenization.forceTokenization(1);
            const tokens = model.tokenization.getLineTokens(1);
            return tokens.getForeground(tokens.findTokenIndexAtOffset(offset));
        } finally {
            model.dispose();
        }
    };
    const redAt = (text, offset) => colourAt(text, offset) === colourAt(")", 0);

    it("should colour a line again when the machine changes", () => {
        expect(redAt("V.23,255,255|", 12)).toBe(true);
        expect(redAt("[BRA P%", 1)).toBe(true);
        registerBbcBasicLanguage(BasicIVDialect);
        expect(redAt("V.23,255,255|", 12)).toBe(false);
        expect(redAt("[BRA P%", 1)).toBe(false);
        registerBbcBasicLanguage(ModelBDialect);
        expect(redAt("V.23,255,255|", 12)).toBe(true);
    });
    it("should read COLOR as the keyword on the Master wherever it is, and on a Model B only where it is COLOUR", () => {
        const keyword = colourAt("COLOUR 1", 0);
        expect(colourAt("COLOR 1", 0)).toBe(keyword);
        expect(colourAt("COLORS=7", 0)).not.toBe(keyword);
        registerBbcBasicLanguage(BasicIVDialect);
        expect(colourAt("COLOR 1", 0)).toBe(keyword);
        expect(colourAt("COLORS=7", 0)).toBe(keyword);
    });
    it("should mark the lines BASIC IV stops at, not those BASIC II does", () => {
        const text = "V.7|\nVDU|";
        const lines = dialect =>
            getSyntaxMarkers(text, dialect).map(marker => marker.startLineNumber);
        expect(lines(ModelBDialect)).toEqual([1, 2]);
        expect(lines(BasicIVDialect)).toEqual([2]);
    });
    it("should warn about lower case keywords BASIC IV has", () => {
        expect(getWarnings("color 1", ModelBDialect)).toEqual([]);
        expect(getWarnings("color 1", BasicIVDialect).map(warning => warning.message)).toEqual([
            "BASIC keywords should be upper case, did you mean COLOR?",
        ]);
    });
    it("should offer the keywords BASIC IV has", () => {
        const offered = (text, dialect) => completionContext(text, dialect).labels;
        expect(offered("", ModelBDialect)).not.toContain("EXT");
        expect(offered("X=", ModelBDialect)).not.toContain("EDIT");
        expect(offered("", BasicIVDialect)).toContain("EXT");
        expect(offered("X=", BasicIVDialect)).toContain("EXT");
        expect(offered("", BasicIVDialect).concat(offered("X=", BasicIVDialect))).not.toContain(
            "EDIT",
        );
        expect(offered("ON X ", ModelBDialect)).not.toContain("PROC");
        expect(offered("ON X ", BasicIVDialect)).toContain("PROC");
    });
});
