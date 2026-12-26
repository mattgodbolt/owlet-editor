import {
    BasicIIDialect,
    BasicIVDialect,
    ModelBDialect,
    canStartStatement,
} from "../src/parser/dialect";
import {highlightLine, programProblems, readLines} from "../src/parser/highlight";
import {lexLine, romBytes} from "../src/parser/lexer";
import {
    BracketFunction,
    ChannelFunction,
    ExpectingRecogniser,
    ExpressionCount,
    NoArgument,
    OneArgument,
    Recogniser,
    TextKeyword,
} from "../src/parser/recogniser";
import {Flags} from "../src/tokens";
import {
    invalidSpans,
    LenientThanRom,
    RomTokens,
    RomVerdicts,
    masterVerdicts,
    verdicts,
    wrongMessages,
    wrongRows,
} from "./rom-tables";
import {describe, it} from "vitest";
import assert from "assert";

const hex = bytes => bytes.map(b => b.toString(16).padStart(2, "0")).join(" ");

// The rows of a recorded table on which the function's answer differs from the recorded one, with both answers.
const disagreements = (rows, answer) =>
    rows.flatMap(([text, recorded]) => {
        const ours = answer(text);
        return ours === recorded ? [] : [{text, recorded, ours}];
    });

describe("Lexer", () => {
    it("should tokenise each line as BASIC II does", () => {
        assert.deepStrictEqual(
            disagreements(RomTokens, text => hex(romBytes(lexLine(text, ModelBDialect)))),
            [],
        );
    });
});

// Lines BASIC II rejects that the recogniser does not mark: false-valids are measured, not gated (see
// docs/highlighting.md). A "(" after a space can belong to a FN or PROC call or not, depending on its DEF.
const KnownGaps = ["X=FNf (1)", "PROCp (1)"];

// Lines BASIC II runs that are marked on purpose (see docs/rom-deviations.md): anything but a comment after a complete
// assembler instruction, a character in a mnemonic that is not a letter but that BASIC reads as one, an operand that
// BASIC reads as the accumulator and ignores the rest of, and an ELSE that no IF is waiting for.
const StricterThanRom = [
    "P.1:ELSE",
    "PRINT X ELSE",
    "ELSE",
    "ELSE*HELP",
    "X%=6ELSE7",
    "PRINT 1 ELSE PRINT 2",
    "A=1:B=2 ELSE C=3",
    "X%=6ELSE )",
    "IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3",
    "IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE )",
    "IF 0 THEN A=1 ELSE C=3:D=4 ELSE E=5",
    'IF0THENIF1PRINT"X"ELSEPRINT"Y"ELSEPRINT"UNREACHABLE"',
    'IF0ELSEELSEPRINT"UNREACHABLE"',
    'IF1ELSEELSEPRINT"UNREACHABLE"',
    "IF 1 THEN IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3",
    "IF 0 THEN IF 1 THEN PRINT 1 ELSE PRINT 2 ELSE )",
    "IF 0 THEN ON A GOTO 10,20 ELSE PRINT 3 ELSE PRINT 4",
    "ON 1 GOTO 10E1",
    "ON 1 GOTO 10 JUNK",
    "ON 1 GOTO 10+X",
    "ON 1 GOSUB 10E1",
    "ON 1 GOSUB 10 JUNK",
    "DIM P% 99:IF 0 THEN B=1 ELSE [NOP ELSE X=1",
    "DIM P% 99:IF 0 THEN B=1 ELSE [NOP:LDA #1 ELSE X=1:]",
    "[NOP ELSE X=1",
    "[OPT0:LDA #1 ; LOAD THE ACCUMULATOR:]",
    '[OPT0:LDA #1 ; "x:]',
    "[OPT0:LDA #1 ; ]:]",
    "[OPT0:EQUB 1 ; FOR:]",
    "[OPT0:LDA #1;x:]",
    "[OPT0:LDA 1,X;x:]",
    "[OPT0:ROR A ; Anagram of ROAR:]",
    "[OPT0:LDA #1 ;c:]",
    "[OPT0:NOP ; c: NOP:]",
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
    "[OPT0:JMP (&70)+1:]",
    ...["(1)+(2,X)", "(1)+2", "(1)+(2)", "(1) LDA 2", "(1))+2", "(1)(2)", "(1)+(2,Y)"].map(
        o => `[OPT0:JMP ${o}:]`,
    ),
    "[OPT0:JMP (1)+(2,X)]",
    "[OPT0:ASL AB:]",
    "[OPT0:ASL A%:]",
    "[OPT0:ASL A2:]",
    "[OPT0:ASL AB(1):]",
    "[OPT0:ASL A%/0:]",
    "[OPT0:ASL A$:]",
    "[OPT0:ASL A(1):]",
    "[OPT0:ASL A?1:]",
    "[OPT0:ASL A!1:]",
    "[OPT0:ASL A+1:]",
    "[OPT0:ASL A,X:]",
    "[OPT0:ASL A AND 1:]",
    "[OPT0:ASL A +1:]",
    "[OPT0:ASL A hello:]",
    "[OPT0:ASL A+1 \\ note:]",
    "[OPT0:ASL A+1 hello:]",
    "[OPT0:ROL A2:]",
    "[OPT0:ROR A%:]",
    "[OPT0:LSR AB:]",
    "[OPT0:LSR Aa:]",
    "[OPT0:ASL A_:]",
    "[OPT0:ASL a.:]",
    "[OPT0:ASL AX,X:]",
    "[OPT0:STƀ 9:]",
    "[OPT0:STƂ 9:]",
    "[OPT0:ČDA 9:]",
    "[OPT0:ƀDA 9:]",
    "[OPT0:ƂDA 9:]",
    "[OPT0:LĄA 9:]",
    "[OPT0:LƀA 9:]",
    "[OPT0:LƂA 9:]",
    "[OPT0:LƄA 9:]",
    "[OPT0:LDā 9:]",
    "[OPT0:LDƀ 9:]",
    "[OPT0:LDƂ 9:]",
    "[OPT0:ēTA 9:]",
    "[OPT0:ƀTA 9:]",
    "[OPT0:ƂTA 9:]",
    "[OPT0:SĔA 9:]",
    "[OPT0:SƀA 9:]",
    "[OPT0:SƂA 9:]",
    "[OPT0:SƄA 9:]",
    "[OPT0:STā 9:]",
    "[OPT0:ăPX 9:]",
    "[OPT0:ƀPX 9:]",
    "[OPT0:ƂPX 9:]",
    "[OPT0:CĐX 9:]",
    "[OPT0:CƀX 9:]",
    "[OPT0:CƂX 9:]",
    "[OPT0:CPĘ 9:]",
    "[OPT0:CPƀ 9:]",
    "[OPT0:CPƂ 9:]",
    "[OPT0:ĉNX:]",
    "[OPT0:IĎX:]",
    "[OPT0:IƀX:]",
    "[OPT0:IƂX:]",
    "[OPT0:INĘ:]",
    "[OPT0:ĔAX:]",
    "[OPT0:TāX:]",
    "[OPT0:TƀX:]",
    "[OPT0:TƂX:]",
    "[OPT0:TAĘ:]",
    "[OPT0:āND 9:]",
    "[OPT0:ƀND 9:]",
    "[OPT0:ƂND 9:]",
    "[OPT0:AĎD 9:]",
    "[OPT0:AƀD 9:]",
    "[OPT0:AƂD 9:]",
    "[OPT0:ANĄ 9:]",
    "[OPT0:ANƀ 9:]",
    "[OPT0:ANƂ 9:]",
    "[OPT0:ďPT0:]",
    "[OPT0:OĐT0:]",
    "[OPT0:OƀT0:]",
    "[OPT0:OƂT0:]",
    "[OPT0:OPĔ0:]",
    "[OPT0:OPƀ0:]",
    "[OPT0:OPƂ0:]",
    "[OPT0:ąQUB 9:]",
    "[OPT0:ƀQUB 9:]",
    "[OPT0:ƂQUB 9:]",
    "[OPT0:EđUB 9:]",
    "[OPT0:EƀUB 9:]",
    "[OPT0:EƂUB 9:]",
    "[OPT0:EQĕB 9:]",
    "[OPT0:EQƀB 9:]",
    "[OPT0:EQƂB 9:]",
    "[OPT0:STAH.,X:]",
    "[OPT0:STAPAGE:]",
    "[OPT0:LDAPAGE]",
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
    "[OPT0:CMPLOMEM:]",
    "[OPT0:LDAERL:]",
    "[OPT0:LDAHIMEM:]",
    "[OPT0:LDAPAGE ,X:]",
    "[OPT0:LDAPAGE+1:]",
    "[OPT0:LDAPAGE,Y:]",
    "[OPT0:LDAPI:]",
    "[OPT0:LDARND:]",
    "[OPT0:LDATOP:]",
    "[OPT0:INCTOP:]",
    "[OPT0:LDAGET:]",
    "[OPT0:ASLTOP,X:]",
    "[OPT0:LDATIME:]",
    "[OPT0:ADCLEN:]",
    "[OPT0:STAPAGE,X:]",
    "[OPT0:LDAGET$:]",
    "[OPT0:LDAFNa:]",
    "[OPT0:EQUBPAGE:]",
    "[OPT0:LDAUSR@%+GET:]",
    "[OPT0:LDAH.:]",
    "[OPT0:EQUBH.:]",
    "[OPT0:ORAH.:]",
    "[OPT0:JMPH.:]",
    "[OPT0:ASLH.:]",
    "[OPT0:LDAP.,X:]",
    "[OPT0:LDAPRINT 5:]",
    "[OPT0:staH.,x:]",
    "[OPT0:LDAGETX 5:]",
    "[OPT0:NOP PAGE:]",
    "[OPT0:INXH.:]",
    "[OPT0:NOPPAGE:]",
    "[OPT0:NOP PRINT:]",
    "[OPT0:LDA #1 FOR:]",
    "[OPT0:LDA #1 hello:]",
    "[OPT0:NOP 5:]",
    "[OPT0:NOP =1:]",
    '[OPT0:LDA #1 "x":]',
    "[OPT0:LDA #1 ,X:]",
    "[OPT0:LDA #1,x:]",
    "[OPT0:JSR &70,x:]",
    "[OPT0:EQUB 1 LDA 2:]",
    "[OPT0:BRK 1:]",
    "[OPT0:TAX X:]",
    "[OPT0:ROR A | Anagram of ROAR:]",
    "[OPT0:ROR A Anagram of ROAR:]",
    "[OPT0:BIT &70,X:]",
    "[OPT0:BIT &70,Y:]",
    "[OPT0:BIT (&70),Y:]",
    "[OPT0:CPX &70,X:]",
    "[OPT0:CPX &70,Y:]",
    "[OPT0:CPX (&70),Y:]",
    "DIM P% 99:[OPT0:STA &70,XX:]",
    "[STA &70,XX:]",
    "[STA &70,Xa:]",
    "[STA &70,X1:]",
    "[STA &70,Xfoo:]",
    "[STA &70,Y1:]",
    "[LDA (&70),YY:]",
    "[LDX &70,yy:]",
    "[LDY &70,Xx:]",
    "[ASL &70,XX:]",
    "[LDA (&70,X)X:]",
    "[. lab LDA #1]",
    "[NOP]:]",
    "[NOP]:NOP",
    "[LDA #1]:]",
    "[LDA #1]]",
    "[LDA #1]:NOP:]",
    "[LDA #1]:]:PRINT",
    "[OPT0:LDA #1]:tax=1",
    "[OPT0:NOP]:]:P%=P%+5",
    "[ST89:]",
    "[OPT0:ST89:]",
    "[OPT0:LDA 1:LD! 1:]",
    "[OPT0:LD89:]",
    "[OPT0:LD99:]",
    "[OPT0:LD89 &70:]",
    "[OPT0:LD!5:]",
    "[OPT0:ST!76:]",
    "[OPT0:LD90:]",
    "[OPT0:ST\u0001 9:]",
    "[OPT0:TA8:]",
    "[OPT0:IN9:]",
    "[OPT0:CP8 5:]",
    "[OPT0:CP9 5:]",
    "[OPT0:J-P &70:]",
    "[OPT0:3EC:]",
    "[OPT0:B2K:]",
    "[OPT0:O2A 5:]",
    "[OPT0:/RA 5:]",
    "[OPT0:EO2 5:]",
    "[OPT0:E/R 5:]",
    "[OPT0:AN$ 5:]",
    "[OPT0:!ND 5:]",
    "[OPT0:OP4 0:]",
    "[OPT0:O0T 0:]",
    // BASIC II reads no index after BIT, CPX and CPY, and nothing after the register of (&70),Y.
    "[OPT0:BIT &70,x:]",
    "[OPT0:BIT &1234,Y:]",
    "[OPT0:BIT &1234,y:]",
    "[OPT0:BIT (&70),y:]",
    "[OPT0:CPX &70,x:]",
    "[OPT0:CPX &1234,Y:]",
    "[OPT0:CPX &1234,y:]",
    "[OPT0:CPX (&70),y:]",
    "[OPT0:CPY &70,X:]",
    "[OPT0:CPY &70,x:]",
    "[OPT0:CPY &1234,Y:]",
    "[OPT0:CPY &1234,y:]",
    "[OPT0:CPY (&70),Y:]",
    "[OPT0:CPY (&70),y:]",
    "[OPT0:LDA (&70),Ya:]",
    // A DEF that does not start a line (#392).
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
];

const invalid = text => invalidSpans(text, BasicIIDialect);

// Lines where BASIC's error is not the one the recogniser gives for that kind of mistake: H.TO8 is not read as HIMEM.
const OtherWording = ["F.A=H.TO8^5:?A=42:N."];

describe("A raw token byte", () => {
    // The bot and BASIC keep the low eight bits of a character, so other programs pick other characters for a byte.
    it.each([
        ["EVAL", 0xa0],
        ["OPENUP", 0xad],
        ["PRINT", 0xf1],
        ["AND", 0x80],
    ])("%s is read from any character whose low eight bits are its byte", (keyword, byte) => {
        const chars = [byte, byte + 0x100, byte + 0x200, byte + 0x300].map(code =>
            String.fromCharCode(code),
        );
        const bytes = chars.map(char => romBytes(lexLine(`10 X=${char}`, ModelBDialect)));
        assert.deepStrictEqual(
            bytes.map(line => line.at(-1)),
            chars.map(() => byte),
        );
        for (const char of chars) {
            const token = lexLine(`10 ${char}`, ModelBDialect).find(
                token => token.kind === "keyword",
            );
            assert.strictEqual(token?.kw.keyword, keyword);
            assert.strictEqual(token.raw, true);
        }
    });
    // The ROM tokenises each of these pairs to the same bytes: every UTF-16 code unit is kept to its low eight bits.
    it.each([
        ['10 \u0141$="x"', '10 A$="x"'],
        ["10 A$=\u0122x\u0122", '10 A$="x"'],
        ["10 P\u0152INT 1", "10 PRINT 1"],
        ["10 PRINT\u01201", "10 PRINT 1"],
        ["10 PRINT \u0131\u0132", "10 PRINT 12"],
    ])("%j is %j", (alias, plain) => {
        assert.deepStrictEqual(
            romBytes(lexLine(alias, ModelBDialect)),
            romBytes(lexLine(plain, ModelBDialect)),
        );
        assert.deepStrictEqual(
            highlightLine(alias, ModelBDialect).tokens,
            highlightLine(plain, ModelBDialect).tokens,
        );
    });
    it("leaves a control byte alone, since U+010A is data and not a line break", () => {
        assert.strictEqual(
            lexLine('10 A$="\u010a"', ModelBDialect).find(token => token.kind === "string").closed,
            true,
        );
    });
});

describe("Recogniser", () => {
    it("should mark an error in each line BASIC II stops at with one, and none where it runs", () => {
        assert.deepStrictEqual(
            wrongRows(RomVerdicts, {
                stricter: StricterThanRom,
                gaps: KnownGaps,
                dialect: BasicIIDialect,
            }),
            [],
        );
    });
    it("should give the error BASIC II gives, or none where it does not know it", () => {
        assert.deepStrictEqual(wrongMessages(RomVerdicts, OtherWording, BasicIIDialect), []);
    });
    it("should not let errors inside nested reads use up the nesting limit", () => {
        const text = `[${"LDA #(:".repeat(70)}LDA #1:]`;
        const {tokens} = highlightLine(text, ModelBDialect);
        const marked = tokens.filter(token => token.type === "invalid");
        assert.strictEqual(marked.length, 70);
        assert.ok(marked.every(token => token.offset < text.lastIndexOf("LDA #1")));
    });
    it("should still miss the known gaps, which come out of the list when they are fixed", () => {
        for (const text of KnownGaps) {
            assert.notStrictEqual(verdicts.get(text), "ok", text);
            assert.ok(
                highlightLine(text, ModelBDialect).tokens.every(
                    token => !token.type.startsWith("invalid"),
                ),
                text,
            );
        }
    });
});

// The text of each run of tokens marked invalid.
const redRuns = text => {
    const runs = [];
    for (const [start, end] of invalid(text)) {
        if (runs.length && runs[runs.length - 1][1] === start) runs[runs.length - 1][1] = end;
        else runs.push([start, end]);
    }
    return runs.map(([start, end]) => text.slice(start, end));
};

// The text of each token marked invalid.
const red = text => invalid(text).map(([start, end]) => text.slice(start, end));

// Every prefix of each line, as typed a key at a time, and the prefixes that are red: only those that no ending can
// make valid, such as a number after a complete GOTO.
const Typed = [
    ["GOTO 20", []],
    ["FOR I=1 TO 10", []],
    ["FOR I=1 TO 10 STEP 2", []],
    ["IF A=1 THEN PRINT 2", []],
    ["PRINT (1+2)", []],
    // With no cursor to hold it back, a name given where a string is wanted is red until its $ is typed.
    ["A$=LEFT$(B$,3)", ["A$=LEFT$(B"]],
    ["REPEAT UNTIL X=1", []],
    ["10 GOSUB 100", []],
    // A DEF with no FN or PROC, or with no name, runs, so it is red on purpose until they are typed (the editor holds
    // that back at the cursor).
    ["DEF PROCfoo", ["DEF", "DEF ", "DEF P", "DEF PR", "DEF PRO", "DEF PROC"]],
    ['PRINT "HI"', []],
    ["X=1+2*3", []],
    ["X=1 AND 2", []],
    ["ON X GOTO 10", []],
    ["ENDPROC", []],
    ["[LDA (&70),Y", []],
    ["[EQUB 1", []],
    ["GOTO 20 30", ["GOTO 20 3", "GOTO 20 30"]],
    ["X=1 THEN", ["X=1 T", "X=1 TH", "X=1 THE", "X=1 THEN"]],
];

// BASIC does not nest IF: the first ELSE after an IF or ON belongs to it, so the next is one that none is waiting
// for. BASIC skips the rest of the line at it, which is red on purpose (docs/rom-deviations.md).
describe("ELSE that no IF is waiting for", () => {
    const strays = text =>
        programProblems(readLines(text, ModelBDialect))
            .filter(problem => problem.stricter)
            .map(({start, end}) => text.slice(start, end));

    it.each([
        "X%=6ELSE7",
        "A=1:B=2 ELSE C=3",
        "ELSE PRINT 1",
        "IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3",
        'IF0ELSEPRINT"X"ELSEPRINT"Y"',
        "IF 0 THEN A=1 ELSE C=3:D=4 ELSE E=5",
        "ON A GOTO 10,20 ELSE PRINT 3 ELSE PRINT 4",
        'IF0THENIF1PRINT"X"ELSEPRINT"Y"ELSEPRINT"UNREACHABLE"',
        "IF 1 THEN IF 0 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3",
        'IF0ELSEELSEPRINT"UNREACHABLE"',
        'IF1ELSEELSEPRINT"UNREACHABLE"',
        "IF 0 THEN PRINT 1 ELSE IF 1 THEN PRINT 2 ELSE PRINT 3 ELSE PRINT 4",
        "IF 0 THEN ON A GOTO 10,20 ELSE PRINT 3 ELSE PRINT 4",
    ])("%s should be red on the ELSE alone, and on nothing after it", text => {
        assert.deepStrictEqual(strays(text), ["ELSE"]);
        assert.deepStrictEqual(red(text), ["ELSE"]);
    });
    it.each([
        "IF A THEN B=1 ELSE C=2",
        "IF A THEN B=1:PRINT 2 ELSE C=2",
        "IF A THEN 10 ELSE 20",
        "IF A THEN PRINT 1 ELSE IF B THEN PRINT 2 ELSE PRINT 3",
        "IF A THEN B=1 ELSE C=2:IF D THEN E=1 ELSE F=2",
        "ON A GOTO 10,20 ELSE PRINT 3",
        "X=RND(1,2 ELSE )",
    ])("%s should have no ELSE marked", text => {
        assert.deepStrictEqual(strays(text), []);
    });
});

// BASIC jumps once it has a target and skips the others by their commas, so what follows a target up to the next comma
// is ignored: red on purpose, on its first token (docs/rom-deviations.md). A line number is a token of its own, so 5+5
// is line 5.
describe("Text BASIC ignores in an ON list", () => {
    const ignored = (text, dialect = ModelBDialect) =>
        programProblems(readLines(text, dialect))
            .filter(problem => problem.stricter && !problem.unfinished)
            .map(({start, end, code}) => [text.slice(start, end), code]);
    const SpaceBeforeElse = "space-before-keyword";
    const IgnoredInList = "ignored-in-on-list";

    it.each([
        ["ON X GOTO 20E1", [["E1"]]],
        ["ON X GOSUB 10 JUNK", [["JUNK"]]],
        ["ON X GOTO 5+5", [["+"]]],
        ["ON X GOTO 10,20E1,30 ELSE PRINT", [["E1"]]],
        ["ON X GOTO 10,A+1JUNK", [["JUNK"]]],
        ["ON X GOTO 10 JUNK ELSE PRINT", [["JUNK"]]],
        ["ON X GOTO 10 PRINT 1:PRINT 2", [["PRINT"]]],
        ["ON X GOTO 10 A B,20 C D", [["A"], ["C"]]],
        ['ON X GOTO 10 JUNK,"a,b",20 JUNK', [["JUNK"]]],
        ['ON X GOTO 10 "a,b" JUNK,20 JUNK', [['"a,b"']]],
        ["ONX%GOTO20E1,20,+.2E2JUNK,ERL+2E1 ELSE30", [["E1"], ["JUNK"]]],
        [
            "ONX%GOTO20E1,20,+.2E2JUNK,ERL+2E1ELSE30",
            [["E1"], ["JUNK"], ["ELSE30", SpaceBeforeElse]],
        ],
        ["ON X GOTO A+2E1ELSE30", [["ELSE30", SpaceBeforeElse]]],
        ["ON X GOTO 10E1ELSE30", [["E1ELSE30"]]],
    ])("%s should mark %j", (text, expected) => {
        assert.deepStrictEqual(
            ignored(text),
            expected.map(([token, code = IgnoredInList]) => [token, code]),
        );
        assert.deepStrictEqual(
            red(text),
            expected.map(([token]) => token),
        );
    });
    it.each([
        "ON X GOTO 10",
        "ON X GOTO 10,20 ELSE PRINT",
        "ON X GOTO 10 , 20 : PRINT",
        "ON X GOTO A+1,B*2",
        "ON X GOTO 10ELSE30",
        "ON X GOTO 10,A+2E1 ELSE30",
        'ON X GOTO "a,b",20 JUNK',
        'ON X GOTO 10,"a,b" JUNK,20 JUNK',
        "ON X GOTO 10,",
        "ON X GOTO 10,A$+",
        "ON X GOSUB 10,(1+",
    ])("%s should have nothing ignored", text => {
        assert.deepStrictEqual(ignored(text), []);
        assert.deepStrictEqual(red(text), []);
    });
    it("should say what BASIC does", () => {
        const [{message}] = programProblems(readLines("ON X GOTO 20E1", ModelBDialect));
        assert.strictEqual(
            message,
            "BASIC ignores everything after the line number here, up to the next comma (20E1 is line 20, not 200); probably a space or comma is missing",
        );
    });
    it("should leave ELSE30 unmarked as a name where an IF is not waiting for it", () => {
        assert.deepStrictEqual(
            programProblems(readLines("X=1E1ELSE30", ModelBDialect)).map(({code}) => code),
            [undefined],
        );
    });
    it.each([
        ["ON X PROCa JUNK", [["JUNK"]]],
        ["ON X PROCa(1)2,PROCb ELSE PRINT", [["2"]]],
        ["ON X PROCa,PROCb JUNK,PROCc", [["JUNK"]]],
        ["ON X PROCa,b JUNK", []],
        // BASIC IV reads a string as one item, so a comma inside it does not split the list (BASIC II's does).
        ['ON X GOTO 10 JUNK,"a,b",20 JUNK', [["JUNK"], ["JUNK"]]],
        ['ON X GOTO "a,b",20 JUNK', [["JUNK"]]],
        ['ON X GOTO 10 "a,b" JUNK,20 JUNK', [['"a,b"'], ["JUNK"]]],
        ["ON X PROCa,PROCb", []],
    ])("%s should mark %j on BASIC IV", (text, expected) => {
        assert.deepStrictEqual(
            ignored(text, BasicIVDialect),
            expected.map(([token]) => [token, IgnoredInList]),
        );
    });
});

// ON ERROR LOCAL is BASIC V. BASIC II and IV take LOCAL as the handler, so the first error loops forever (docs/rom-deviations.md).
describe("ON ERROR LOCAL", () => {
    const marked = (text, dialect) =>
        programProblems(readLines(text, dialect))
            .filter(problem => problem.stricter)
            .map(({start, end, message}) => [text.slice(start, end), message]);
    it.each([ModelBDialect, BasicIVDialect])("should mark the LOCAL alone, on %#", dialect => {
        for (const [text, local] of [
            ["ON ERROR LOCAL", "LOCAL"],
            ["ON ERROR LOCAL X,Y", "LOCAL"],
            ["ON ERROR LOC.:PRINT 1", "LOC."],
            ["ONERRORLOCAL", "LOCAL"],
            ["10 ON ERR. LOC.", "LOC."],
        ]) {
            const [[at, message], ...rest] = marked(text, dialect);
            assert.deepStrictEqual([at, rest], [local, []], text);
            assert.match(message, /^BASIC V accepts ON ERROR LOCAL.*loops forever/);
        }
    });
    // The handler stops at LOCAL, so what follows it is never read and must not be marked too.
    it.each([ModelBDialect, BasicIVDialect])(
        "should mark only the LOCAL, whatever follows it, on %#",
        dialect => {
            for (const text of [
                "ON ERROR LOCAL",
                "ON ERROR LOCAL PRINT 1",
                "ON ERROR LOCAL OFF",
                "ON ERROR LOCAL REPORT:END",
                'ON ERROR LOC. PRINT "A"',
                "ON ERROR LOCAL:PRINT 1",
            ]) {
                assert.strictEqual(programProblems(readLines(text, dialect)).length, 1, text);
            }
        },
    );
    it.each([
        "ON ERROR OFF",
        "ON ERROR PRINT 1",
        "ON ERROR GOTO 10",
        "LOCAL X",
        "DEF PROCp:LOCAL X:ENDPROC",
        "PRINT 1:ON ERROR OFF",
    ])("should not mark %s", text => {
        assert.deepStrictEqual(marked(text, ModelBDialect), []);
        assert.deepStrictEqual(marked(text, BasicIVDialect), []);
    });
});

describe("A line typed a key at a time", () => {
    it.each(Typed)(
        "%s should be red only where no ending could make it valid",
        (line, expected) => {
            const prefixes = [...line].map((_, i) => line.slice(0, i + 1));
            assert.deepStrictEqual(
                prefixes.filter(prefix => invalid(prefix).length),
                expected,
            );
        },
    );
});

// BASIC stops at the first token that cannot continue the statement and never reads the rest of it, up to the next
// colon, ELSE, or the ] that ends an assembler block: all of that is red, and it is what the marker covers.
describe("A statement BASIC stops at", () => {
    it.each([
        ["I am a badger", ["am a badger"]],
        ["X Y Z", ["Y Z"]],
        ["PRINT 1 2 3", []],
        ["GOTO 20 30:PRINT 5", ["30"]],
        ["GOTO 20 30 40:PRINT 5 6", ["30 40"]],
        ["PRINT 1: I am a badger:PRINT 2", ["am a badger"]],
        ["IF A=1 THEN PRINT ) ELSE PRINT 2", [")"]],
        ["IF A=1 THEN PRINT ) 1 ELSE PRINT 2 3", [") 1"]],
        ["PRINT (1 2 3):PRINT 4 5", ["2 3)"]],
        ['I am "a:b" badger:X Y', ['am "a:b" badger', "Y"]],
        ["X Y REM hi", ["Y"]],
        ["[LDA CLEAR 1 2:NOP:]", ["CLEAR 1 2"]],
        ["IF A THEN [LDA CLEAR 1 ELSE PRINT 2", ["CLEAR 1"]],
        ["IF A THEN B=1 ELSE [NOP ELSE X=1", ["ELSE"]],
    ])("%s should be red on %j", (text, expected) => {
        assert.deepStrictEqual(redRuns(text), expected);
        const {tokens} = highlightLine(text, ModelBDialect);
        assert.ok(tokens.every(token => !token.type.startsWith("invalid") || !token.bracket));
        const marked = programProblems(readLines(text, ModelBDialect)).filter(
            problem => !problem.unfinished,
        );
        assert.deepStrictEqual(
            marked.map(({start, end}) => text.slice(start, end)),
            expected,
        );
    });
    it("should read the next line as assembler after an ELSE in a block that follows the ELSE of an IF", () => {
        const text = "IF A THEN B=1 ELSE [NOP ELSE X=1\nLDA CLEAR 1 2:]";
        const problems = programProblems(readLines(text, ModelBDialect)).filter(
            problem => !problem.stricter,
        );
        assert.deepStrictEqual(
            problems.map(({line, start, end}) => [line, start, end]),
            [[2, 4, 13]],
        );
    });
    it("should leave the marker at the single [ of a block that is never closed", () => {
        const problems = programProblems(readLines("[NOP\nLDA CLEAR 1 2", ModelBDialect));
        assert.deepStrictEqual(
            problems.map(({line, start, end, unclosed}) => [line, start, end, unclosed]),
            [[1, 0, 1, true]],
        );
    });
});

describe("Text that is wrong, not unfinished", () => {
    it.each([
        ["GOTO 20 30", ["30"]],
        ["PRINT )", [")"]],
        ["PRINT A)", [")"]],
        ["PRINT I)", [")"]],
        ["A=1'", ["'"]],
        ["X=1+*", ["*"]],
        ["X=1 TH", ["TH"]],
        ["END 1", ["1"]],
        ["PRINT (1+2))", [")"]],
        ["A$=LEFT$(X$,1,", [","]],
        ["X=RND(1,", [","]],
        ["X=RND(1,:P.", [","]],
        ["A$=LEFT$(X$,1,:P.", [","]],
        ["GOTO:PRINT", ["GOTO"]],
        ["FOR I=1 TO:NEXT", ["TO"]],
        ["FOR I:PRINT I:NEXT", ["I"]],
        ["A=1:FOR I:NEXT", ["I"]],
        ["IF A THEN PRINT:FOR I:NEXT", ["I"]],
    ])("%s should be red", (text, expected) => {
        assert.deepStrictEqual(red(text), expected);
    });
});

// A line that ends where BASIC wants more has an empty span just after its last token, where the missing text goes. Any
// other unfinished text has a real range, as Monaco widens an empty range in the middle of a line to the word there.
// The text at each key of a line typed in front of `after`, with Monaco's auto-closing "(": a typed ")" goes over the
// one it inserted.
function keysTyped(typed, after = "") {
    let before = "";
    let closing = "";
    return [...typed].map(key => {
        if (key === ")" && closing.startsWith(")")) closing = closing.slice(1);
        else if (key === "(") closing = `)${closing}`;
        before += key;
        return before + closing + after;
    });
}

describe("A line typed in an editor that closes brackets", () => {
    it.each([["PRINT (1+2)*3"], ['PRINT TAB(1,2);"x"'], ["PROCbox(1,2)"], ["DIM a(10)"]])(
        "%s should be red on no key",
        typed => {
            assert.deepStrictEqual(
                keysTyped(typed).filter(text => invalid(text).length),
                [],
            );
        },
    );
    it("should be red only where the text so far is a Type mismatch", () => {
        assert.deepStrictEqual(
            keysTyped("PRINT LEFT$(A$,LEN(B$))").filter(text => invalid(text).length),
            ["PRINT LEFT$(A)", "PRINT LEFT$(A$,LEN(B))"],
        );
    });
    it("should be unfinished at the ) with the last argument missing, and red with one too many", () => {
        const [problem] = programProblems(readLines("A$=LEFT$(B$)", ModelBDialect));
        assert.deepStrictEqual(invalid("A$=LEFT$(B$)"), []);
        assert.strictEqual(problem.unfinished, true);
        assert.strictEqual("A$=LEFT$(B$)".slice(problem.start, problem.end), ")");
        assert.deepStrictEqual(red("A$=LEFT$(B$,1,2)"), [",2)"]);
    });
});

// COLOR, the US spelling, as the editor's Model B reads it: COLOUR where it starts a statement, is followed by an
// expression and then the end of the statement, and could not be a variable; BASIC II's ROM says Mistake to it.
describe("COLOR on the editor's Model B", () => {
    const redB = text => invalidSpans(text, ModelBDialect).map(([a, b]) => text.slice(a, b));
    const kinds = (text, dialect) =>
        readLines(text, dialect)[0]
            .tokens.filter(t => t.kind !== "white")
            .map(t => `${t.kind} ${t.text}`);

    it("should agree with every recorded row of BASIC II but the ones it is lenient on", () => {
        assert.deepStrictEqual(
            wrongRows(RomVerdicts, {
                stricter: StricterThanRom,
                gaps: KnownGaps,
                lenient: LenientThanRom,
                dialect: ModelBDialect,
            }),
            [],
        );
        assert.deepStrictEqual(wrongMessages(RomVerdicts, OtherWording, ModelBDialect), []);
    });
    it("should leave BASIC II's own dialect as the ROM reads COLOR", () => {
        assert.deepStrictEqual(red("COLOR 1"), ["1"]);
        assert.deepStrictEqual(kinds("COLOR 1", BasicIIDialect), ["name COLOR", "number 1"]);
    });
    it.each([
        "COLOR7",
        "COLOR 7",
        "COLOR X",
        "COLOR(1)",
        "COLORC%",
        "COLOR7:COLOR 1",
        "IFC%COLORC%ELSECOLORD%:NEXT",
        "X=1:REP.COLORX:P.;X:X=X+1:U.X>7",
        "ONERRORCOLOR7:GOTO1000",
        "LETCOLOR=3:COLORCOLOR",
        "IF X THEN COLOR 1 ELSE COLOR 2",
        "10 COLOR 1",
    ])("%s should be COLOUR where it starts a statement, and not red", text => {
        assert.deepStrictEqual(redB(text), []);
        assert.ok(readLines(text, ModelBDialect)[0].colors.length > 0, text);
        assert.ok(
            readLines(text, ModelBDialect)[0].tokens.some(
                t => t.kind === "keyword" && t.text === "COLOR",
            ),
            text,
        );
    });
    it.each([
        ["COLORS=7", ["name COLORS", "punct =", "number 7"]],
        ["COLOR=7", ["name COLOR", "punct =", "number 7"]],
        ["COLOR(1)=7", ["name COLOR", "punct (", "number 1", "punct )", "punct =", "number 7"]],
        ["COLOR?1=7", ["name COLOR", "punct ?", "number 1", "punct =", "number 7"]],
        ["LETCOLOR=3", ["keyword LET", "name COLOR", "punct =", "number 3"]],
        [
            "LETCOLOR=3:COLORCOLOR",
            [
                "keyword LET",
                "name COLOR",
                "punct =",
                "number 3",
                "punct :",
                "keyword COLOR",
                "name COLOR",
            ],
        ],
        ["X=COLOR", ["name X", "punct =", "name COLOR"]],
        ["PRINT COLOR 1", ["keyword PRINT", "name COLOR", "number 1"]],
        ["color 7", ["name color", "number 7"]],
        ["REM COLOR 7", ["keyword REM", "comment  COLOR 7"]],
        ["DATA COLOR 7", ["keyword DATA", "data  COLOR 7"]],
        ['PRINT "COLOR 7"', ["keyword PRINT", 'string "COLOR 7"']],
        ["COLOR 1,2", ["name COLOR", "number 1", "punct ,", "number 2"]],
        ["COLOR 7 7", ["name COLOR", "number 7", "number 7"]],
        ["EDITED=FALSE", ["name EDITED", "punct =", "keyword FALSE"]],
    ])("%s should keep COLOR as characters", (text, expected) => {
        assert.deepStrictEqual(kinds(text, ModelBDialect), expected);
    });
    it("should be red where BASIC II is, when COLOR is not COLOUR", () => {
        assert.deepStrictEqual(redB("COLOR 1,2"), ["1,2"]);
        assert.deepStrictEqual(redB("color 7"), ["7"]);
        assert.deepStrictEqual(redB("COLOR 7 7"), ["7 7"]);
        assert.deepStrictEqual(redB("X=COLOR 1"), ["1"]);
    });
    it("should stay a variable, not red, while it is typed", () => {
        const [problem] = programProblems(readLines("COLOR", ModelBDialect));
        assert.deepStrictEqual(redB("COLOR"), []);
        assert.strictEqual(problem.unfinished, true);
        assert.deepStrictEqual(kinds("COLOR", ModelBDialect), ["name COLOR"]);
    });
    it.each([
        "COLOR 7",
        "COLOR7",
        "COLORS=7",
        "IFC%COLORC%ELSECOLORD%:NEXT",
        "X=1:REP.COLORX:P.;X:X=X+1:U.X>7",
        "ONERRORCOLOR7:GOTO1000",
        "LETCOLOR=3:COLORCOLOR",
        "COLOR(1)=3",
        "COLOR X:COLOR Y",
    ])("%s should be red on no key when typed a key at a time", typed => {
        assert.deepStrictEqual(
            keysTyped(typed).filter(text => redB(text).length),
            [],
        );
    });
    it.each(["COL.7", "COLO.7", "COLOUR 7", "GCOL 0,1", "COLOURS=7"])(
        "should read %s as BASIC II does",
        text => {
            assert.deepStrictEqual(kinds(text, ModelBDialect), kinds(text, BasicIIDialect));
        },
    );
});

// Text typed in front of existing text is red where BASIC stops at a colon, ELSE or keyword that follows a statement
// still to be finished: no typing at the end of the line mends that.
describe("A line typed in front of existing text", () => {
    it.each([
        [
            "FOR I=1 TO 10",
            ":PRINT I:NEXT",
            [
                "F",
                "FO",
                "FOR",
                "FOR ",
                "FOR I",
                "FOR I=",
                "FOR I=1",
                "FOR I=1 ",
                "FOR I=1 T",
                "FOR I=1 TO",
                "FOR I=1 TO ",
            ],
        ],
        ["GOTO 100", ":REM x", ["G", "GO", "GOT", "GOTO", "GOTO "]],
        [
            "IF A=1 THEN ",
            " PRINT 2",
            ["I", "IF", "IF ", "IF A=", "IF A=1 T", "IF A=1 TH", "IF A=1 THE"],
        ],
        ["X=1+2", ":PRINT X", ["X", "X=", "X=1+"]],
    ])("%s typed before %j should be red only on %j", (typed, after, prefixes) => {
        const reds = keysTyped(typed, after)
            .map((text, i) => [text, typed.slice(0, i + 1)])
            .filter(([text]) => invalid(text).length)
            .map(([, prefix]) => prefix);
        assert.deepStrictEqual(reds, prefixes);
    });
});

describe("A keyword that is the start of a longer one", () => {
    it.each(["MOD", "IF A THEN MOD", "A=TO", "X=1:A=TO", "A=INKEY", "[OR"])(
        "%s should not be red while it could grow",
        text => {
            assert.deepStrictEqual(red(text), []);
        },
    );
    it.each([["MODX", ["MODX"]]])("%s should be red", (text, expected) => {
        assert.deepStrictEqual(red(text), expected);
    });
});

const AliasMessage = (char, letter) =>
    `BASIC reads ${char} as ${letter} here (it compares only part of each character); probably a typo`;
const PrefixMessage = (prefix, kind, char, word, tail, meant) =>
    `${prefix} is not an instruction: the ${kind} letter is missing. BASIC reads the ${char} as ${word[2]} (${word})${tail}; probably ${meant} was meant`;
const Address = ", so what follows is the address";

// BASIC compares only the low five bits of each character of a mnemonic (the ROM rows in test/rom/verdicts), so
// it reads a non-letter as a letter, which is marked on purpose. Where that is the third character, the two letters
// before it are marked, as they are not an instruction on their own (Olly Betts, #174).
describe("A character in a mnemonic that BASIC reads as a letter", () => {
    it.each([
        ["[LD89", "LD", PrefixMessage("LD", "register", "8", "LDX", Address, "LDA, LDX or LDY")],
        ["[ST89", "ST", PrefixMessage("ST", "register", "8", "STX", Address, "STA, STX or STY")],
        [
            "[OPT0:ST89:]",
            "ST",
            PrefixMessage("ST", "register", "8", "STX", Address, "STA, STX or STY"),
        ],
        [
            "[OPT0:ST!76:]",
            "ST",
            PrefixMessage("ST", "register", "!", "STA", Address, "STA, STX or STY"),
        ],
        [
            "[OPT0:LD90:]",
            "LD",
            PrefixMessage("LD", "register", "9", "LDY", Address, "LDA, LDX or LDY"),
        ],
        [
            "[OPT0:LD99:]",
            "LD",
            PrefixMessage("LD", "register", "9", "LDY", Address, "LDA, LDX or LDY"),
        ],
        ["[LD! 5", "LD", PrefixMessage("LD", "register", "!", "LDA", Address, "LDA, LDX or LDY")],
        ["[CP8 5", "CP", PrefixMessage("CP", "register", "8", "CPX", Address, "CPX or CPY")],
        ["[CP9 5", "CP", PrefixMessage("CP", "register", "9", "CPY", Address, "CPX or CPY")],
        ["[TA8", "TA", PrefixMessage("TA", "register", "8", "TAX", "", "TAX or TAY")],
        ["[IN9", "IN", PrefixMessage("IN", "last", "9", "INY", "", "INX, INY or INC")],
        [
            "[OP4 0",
            "OP",
            PrefixMessage("OP", "last", "4", "OPT", ", so what follows is the operand", "OPT"),
        ],
        ["[OPT0:AN$ 5:]", "AN", PrefixMessage("AN", "last", "$", "AND", Address, "AND")],
        ["[BE1 5", "BE", PrefixMessage("BE", "last", "1", "BEQ", Address, "BEQ")],
        [
            "[OPT0:ST\u0001 9:]",
            "ST",
            PrefixMessage("ST", "register", "\u0001", "STA", Address, "STA, STX or STY"),
        ],
    ])(
        "%s should be red on the letters before it, saying what is missing",
        (text, prefix, message) => {
            assert.deepStrictEqual(red(text), [prefix]);
            assert.deepStrictEqual(
                programProblems(readLines(text, ModelBDialect))
                    .filter(problem => problem.stricter)
                    .map(({start, end, message}) => [text.slice(start, end), message]),
                [[prefix, message]],
            );
        },
    );
    // With the character before the third there is no prefix to blame, so just that character is red.
    it.each([
        ["[J-P &70", [[2, 3, "-", "M"]]],
        ["[3EC", [[1, 2, "3", "S"]]],
        ["[/RA 5", [[1, 2, "/", "O"]]],
        ["[O2A 5", [[2, 3, "2", "R"]]],
        ["[OPT0:!ND 5:]", [[6, 7, "!", "A"]]],
        ["[OPT0:E/R 5:]", [[7, 8, "/", "O"]]],
        ["[OPT0:B2K:]", [[7, 8, "2", "R"]]],
    ])("%s should be red on the character, with what BASIC reads it as", (text, expected) => {
        assert.deepStrictEqual(
            programProblems(readLines(text, ModelBDialect))
                .filter(problem => problem.stricter)
                .map(({start, end, message}) => [start, end, message]),
            expected.map(([start, end, char, letter]) => [start, end, AliasMessage(char, letter)]),
        );
        assert.deepStrictEqual(
            red(text),
            expected.map(([start, end]) => text.slice(start, end)),
        );
    });
    // BASIC takes an AND, EOR or OR token among the first three characters as the mnemonic and drops what is before it.
    it.each([
        ["[OPT0:ST\u0180 9:]", "ST"],
        ["[OPT0:LD\u0182 9:]", "LD"],
        ["[OPT0:L\u0184A 9:]", "L"],
        ["[OPT0:I\u0180X:]", "I"],
    ])("%s should be red on what BASIC drops before the token", (text, dropped) => {
        assert.deepStrictEqual(red(text), [dropped]);
        assert.match(
            programProblems(readLines(text, ModelBDialect)).find(problem => problem.stricter)
                .message,
            /^BASIC drops the \w+ before the token/,
        );
    });
    it.each([
        "[LDX 9",
        "[ldx 9",
        "[LDA89",
        "[OPT0:LDA 1:]",
        "[Ldx &70,y",
        "[OPT0:ora 5:]",
        "[oRA 5",
        "[ORA 5",
        "[AND 5",
        "[AN. 5",
        "[EOR 5",
        "[eOr 5",
        "[opt0",
        "[EQUB 1",
        "[.LD89 LDA 1",
    ])("%s should not be red", text => {
        assert.deepStrictEqual(red(text), []);
    });
});

// Keys typed one at a time: the letters of an instruction that is still being typed are not red, and a digit or
// symbol straight after LD or ST is, as no letter of a register follows it.
describe("An instruction typed one key at a time", () => {
    it.each([["[LDA 1"], ["[STA &70"], ["[LDX 5,"], ["[TAX"], ["[INY"], ["[OPT0:CPX 1:]"]])(
        "%s typed one key at a time should never be red",
        text => {
            for (let n = 1; n <= text.length; ++n) {
                const typed = text.slice(0, n);
                assert.deepStrictEqual(
                    programProblems(readLines(typed, ModelBDialect)).filter(
                        problem => problem.stricter,
                    ),
                    [],
                    typed,
                );
                assert.deepStrictEqual(red(typed), [], typed);
            }
        },
    );
    it.each([["[L", "[LD", "[S", "[ST"]])(
        "%s, %s, %s and %s should be unfinished, not red",
        (...texts) => {
            for (const text of texts) {
                assert.deepStrictEqual(red(text), [], text);
                assert.deepStrictEqual(
                    programProblems(readLines(text, ModelBDialect)).map(problem => [
                        problem.unfinished,
                        problem.stricter,
                    ]),
                    [[true, false]],
                    text,
                );
            }
        },
    );
    it("should mark LD as soon as a digit follows it, since no letter of a register can come after", () => {
        assert.deepStrictEqual(red("[LD8"), ["LD"]);
    });
});

// BASIC ignores what follows a complete instruction up to the next colon, so the first thing there that is not a
// comment is red, and only that: the rest of the statement is ignored with it.
describe("Junk after a complete instruction", () => {
    const stricter = text =>
        programProblems(readLines(text, ModelBDialect)).filter(problem => problem.stricter);
    it.each([
        ["[OPT0:LDA #1 hello:]", "hello"],
        ["[OPT0:NOP 5 6:]", "5"],
        ["[OPT0:LDA #1 ,X:]", ","],
        ["[OPT0:NOP =1:]", "="],
        ["[OPT0:LDA #1 PRINT 2:]", "PRINT"],
        ["[OPT0:NOP]:NOP", "]"],
        ["[OPT0:LDA #1]]", "]"],
        ["[OPT0:LDA #1 ;comment:]", ";"],
        ["[OPT0:LDA #1;comment ; x:]", ";"],
    ])("%s should be red on its first junk token only", (text, junk) => {
        assert.deepStrictEqual(red(text), [junk]);
    });
    it.each([
        "[OPT0:LDA #1 \\comment:]",
        "[OPT0:LDA #1:]:tax=1",
        "[OPT0:NOP:]:P%=P%+5",
        "[OPT0:LDA #1:LDX #2 \\c:NOP:]",
    ])("%s should not be red", text => {
        assert.deepStrictEqual(red(text), []);
    });
    it("should say that a ; only appears to start a comment, and that \\ is the one", () => {
        const [problem] = stricter("[OPT0:LDA #1 ;comment:]");
        assert.strictEqual(problem.code, "junk-after-instruction");
        assert.match(
            problem.message,
            /only appears to start a comment: the assembler's comment character is \\\./,
        );
        assert.match(problem.message, /ARM assembler in BASIC V, do accept ;/);
    });
    it("should mark the second ] of NOP]:] as closing the block, not as junk", () => {
        assert.deepStrictEqual(red("[OPT0:NOP]:]:P%=P%+5"), ["]"]);
        assert.deepStrictEqual(stricter("[OPT0:NOP]:]:P%=P%+5").length, 1);
    });
    it.each([
        ["[OPT0:NOP]", "]", "BASIC ignores this ] and goes on assembling"],
        ["[OPT0:NOP 5", "5", "BASIC ignores everything after a complete instruction"],
    ])("%s should say what BASIC does and what was probably meant", (text, junk, begins) => {
        const [problem] = stricter(text);
        assert.strictEqual(text.slice(problem.start, problem.end), junk);
        assert.strictEqual(problem.code, "junk-after-instruction");
        assert.ok(problem.message.startsWith(begins), problem.message);
        assert.match(problem.message, junk === "]" ? /a : is missing/ : /a \\ is missing/);
    });
    // A keyword straight after a mnemonic is not tokenised, so it is read as a variable's name.
    it.each([
        ["[OPT0:STAH.,X:]", "H.", ".", "BASIC won't read H. as a keyword here"],
        ["[OPT0:LDAUSR@%+GET:]", "USR@%", "@%", "BASIC won't read USR as a keyword here"],
        ["[OPT0:EQUBH.:]", "H.", ".", "BASIC won't read H. as a keyword here"],
    ])(
        "%s should show %j as one problem, red on %j, that says a space was probably meant",
        (text, shown, junk, begins) => {
            const [problem] = stricter(text);
            assert.deepStrictEqual(red(text), [junk]);
            assert.strictEqual(text.slice(problem.start, problem.end), shown);
            assert.strictEqual(problem.code, "space-after-mnemonic");
            assert.ok(problem.message.startsWith(begins), problem.message);
            assert.match(problem.message, /without a space after (?:STA|LDA|EQUB)/);
            assert.match(
                problem.message,
                /(?:STA|LDA|EQUB), so the rest of the instruction is ignored$/,
            );
        },
    );
    it.each([
        ["[OPT0:NOPPAGE:]", "PAGE"],
        ["[OPT0:INXH.:]", "H"],
        ["[OPT0:LDAP.,X:]", "."],
        ["[OPT0:LDAPRINT 5:]", "5"],
        ["[OPT0:LDAGETX 5:]", "5"],
    ])(
        "%s should still say a ; is probably missing, as a space would not mend it",
        (text, junk) => {
            const [problem] = stricter(text);
            assert.strictEqual(text.slice(problem.start, problem.end), junk);
            assert.strictEqual(problem.code, "junk-after-instruction");
        },
    );
    // A keyword spelled in full is a name no program can define, so a space is the fix; a name a program can define
    // (STAPAGEX has the keyword PAGE then an X, but LDAP is just P) is left alone.
    it.each([
        ["[OPT0:STAPAGE:]", "PAGE"],
        ["[OPT0:LDAGET:]", "GET"],
        ["[OPT0:ASLTOP,X:]", "TOP"],
        ["[OPT0:LDATIME:]", "TIME"],
        ["[OPT0:ADCLEN:]", "LEN"],
        ["[OPT0:.lab STAPAGE,X:]", "PAGE"],
        ["[OPT0:LDAPAGE]", "PAGE"],
        ["[OPT0:LDAPI:]", "PI"],
        ["[OPT0:LDATOPX:]", "TOPX"],
        ["[OPT0:LDATOP%:]", "TOP%"],
        ["[OPT0:LDATOP$:]", "TOP$"],
        ["[OPT0:STATOP1,X:]", "TOP1"],
        ["[OPT0:LDAPAGE%:]", "PAGE%"],
        ["[OPT0:LDAPAGE$:]", "PAGE$"],
        ["[OPT0:LDAHIMEM%:]", "HIMEM%"],
        ["[OPT0:LDAGETX:]", "GETX"],
        ["[OPT0:LDALENX:]", "LENX"],
        // A comment after the instruction changes nothing (#433).
        ["[OPT0:LDATOPX \\ note", "TOPX"],
        ["[OPT0:LDATOP% \\ note:]", "TOP%"],
        ["[OPT0:LDAPAGE%\\note", "PAGE%"],
    ])("%s should mark %j as a keyword's name, with a space as the fix", (text, name) => {
        const problem = stricter(text).find(p => p.code === "space-after-mnemonic");
        assert.strictEqual(text.slice(problem.start, problem.end), name);
        assert.match(
            problem.message,
            /^BASIC won't read \w+ as a keyword here without a space after /,
        );
        assert.match(problem.message, /without a space after (?:STA|LDA|ASL|ADC|EQUB|\.lab)$/);
    });
    it.each([
        "[OPT0:LDA PAGE:]",
        "[OPT0:LDA#PAGE:]",
        "[OPT0:LDAP:]",
        "[OPT0:STAPAGEX:]",
        "[OPT0:LDAHIMEMORY:]",
        "[OPT0:LDAPAGE1:]",
        "[OPT0:LDAPAGE_:]",
        "[OPT0:LDAHIMEMX:]",
        "[OPT0:LDATIMEX:]",
        "[OPT0:NOP:]",
    ])("%s should not be marked as a keyword straight after a mnemonic", text => {
        assert.deepStrictEqual(stricter(text), []);
    });
    // A keyword that cannot start an operand (LDA PRINT is an error) is no variable name either, and a space would not
    // mend it, so it is marked without the space as a fix.
    it.each([
        ["[OPT0:LDATOX:]", "TOX", "TO"],
        ["[OPT0:LDAPRINT:]", "PRINT", "PRINT"],
        ["[OPT0:LDAEND:]", "END", "END"],
        ["[OPT0:LDALEN%:]", "LEN%", "LEN"],
    ])("%s should mark %j as a name BASIC cannot read, with no fix", (text, name, keyword) => {
        const [problem, ...others] = stricter(text);
        assert.deepStrictEqual(others, []);
        assert.strictEqual(text.slice(problem.start, problem.end), name);
        assert.strictEqual(problem.code, undefined);
        assert.match(
            problem.message,
            new RegExp(`^BASIC won't read ${keyword} as a keyword straight after `),
        );
    });
    it("should leave the block open after a ] that is ignored, so the next line is assembled", () => {
        const [first, second] = programProblems(
            readLines("[LDA #1]\ntax=1\n]", ModelBDialect),
        ).filter(p => p.stricter);
        assert.deepStrictEqual([first.line, first.start], [1, 7]);
        assert.deepStrictEqual([second.line, second.start], [2, 3]);
    });
});

// What the grammar has for each keyword in the table: a statement rule, a value rule, or a place it is read inside
// another statement. A keyword added to a table without one of these fails here, instead of being read as anything.
describe.each([
    ["BASIC II", BasicIIDialect],
    ["BASIC IV", BasicIVDialect],
])("The grammar's rules for the keywords of %s", (_, dialect) => {
    const statements = dialect.keywords.filter(kw => canStartStatement(dialect, kw));
    const values = dialect.keywords.filter(kw => kw.flags & Flags.Expr);
    const problemCount = text => readLines(text, dialect)[0].problems.length;
    // A string value given to the number A= is marked as stricter than the ROM, though read.
    const errorCount = text =>
        readLines(text, dialect)[0].problems.filter(problem => !problem.stricter).length;
    const spellings = rows => [...new Set(rows.map(kw => kw.keyword))].sort();

    // The statements read as far as their end of line with no rule: DATA and REM are text.
    const WithoutRule = ["DATA", "REM"];
    // The words that are neither a value nor a statement, each with text that BASIC reads it after.
    const ReadInsideStatement = {
        ERROR: "ON ",
        LINE: "INPUT ",
        OFF: "ON ERROR ",
        STEP: "FOR I=1 TO 2 ",
        SPC: "PRINT ",
        "TAB(": "PRINT ",
        THEN: "IF 1 ",
        TO: "FOR I=1 ",
    };
    // The operators between two values, which are read where one value follows another.
    const Infix = ["AND", "DIV", "EOR", "MOD", "OR"];

    it("should have a rule for every statement, bar those it deliberately skips", () => {
        // Any text after a statement with a rule is an error; one without a rule skips the rest of the line.
        const probe = kw => (kw === "DEF" ? "DEF FN )" : `${kw} )`);
        const skipped = statements.filter(kw => problemCount(probe(kw.keyword)) === 0);
        assert.deepStrictEqual(spellings(skipped), WithoutRule);
    });

    it("should read each statement, bare or with an operand, without an exception", () => {
        for (const {keyword} of statements)
            for (const operand of ["", " 1", " A$", " 1,2", ' "x"', " #1"])
                assert.doesNotThrow(() => readLines(keyword + operand, dialect), keyword + operand);
    });

    it("should read each value with a rule, bare or with its operand", () => {
        const operands = ["", " 1", "#1", "(1)", "(1,2)", "1,2)", "1,2,3)", " A$", "f"];
        const unread = values.filter(
            kw =>
                !Infix.includes(kw.keyword) &&
                operands.every(operand => errorCount(`A=${kw.keyword}${operand}`) > 0),
        );
        assert.deepStrictEqual(spellings(unread), []);
        for (const keyword of Infix)
            assert.strictEqual(problemCount(`A=1 ${keyword} 2`), 0, keyword);
    });

    it("should make each keyword a value, a statement or a word read inside a statement", () => {
        const other = dialect.keywords.filter(
            kw => !(kw.flags & Flags.Expr) && !canStartStatement(dialect, kw),
        );
        assert.deepStrictEqual(spellings(other), Object.keys(ReadInsideStatement).sort());
        const both = values.filter(kw => canStartStatement(dialect, kw));
        assert.deepStrictEqual(spellings(both), dialect.basicIV ? ["EXT"] : []);
    });

    it("should look for each word read inside a statement where it is read", () => {
        for (const [keyword, before] of Object.entries(ReadInsideStatement)) {
            const reading = new ExpectingRecogniser(before, false, dialect);
            reading.line();
            assert(reading.words.has(keyword), `${keyword} after ${before}`);
        }
    });
});

describe("The spellings the grammar names", () => {
    const table = new Set(BasicIVDialect.keywords.map(kw => kw.keyword));
    const spellingsIn = {
        NoArgument: [...NoArgument],
        OneArgument: [...OneArgument],
        ChannelFunction: [...ChannelFunction],
        BracketFunction: Object.keys(BracketFunction),
        ExpressionCount: Object.keys(ExpressionCount),
        TextKeyword: [...TextKeyword],
    };

    it("should all be keywords of BASIC IV's table, which has BASIC II's", () => {
        for (const [name, spellings] of Object.entries(spellingsIn))
            assert.deepStrictEqual(
                spellings.filter(spelling => !table.has(spelling)),
                [],
                name,
            );
    });

    it("should have a statement rule only for a statement keyword", () => {
        const statements = new Set(
            BasicIVDialect.keywords
                .filter(kw => canStartStatement(BasicIVDialect, kw))
                .map(kw => kw.keyword),
        );
        const rules = Object.getOwnPropertyNames(Recogniser.prototype).filter(name =>
            /^[A-Z][A-Z$]*$/.test(name),
        );
        assert.deepStrictEqual(
            [...rules, ...spellingsIn.ExpressionCount].filter(name => !statements.has(name)),
            [],
        );
    });
});

// BASIC raises Type mismatch when it runs the line, so what is marked is stricter than the ROM, as
// docs/rom-deviations.md says.
// BASIC II and IV stop with "FOR variable" at a FOR whose variable is a string, an indirection or a pseudo-variable,
// whatever the start value is, before they read the start value (#464). A string variable's = is marked, as an
// assignment of the loop's number to it, unless the start value is itself marked, and the start value's own type is
// never marked there. The pseudo-variables are not variables to the recogniser, and are marked as such.
describe("FOR with a variable that is not a numeric variable", () => {
    const marks = (text, dialect) =>
        programProblems(readLines(text, dialect)).map(({start, end}) => text.slice(start, end));
    it.each([
        ["FORA$=1TO10", ["="]],
        ['FORA$="A"TO"Z"', ["="]],
        ["FOR$@%=1TO10", ["="]],
        ['FOR$@%="A"TO"Z"', ["="]],
        ["DIMA$(1):FORA$(1)=1TO10", ["="]],
        ['DIMA$(1):FORA$(1)="a"TO"b"', ["="]],
        ["FORA$=B$TO3", ["="]],
        ["FORA$=1+B$TO3", ["B$"]],
        ["DIMA(1):FORA(1)=1TO10", []],
        ["DIMA%(1):FORA%(1)=1TO10", []],
        ["FORA=1TO10", []],
        ["FORA%=1TO3", []],
        ["FORA?1=1TO3", []],
        ["FOR!M=1TO3", []],
        ["FORPAGE=1TO9", ["PAGE=1TO9"]],
        ["FORLOMEM=1TO9", ["LOMEM=1TO9"]],
        ["FORHIMEM=1TO9", ["HIMEM=1TO9"]],
        ["FORTIME=1TO9", ["TIME=1TO9"]],
        ["FORTOP=1TO9", ["TOP=1TO9"]],
        ["FORERL=1TO9", ["ERL=1TO9"]],
        ["FORPTR#1=1TO9", ["PTR#1=1TO9"]],
        ["FOREXT#1=1TO9", ["EXT#1=1TO9"]],
        ["FORTIME$=1TO9", ["TIME$=1TO9"]],
        ['FORPAGE="x"TO9', ['PAGE="x"TO9']],
    ])("%s should be marked as %j on BASIC II and IV", (text, expected) => {
        for (const dialect of [ModelBDialect, BasicIVDialect])
            assert.deepStrictEqual(marks(text, dialect), expected);
    });
});

// BASIC reads a \ as a comment only in an assembler block; anywhere else it is "Syntax error" (checked on both ROMs),
// and no assignment mark is added in front of it.
describe("A backslash outside an assembler block", () => {
    it.each(["A=B$ \\ trailing junk", "\\ not a comment", "A=1 \\ not a comment"])(
        "%s should be a syntax error and nothing else",
        text => {
            for (const dialect of [ModelBDialect, BasicIVDialect]) {
                const problems = programProblems(readLines(text, dialect));
                assert.ok(problems.length > 0 && problems.every(p => !p.stricter), text);
            }
        },
    );
});

describe("Type mismatches", () => {
    const marked = text =>
        programProblems(readLines(text, ModelBDialect))
            .filter(problem => problem.stricter)
            .map(problem => text.slice(problem.start, problem.end));
    it.each([
        ['PRINT"X"DIV 2', ["DIV"]],
        ['PRINT"X"DIV', ["DIV"]],
        ["X=A$ MOD 2", ["MOD"]],
        ['PRINT"X"AND 1', ["AND"]],
        ["PRINT LEFT$(A$,1)OR 1", ["OR"]],
        ['PRINT"X"EOR 1', ["EOR"]],
        ['X$="A"-1', ["-"]],
        ["PRINT X$*2", ["*"]],
        ["X=1/A$", ["A$"]],
        ["X=1+2*A$", ["A$"]],
        ['X$="a"+1*2', ["1"]],
        ['X$="a"+1*2+"b"', ["1"]],
        ["X=1*2+A$", ["A$"]],
        ["X=2^A$(1)", ["A$"]],
        ['X=1+"A"', ['"A"']],
        ["X$=A$+1", ["1"]],
        ["PRINT A$=1", ["1"]],
        ['IF 1<>"A" THEN END', ['"A"']],
        ["PRINT 1 AND A$", ["A$"]],
        ["X=LEN 5", ["5"]],
        ["X=ASC A%", ["A%"]],
        ["X=VAL X", ["X"]],
        ["PRINT STR$A$", ["A$"]],
        ["PRINT STR$~A$", ["A$"]],
        ["PRINT CHR$A$", ["A$"]],
        ["PRINT ABS GET$", ["GET$"]],
        ["PRINT LEN GET", ["GET"]],
        // The argument is marked, as soon as it is known to be the wrong type (#331).
        ["X=ABS STR$1", ["STR$"]],
        ["X=ABS STR$", ["STR$"]],
        ["X=ASC INTX", ["INT"]],
        ["X=ASC INSTR(A$,B$)", ["INSTR("]],
        ["X=ABS(1)+ASC(1)", ["("]],
        ["X=ASC -A", ["-"]],
        ["X=ASC (1)", ["("]],
        ["X=EVAL 1", ["1"]],
        ["X=EVAL A", ["A"]],
        ["X=EOF#STR$1", ["STR$"]],
        ["X=EXT#A$", ["A$"]],
        ["X=PTR#GET$", ["GET$"]],
        ["X=BGET#STR$1", ["STR$"]],
        ["X=ASC TIME", ["TIME"]],
        ["X=ASC PAGE", ["PAGE"]],
        ["P.SPCA$", ["A$"]],
        ["P.SPC(A$)", ["("]],
        ["P.SPC$@%", ["$"]],
        ["P.SPCSTR$1", ["STR$"]],
        ["P.?A$", ["A$"]],
        ["X=A%?A$", ["A$"]],
        ["X=!(A$)", ["("]],
        ["X=A%!STR$1", ["STR$"]],
        ["P.$A$", ["A$"]],
        ["X$=$(A$)", ["("]],
        ["?A$=1", ["A$"]],
        ["P.-A$", ["A$"]],
        ["P.-(A$)", ["("]],
        ["P.-STR$1", ["STR$"]],
        ["X=ABS -A$", ["A$"]],
        ["FORI=A$TO1", ["="]],
        ["FORI=1TOB$", ["B$"]],
        ['FORI=1TO10STEP"x"', ['"x"']],
        ["FORI=1TOLEFT$(B$,1)", ["LEFT$("]],
        ['FORI=1TOB$="x"', []],
        ["FORI=1TOFNa STEPFNb", []],
        // What commands and functions of several arguments take (#473).
        ...[
            "BPUT#A$,1",
            "BPUT#1,A$",
            "CALLA$",
            "CHAINA%",
            "OSCLI 1",
            "CLOSE#A$",
            "COLOURA$",
            "DIMX(A$)",
            "DIMY(1,A$)",
            "DIMZ A$",
            "PRINT X(A$)",
            "DRAW1,A$",
            "ENVELOPE1,1,1,1,1,1,1,1,1,1,1,1,1,A$",
            "GCOL1,A$",
            "GOSUBA$",
            "GOTOA$",
            "ONA$ GOTO10",
            "ON1GOTOA$",
            "RESTOREA$",
            "TRACEA$",
            "MODEA$",
            "MOVEA$,1",
            "PLOT1,1,A$",
            "SOUND1,A$,1,1",
            "REPEAT UNTIL A$",
            "INPUT#A$,A%",
            "PRINT#A$,1",
            "VDUA$;",
            "VDU1,A$",
            "WIDTHA$",
            "[OPTA$:]",
            "[LDA A$:]",
        ].map(text => [text, [text.match(/A\$|A%|1$/)[0]]]),
        ['IF A$ THEN P."?"', ["A$"]],
        ['IF A$="x" THEN END', []],
        ['CHAIN "A":OSCLI A$', []],
        ["[EQUS 1:]", ["1"]],
        ['[EQUS "a":EQUB 1:]', []],
        ["P.INSTR(1,A$)", ["1"]],
        ["P.INSTR(A$,A$,A$)", ["A$"]],
        ["P.LEFT$(1,1)", ["1"]],
        ["P.MID$(A$,A$)", ["A$"]],
        ["P.RIGHT$(A$,A$)", ["A$"]],
        ["P.STRING$(1,1)", ["1"]],
        ["P.STRING$(A$,A$)", ["A$"]],
        ["P.POINT(1,A$)", ["A$"]],
        ["P.RND(A$)", ["A$"]],
        ['P.TAB(A$,1)"x"', ["A$"]],
        ["P.INSTR(A$,B$,2)", []],
        ["P.MID$(A$,2,1)+STRING$(2,A$)", []],
        ["X=?A+1", []],
        ["X=A?1+1", []],
        ["X$=$A", []],
        ["P.SPC1", []],
        ["P.SPC(1)", []],
        ["P.SPC A%", []],
        ["P.+A$", []],
        ["P.+GET$", []],
        ["X=ASC +A$", []],
        ["X=ABS -A", []],
        ["X=ASC GET$", []],
        ["X=LEN(A$)", []],
        ["X=EVAL A$", []],
        ["X=EVAL FNa", []],
        ["X=ASC FNa", []],
        ["X=ABS FNa$", []],
        ["X=EOF#A", []],
        ["X=EOF#FNa", []],
        ["P.A$?1", []],
        ["PRINT (A$)+1", ["1"]],
        ["PRINT GET$+1", ["1"]],
        ["PRINT 1D", []],
        ['PRINT"X"D', []],
        ["PRINT A$D", []],
        ["PRINT A$ D", []],
        ['X$="A"+"B"', []],
        ['X=A$="B"', []],
        ['X=(A$="B")AND 1', []],
        ['X=A$<"B"AND X', []],
        ["X=LEN A$+1", []],
        ["X=ASC GET$", []],
        ["PRINT STR$ 5+A$", []],
        ["PRINT A$(1)+B$+C$", []],
        ["PRINT A$?1+1", []],
        ["X=FNa+1", []],
        ["X=FNa$+1", []],
        ['X=FNf("A")+1', []],
        ["X=FNf(A$)*2", []],
        ['X=FNf(1)+"A"', ["="]],
        ['X=FNf("A")DIV 2', []],
        ["X=EVAL A$+1", []],
        ["X=EVAL A$+B$", ["="]],
        ["PRINT TIME$+1", []],
        ["X=ABS TIME", []],
        ["X=INSTR(A$,B$)+1", []],
        ["X=ABS(A)+LEN(A$)", []],
        // ^ binds tighter than * / DIV MOD, and AND tighter than OR and EOR.
        ['IF 2^"x"*2 THEN END', ['"x"']],
        ['IF 2*"x"^2 THEN END', ["^"]],
        ['IF X AND "Y" OR Z THEN END', ['"Y"']],
        ['IF X OR "Y" AND Z THEN END', ["AND"]],
        ['IF X AND "Y" EOR Z THEN END', ['"Y"']],
        ['IF X EOR "Y" AND Z THEN END', ["AND"]],
        ["IF X AND Y OR Z THEN END", []],
        ["IF X OR Y AND Z THEN END", []],
        ["IF 1 OR 2 AND 3 THEN END", []],
        ["X=2^3*4", []],
        ["X=2*3^4", []],
    ])("%s should mark %j", (text, expected) => {
        assert.deepStrictEqual(marked(text), expected);
    });

    // An assignment that gives a string to a number or a number to a string is marked at its =, wherever it stands in the
    // line and whatever its target (#464). The ROM answer for each row is in the pull request.
    it.each([
        "A=B$",
        'A%=LEFT$("bade",3)',
        "LETA=STR$FNn",
        "D(1)=B$",
        'D%(1)="x"',
        "@%=B$",
        "A$=1",
        'A$=ASC""',
        "LETA$=TIME",
        "D$(1)=A",
        "A$=-1",
        '!80=LEFT$("bade",3)',
        "LET?99=STR$FNn",
        "!@%=B$",
        "@%?4=B$",
        'A?1="x"',
        "A!B=B$",
        "!A?1=B$",
        "LET$@%=FNn+7",
        "$M=1",
        "LET$M=FNn+7",
        "$(M+1)=A",
        "TIME=B$",
        'HIMEM="x"',
        'LOMEM=LEFT$("a",1)',
        "PAGE=B$",
        "PTR#0=B$",
        'IFA ELSE a=FNs+"x"',
        'A=1:IFA A="x"',
        'IFA THEN A="x"',
        'REPEAT A="x"',
        "X=1:A=B$",
        "A=B$:REM comment",
        "IF1THENX=1ELSEA=B$",
        "ON1GOTO40ELSEA=B$",
        "ONERRORA=B$",
        "FORI=B$TO1",
        'FORI%="x"TO2',
    ])("%s should mark its =", text => {
        const equals = marked(text).filter(mark => mark === "=");
        assert.ok(equals.length >= 1, text);
        assert.ok(
            programProblems(readLines(text, ModelBDialect)).some(
                problem =>
                    problem.stricter && /^Type mismatch: = cannot assign/.test(problem.message),
            ),
            text,
        );
    });
    it.each([
        ["A=B$", "Type mismatch: = cannot assign a string to a number"],
        ["A$=1", "Type mismatch: = cannot assign a number to a string"],
        ['FORI="x"TO2', "Type mismatch: = cannot assign a string to a number"],
    ])("%s should say %s", (text, message) => {
        const [problem] = programProblems(readLines(text, ModelBDialect)).filter(
            problem => problem.stricter,
        );
        assert.strictEqual(problem.message, message);
        assert.strictEqual(text.slice(problem.start, problem.end), "=");
    });
    // What is not marked: a value of unknown type, a comparison or a function's = that is not an assignment, a value
    // with a mismatch of its own (marked once, at the first), and a value of the right type.
    it.each([
        "A=FNs",
        "A$=FNn",
        "$M=FNn",
        'A=EVAL"1"',
        'A$=EVAL"B$"',
        "A=FNu",
        'A=B$="x"',
        'A=(A$="a")',
        'A=-(A$="a")',
        'A$=STR$(A$="a")',
        "A$=+B$",
        "A$=B$+B$",
        "A=LEN(B$)+A",
        "A$=LEFT$(B$,A)+STR$A",
        "IFA=B THENX=1",
        "PRINTA$=B$",
        "DEFFNx(X)IF1=X=A$ELSE=ASCA$",
        'X$="A"-1',
        "A=B$ REM comment",
        "LEFT$(A$,1)=B$",
        "A=1",
        'A$="x"',
        "A$=LEFT$(B$,1)",
        "$M=B$",
        "TIME=A",
        "A$=L",
        "A$=LE",
        "A$=LEF",
        "A$=LEFT",
        "A$=LEFT$(B$,3)",
    ])("%s should not mark an assignment", text => {
        assert.ok(
            !programProblems(readLines(text, ModelBDialect)).some(problem =>
                problem.message?.startsWith("Type mismatch: = cannot assign"),
            ),
            text,
        );
    });
    it("should mark an assignment once, at the first mismatch in the statement", () => {
        for (const text of ['X$="A"-1', "A$=1+B$"])
            assert.strictEqual(
                programProblems(readLines(text, ModelBDialect)).filter(problem => problem.stricter)
                    .length,
                1,
                text,
            );
    });
    // A word at the end of the line that may grow into a keyword of the right type is not marked, nor is a string
    // given to a number while the cursor is at its end, which more typing could still make a comparison (A=B$="x").
    it.each([
        ["A=B$", 4, false, true],
        ["A=B$", null, true, false],
        ["A=B$", 1, true, false],
        ["A=B$ ", 5, false, true],
        ["A=B$:X=1", 4, false, true],
        ["A=B$:X=1", 2, true, false],
        ["A$=B", 4, false, true],
        ["A$=B", 3, true, false],
        ["A$=B", null, true, false],
        ["A$=B%", 5, true, false],
        ["A$=B:X=1", 4, false, true],
        ["A$=B:X=1", 2, true, false],
        // The right side of an operator waits likewise, as a $ or the rest of a keyword may still come.
        ["X$=A$+B", 7, false, true],
        ["X$=A$+B", null, true, false],
        ["X$=A$+LE", 8, false, false],
        ['X=1 AND "a"', 11, false, true],
        ["X=1+A$", null, true, false],
        ["A$=LEFT$(B)", 10, false, true],
        ["PRINT MID$(A)", 12, false, true],
        ["SOUND A", 7, false, false],
        ["IF A$", 5, false, true],
    ])(
        "%s with the cursor at %s should be red: %s, noting the cursor: %s",
        (text, at, red, noted) => {
            const line = highlightLine(text, ModelBDialect, false, at);
            assert.strictEqual(
                line.tokens.some(token => token.type.startsWith("invalid")),
                red,
            );
            assert.strictEqual(line.endsAtCursor, noted);
        },
    );

    // + of a known type and a FN, whose type is not known, is the known type: the whole is a Type mismatch if the FN
    // turns out to give the other, as the ROM does for both a numeric and a string FN (checked by hand: the recorded rows pin only the numeric
    // cases that must run).
    it.each([
        ['IFA$=1+FNn P."X"', ["1"]],
        ['IFA$=FNn+1 P."X"', ["FN"]],
        ['IFA$=1+FNs P."X"', ["1"]],
        ['IFA$=FNs+1 P."X"', ["FN"]],
        ['IFA%="x"+FNn P."X"', ['"x"']],
        ['IFA%=FNn+"x" P."X"', ["FN"]],
        ['IFA%="x"+FNs P."X"', ['"x"']],
        ['IFA%=FNs+"x" P."X"', ["FN"]],
        ["IFA$=1+FNn+FNs", ["1"]],
        ["IFA$=FNn+FNs+1", ["FN"]],
        ["X=1+FNn+A$", ["A$"]],
        ["X=FNn+A$+1", ["1"]],
        ['X=ABS(1+FNn)+LEN("x"+FNs)', []],
        ['IFA$=+FNn P."X"', []],
        ['IFA$=+FNs P."X"', []],
        ['IFA$=A$+FNs P."X"', []],
        ['IFA$=FNs+A$ P."X"', []],
        ['IFA%=1+FNn P."X"', []],
        ['IFA%=FNn+1 P."X"', []],
        ['IFA$="x"+FNs P."X"', []],
        ['IFA$=FNs+"x" P."X"', []],
        ["IFFNn+FNs=FNs+FNn P.1", []],
        ["X=1+FNn", []],
        ["X=FNn+1", []],
        ['A$="x"+FNs', []],
        ['A$=FNs+"x"', []],
        ["X=1+FNn-FNs", []],
        ['IFA$=1+FNn-FNs P."X"', ["1"]],
        ['IFA%="x"+FNs+FNn P."X"', ['"x"']],
        // * binds tighter than +: the FN is multiplied first, so the + is what is wrong.
        ['IFA%="x"+FNs*2 P."X"', ["FN"]],
        ['IFA%="x"+FNs-1 P."X"', ["-"]],
        ['IFA%=FNs*2+"x" P."X"', ['"x"']],
        ['PRINT"x"+FNs*2', ["FN"]],
        ['PRINT"x"+(FNs*2)', ["("]],
        ["X=1+FNn*2", []],
        ["X=2*3+FNn", []],
        // A product with a string in it is marked once and has no type, so the + is not marked as well.
        ['PRINT"x"+B$*2', ["*"]],
    ])("%s should mark %j, on BASIC II and IV", (text, expected) => {
        for (const dialect of [BasicIIDialect, BasicIVDialect])
            assert.deepStrictEqual(
                programProblems(readLines(text, dialect))
                    .filter(problem => problem.stricter)
                    .map(problem => text.slice(problem.start, problem.end)),
                expected,
            );
    });

    it("should say what BASIC does and which way round", () => {
        const [problem] = programProblems(readLines('PRINT"X"DIV 2', ModelBDialect));
        assert.strictEqual(
            problem.message,
            "Type mismatch: DIV needs numbers, but a string is before it",
        );
        assert.strictEqual(problem.stricter, true);
    });
});

// GCOL with one argument is a recorded Missing , on both ROMs; BASIC V takes it as GCOL 0,C (#340).
describe("GCOL with one argument", () => {
    const problemsOf = (text, dialect) => programProblems(readLines(text, dialect));
    it.each([
        ["C=1:GCOL C", "zero-before-gcol-argument"],
        ["C=1:GC.C", "zero-before-gcol-argument"],
        ["C=1:GCOL C+1", "zero-before-gcol-argument"],
        ["GCOL 1:PRINT", "zero-before-gcol-argument"],
        ["IF 1 THEN GCOL 1 ELSE PRINT", "zero-before-gcol-argument"],
        ["GCOL 1 2", undefined],
        ["GCOL (1,2", undefined],
    ])("%s should name BASIC V and offer the fix %s", (text, code) => {
        for (const [dialect, table] of [
            [BasicIIDialect, verdicts],
            [BasicIVDialect, masterVerdicts],
        ]) {
            const [problem, ...rest] = problemsOf(text, dialect);
            assert.strictEqual(rest.length, 0);
            assert.strictEqual(problem.code, code);
            if (code) {
                assert.strictEqual(table.get(text), "Missing ,");
                assert.match(problem.explanation, /BASIC V accepts a single argument/);
                assert.match(problem.explanation, /GCOL C means GCOL 0,C/);
            }
        }
    });
    it.each([["C=1:GCOL C,C,C"], ["C=1:GCOL 0,C"], ["GCOL"], ["GCOL 1,"]])(
        "%s should have no fix",
        text => {
            for (const problem of problemsOf(text, BasicIIDialect))
                assert.notStrictEqual(problem.code, "zero-before-gcol-argument");
        },
    );
});

it("should stop at a string variable after NEXT", () => {
    for (const text of ["NEXTA$", "NEXT I,A$"]) assert.deepStrictEqual(red(text), ["A$"], text);
});
