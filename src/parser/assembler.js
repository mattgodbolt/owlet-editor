// The assembler between [ and ], as BBC BASIC II reads it: each statement is an optional label, then a mnemonic or
// directive, then its operand. A "\" comment can start a statement or follow a complete instruction, and runs to the
// next colon.
//
// Stricter than the ROM, on purpose (the problems that say so have `stricter` set):
// - BASIC ignores the rest of a statement after a complete instruction, but the first thing there that is not a
//   "\" comment is marked, since it is almost always a mistake (NOP PRINT, LDA #1 hello, LDA #1] with a : missing);
//   that includes ";", which BASIC II ignores as it does any junk, so it only appears to be a comment;
// - an operand that BASIC reads as the accumulator A and then ignores the rest of (ASL A2 on BASIC II, ASL a% on
//   BASIC IV, ASL A% on both) is marked, since the rest is most likely meant as an expression; where the rest does form
//   an operand the mark says what BASIC did and offers no fix, as the program may mean it;
// - BASIC compares only the low five bits of each character of a mnemonic, so it reads 8 as X and ! as A, but a
//   character that is not a letter there is marked, since LD89 is far more likely a mistyped LDA89 than LDX 9. Where
//   it is the third character, the two letters before it are marked instead (LD is not an instruction);
// - BASIC drops what comes before an AND, EOR or OR token that is the second or third character of a mnemonic, so
//   that is marked.

import {isMismatch} from "./mismatch.js";
import {keywords, tokenChar} from "../tokens.js";
import {matchKeyword} from "./lexer.js";

const JunkMessage =
    "BASIC ignores everything after a complete instruction; probably a \\ is missing before a comment";
const JunkMessages = new Map([
    [
        "]",
        "BASIC ignores this ] and goes on assembling, as it ignores everything after a complete instruction; probably a : is missing before it",
    ],
    [
        ";",
        "BASIC ignores everything after a complete instruction, so this ; only appears to start a comment: the assembler's comment character is \\. Later BASICs, such as the ARM assembler in BASIC V, do accept ;",
    ],
]);

export const JunkAfterInstructionCode = "junk-after-instruction";
export const JunkAfterAccumulatorCode = "junk-after-accumulator";
export const SpaceAfterMnemonicCode = "space-after-mnemonic";
export const CapitaliseRegisterCode = "capitalise-register";
export const CapitaliseMnemonicCode = "capitalise-mnemonic";

const words = text => new Set(text.split(" "));
const NameCharacter = /[\w`]/;
const BasicII = {
    implied: words(
        "BRK CLC CLD CLI CLV DEX DEY INX INY NOP PHA PHP PLA PLP RTI RTS SEC SED SEI TAX TAY TSX TXA TXS TYA",
    ),
    // The instructions that can take A as their operand.
    accumulator: words("ASL LSR ROL ROR"),
    // Mnemonics whose operand can be immediate, indirect or indexed.
    addressed: words("ADC AND BIT CMP CPX CPY DEC EOR INC LDA LDX LDY ORA SBC STA STX STY"),
    // And those whose operand is only an address, after which BASIC reads nothing.
    address: words("BCC BCS BEQ BMI BNE BPL BVC BVS JMP JSR"),
    // Only these read a ( as indirect addressing; for the rest it starts an expression.
    indirect: words("ADC AND CMP EOR LDA ORA SBC STA"),
    noImmediate: words("ASL BIT DEC INC LSR ROL ROR STA STX STY"),
    // The index registers each takes, if not X and Y; BASIC reads none after BIT, CPX and CPY.
    indexRegisters: {
        ...Object.fromEntries(
            ["ASL", "LSR", "ROL", "ROR", "DEC", "INC", "LDY", "STY"].map(m => [m, ["X"]]),
        ),
        ...Object.fromEntries(["LDX", "STX"].map(m => [m, ["Y"]])),
        ...Object.fromEntries(["BIT", "CPX", "CPY"].map(m => [m, []])),
    },
    // BASIC II takes the index register in lower case only after these.
    lowerCaseIndex: {LDX: "y", STX: "y", LDY: "x", STY: "x"},
    equSize: /[BDSW]/,
    letterA: /^A/,
    readsAccumulator: (text, at) => text[at] === "A",
    accumulatorRule:
        "BASIC II reads a capital A at the start of an operand as the accumulator, whatever follows it",
    basicIV: false,
    indexRegister: (mnemonic, registers, register) =>
        registers.includes(register) || register === BasicII.lowerCaseIndex[mnemonic],
};
// BASIC IV adds the 65C12's instructions to BASIC II's (and CLR as another name for STZ), reads an index register or
// the accumulator in either case, and reads a zero page indirect address (LDA (&70)) and JMP (&1234,X).
const BasicIV = {
    ...BasicII,
    implied: new Set([...BasicII.implied, ..."DEA INA PHX PHY PLX PLY".split(" ")]),
    accumulator: new Set([...BasicII.accumulator, "DEC", "INC"]),
    addressed: new Set([...BasicII.addressed, "STZ", "CLR", "TRB", "TSB"]),
    address: new Set([...BasicII.address, "BRA"]),
    noImmediate: new Set([
        ...[...BasicII.noImmediate].filter(m => m !== "BIT"),
        ...["STZ", "CLR", "TRB", "TSB"],
    ]),
    indexRegisters: {
        ...BasicII.indexRegisters,
        BIT: ["X"],
        STZ: ["X"],
        CLR: ["X"],
        TRB: [],
        TSB: [],
    },
    equSize: /[BDSWbdsw]/,
    letterA: /^[Aa]/,
    readsAccumulator: (text, at) =>
        /[Aa]/.test(text[at]) && !NameCharacter.test(text[at + 1] ?? ""),
    accumulatorRule:
        "BASIC IV reads an A or a that is not followed by another character of a name as the accumulator",
    indexRegister: (mnemonic, registers, register) => registers.includes(register.toUpperCase()),
    basicIV: true,
};
const mnemonicsOf = rules => [
    ...rules.implied,
    ...rules.accumulator,
    ...rules.addressed,
    ...rules.address,
    ..."OPT EQUB EQUD EQUS EQUW".split(" "),
];
const BasicIVOnly = new Set(
    mnemonicsOf(BasicIV).filter(mnemonic => !mnemonicsOf(BasicII).includes(mnemonic)),
);
const MnemonicLists = new Map([
    [BasicII, [...new Set(mnemonicsOf(BasicII))]],
    [BasicIV, [...new Set(mnemonicsOf(BasicIV))]],
]);
export const mnemonicsFor = dialect => MnemonicLists.get(dialect.basicIV ? BasicIV : BasicII);
const ThirdCharacter = 2;
// The positions of the characters of a mnemonic that are not letters, which BASIC reads as the letter with the same low
// five bits.
const aliasedCharacters = chars => chars.flatMap((c, i) => (/[A-Za-z]/.test(c) ? [] : [i]));
const InsideBrackets = " inside the brackets";
const AfterBrackets = " after the brackets";
const LogicalTokenChars = new Set(
    keywords.filter(kw => ["AND", "EOR", "OR"].includes(kw.keyword)).map(tokenChar),
);
const Label = /\. *(?:[A-Za-z_`][\w`]*%?|@%)/y;
const Comment = /\\[^:]*/y;

export class Assembler {
    constructor(recogniser) {
        this.recogniser = recogniser;
        this.rules = recogniser.dialect.basicIV ? BasicIV : BasicII;
    }

    // Reads assembler statements up to the "]" that ends the block, or the end of the line; returns whether the block
    // is still open.
    block() {
        const r = this.recogniser;
        r.assembling = true;
        try {
            for (;;) {
                if (r.is("end")) return true;
                if (this.isBranchElse()) return false;
                if (r.isPunct("]")) {
                    this.closed(r.next());
                    return false;
                }
                if (r.isPunct(":")) {
                    r.next();
                    continue;
                }
                const start = r.peek();
                try {
                    this.statement();
                } catch (e) {
                    r.recover(e, start, () => this.endsStatement(r.peek()), true);
                }
            }
        } finally {
            r.assembling = false;
        }
    }

    // Called with the "]" that ends the block.
    closed() {}

    // Whether the token ends an assembler statement: the end of the line, a colon, the "]" or the ELSE that an IF or ON waits for.
    endsStatement(token) {
        if (token.kind === "punct") return [":", "]"].includes(token.text);
        if (token.kind === "keyword")
            return this.recogniser.waitingForElse && token.kw.keyword === "ELSE";
        return token.kind === "end";
    }

    // The ELSE that an IF or ON waits for, which BASIC takes wherever it is on the line: if the condition is false the block is never read.
    isBranchElse() {
        return this.recogniser.waitingForElse && this.recogniser.isKeyword("ELSE");
    }

    statement() {
        const r = this.recogniser;
        if (this.comment()) return;
        this.labels();
        if (r.is("end") || r.isPunct(":", "]") || this.comment()) return;
        const first = r.peek();
        const mnemonic = this.mnemonic();
        const operand = r.peek();
        this.operand(mnemonic);
        const operandEnd = r.last.end;
        if (this.comment()) return;
        const junk = [];
        while (!r.is("end") && !r.isPunct(":") && !this.isBranchElse()) junk.push(r.next());
        let spaceAdvised = false;
        if (junk.length) {
            const [token] = junk;
            const space = this.keywordAfterMnemonic(first, mnemonic, operand);
            const accumulator = space ? null : this.accumulatorJunk(first, mnemonic, operand, junk);
            if (space) {
                spaceAdvised = true;
                r.stricter(token, space, SpaceAfterMnemonicCode, operand);
            } else if (accumulator) r.stricter(token, accumulator, JunkAfterAccumulatorCode);
            else
                r.stricter(
                    token,
                    JunkMessages.get(token.text) ?? JunkMessage,
                    JunkAfterInstructionCode,
                );
        }
        if (!spaceAdvised) this.keywordNamedOperand(first, mnemonic, operand, operandEnd);
    }

    takesAccumulator(mnemonic, token) {
        return (
            this.rules.accumulator.has(mnemonic) &&
            token.kind === "name" &&
            this.rules.readsAccumulator(this.recogniser.lexer.text, token.start)
        );
    }

    // The message for the junk after an accumulator operand, where the operand and the junk together are one that
    // BASIC would take for LDA (A2, A%/0, AB(1), A(1), A?1, A+1, A,X): the program may mean it as an address, so it says
    // what BASIC reads instead, advises a rename and has no fix. Null where the junk is no operand, which is probably a comment missing
    // its \.
    accumulatorJunk(first, mnemonic, operand, junk) {
        const r = this.recogniser;
        if (r.probing || !this.takesAccumulator(mnemonic, operand)) return null;
        const {text} = r.lexer;
        const comment = junk.findIndex(token => token.kind === "punct" && token.text === "\\");
        const end = junk[comment < 0 ? junk.length - 1 : comment - 1].end;
        const asLda =
            text.slice(0, first.start) + "LDA" + text.slice(first.start + mnemonic.length, end);
        if (!r.valid(asLda, first, operand.start, true, isMismatch)) return null;
        const written = text.slice(operand.start, end);
        return `${this.rules.accumulatorRule}, and ignores the rest: this is ${mnemonic} A, not ${mnemonic} ${written}; if an address was meant, rename the variable to start with another letter`;
    }

    // Marks an operand that begins with a keyword spelled in full, straight after a mnemonic that takes one (STAPAGE,
    // ASLTOP,X, LDATOPX, LDAPAGE%); a space after the mnemonic reads the keyword, though what follows it may then be
    // junk, as in LDA TOPX.
    keywordNamedOperand(first, mnemonic, operand, operandEnd) {
        const r = this.recogniser;
        const {text} = r.lexer;
        const keyword =
            operand.kind === "name" &&
            !operand.spaced &&
            matchKeyword(text, operand.start, r.dialect);
        if (!keyword || r.probing || this.rules.implied.has(mnemonic)) return;
        const spelling = text.slice(operand.start, keyword.end);
        if (spelling.endsWith(".") || spelling.length > operand.end - operand.start) return;
        const spaced = `${text.slice(0, operand.start)} ${text.slice(operand.start, operandEnd)}`;
        const written = text.slice(first.start, operand.start);
        const read = spelling === "TO" && text[keyword.end] === "P" ? "TOP" : spelling;
        if (!r.valid(spaced, first, operand.start, false, () => true))
            return void r.stricter(
                operand,
                `BASIC won't read ${read} as a keyword straight after ${written}, so ${operand.text} is a variable name that no program can define`,
            );
        r.stricter(
            operand,
            `BASIC won't read ${read} as a keyword here without a space after ${written}`,
            SpaceAfterMnemonicCode,
        );
    }

    // The message for junk after an instruction whose operand begins with a name that spells a keyword, straight after
    // a mnemonic that takes an operand, where a space before it would leave no junk; otherwise null. STAH.,X is STA, the
    // variable H, and junk.
    keywordAfterMnemonic(first, mnemonic, operand) {
        const r = this.recogniser;
        const {text} = r.lexer;
        const keyword =
            operand.kind === "name" &&
            !operand.spaced &&
            matchKeyword(text, operand.start, this.recogniser.dialect);
        if (!keyword || this.rules.implied.has(mnemonic) || r.probing) return null;
        const spaced = `${text.slice(0, operand.start)} ${text.slice(operand.start)}`;
        if (!r.valid(spaced, first, operand.start, false, isMismatch)) return null;
        const written = text.slice(first.start, operand.start);
        const spelling = text.slice(operand.start, keyword.end);
        return `BASIC won't read ${spelling} as a keyword here without a space after ${written}, so the rest of the instruction is ignored`;
    }

    // A comment runs to the next colon, whatever the tokeniser made of it.
    comment() {
        const r = this.recogniser;
        if (!r.isPunct("\\")) return false;
        r.lexer.raw(Comment, "comment");
        return true;
    }

    // Labels, each a dot and a name, taken from the text: the lexer reads .E1 as a number. A keyword straight after
    // the dot is not a name (.END is an error).
    labels() {
        const r = this.recogniser;
        while (r.peek().kind === "number" && r.peek().text[0] === ".") {
            const after = r.peek(1);
            if (after.kind === "keyword" && (!after.spaced || r.peek().text === "."))
                r.fail("Syntax error");
            const label = r.lexer.raw(Label, "label");
            if (!label)
                r.fail("Syntax error", undefined, r.peek().text === "." && after.kind === "end");
            label.type = "type.identifier";
        }
    }

    // Reads the mnemonic or directive and returns it in upper case.
    mnemonic() {
        const r = this.recogniser;
        this.dropBeforeToken();
        const token = r.peek();
        if (r.isKeyword("AND", "EOR")) return r.next().kw.keyword;
        // ORA is the keyword OR then an A, which BASIC II takes only in upper case.
        if (r.isKeyword("OR")) {
            const after = r.peek(1);
            if (after.kind !== "name" || after.spaced || !this.rules.letterA.test(after.text[0])) {
                if (after.kind === "name" && !after.spaced) after.invalid = true;
                const lowerA = after.kind === "name" && !after.spaced && after.text[0] === "a";
                r.fail(
                    "Syntax error",
                    token,
                    after.kind === "end",
                    lowerA ? "BASIC II reads the A of ORA only in capitals: A, not a" : undefined,
                    lowerA && this.capitalisable(after) ? CapitaliseMnemonicCode : undefined,
                );
            }
            r.next();
            r.lexer.split(after, 1);
            r.next().type = "keyword";
            return "ORA";
        }
        // BASIC compares the low five bits of each character, so it takes a mnemonic in either case, and ST8 as STX;
        // BASIC II needs the size of an EQU to be an upper-case letter.
        const {text} = r.lexer;
        const chars = [...text.slice(token.start, token.start + 3)];
        const word = chars.map(c => String.fromCharCode((c.charCodeAt(0) & 0x1f) | 0x40)).join("");
        const size = word === "EQU" ? (text[token.start + 3] ?? "") : "";
        if (word === "EQU" && !this.rules.equSize.test(size)) r.fail("Syntax error");
        const directive = word === "OPT" || word === "EQU";
        const {implied, accumulator, addressed, address} = this.rules;
        if (!directive && ![implied, accumulator, addressed, address].some(set => set.has(word))) {
            const spelt = aliasedCharacters(chars).length === 0 && BasicIVOnly.has(word);
            r.fail(
                "Syntax error",
                undefined,
                undefined,
                spelt
                    ? `${word} is a BASIC IV instruction, which BASIC II does not have`
                    : undefined,
            );
        }
        const aliased = aliasedCharacters(chars);
        const marks =
            aliased.length === 1 && aliased[0] === ThirdCharacter
                ? [this.prefixMark(token.start, word, chars[ThirdCharacter])]
                : aliased.map(i => ({
                      start: token.start + i,
                      end: token.start + i + 1,
                      message: `BASIC reads ${chars[i]} as ${word[i]} here (it compares only part of each character); probably a typo`,
                  }));
        this.take(
            token.start + 3 + size.length,
            directive ? "keyword.directive" : "keyword",
            marks,
        );
        return word + size;
    }

    // BASIC reads an AND, EOR or OR token among the first three characters as the mnemonic, and drops the characters
    // before it.
    dropBeforeToken() {
        const r = this.recogniser;
        const {start} = r.peek();
        const {text} = r.lexer;
        const at = [1, 2].find(i => LogicalTokenChars.has(text[start + i]));
        if (at === undefined) return;
        const dropped = text.slice(start, start + at);
        this.take(start + at, "keyword", [
            {
                start,
                end: start + at,
                message: `BASIC drops the ${dropped} before the token that follows and reads that as the mnemonic; probably a typo`,
            },
        ]);
    }

    // The mark for a mnemonic whose third character is not a letter: the two letters before it, which are not an
    // instruction on their own, with the third letters that would make one.
    prefixMark(start, word, char) {
        const prefix = word.slice(0, ThirdCharacter);
        const meant = [
            ...new Set(
                mnemonicsFor(this.recogniser.dialect)
                    .filter(m => m.startsWith(prefix))
                    .map(m => m.slice(0, 3)),
            ),
        ];
        const kind = meant.every(m => "AXY".includes(m[ThirdCharacter])) ? "register" : "last";
        const follows = this.rules.implied.has(word)
            ? ""
            : `, so what follows is the ${word === "OPT" || word === "EQU" ? "operand" : "address"}`;
        const list = `${meant.slice(0, -1).join(", ")}${meant.length > 1 ? " or " : ""}${meant.at(-1)}`;
        return {
            start,
            end: start + ThirdCharacter,
            message: `${prefix} is not an instruction: the ${kind} letter is missing. BASIC reads the ${char} as ${word[ThirdCharacter]} (${word})${follows}; probably ${list} was meant`,
        };
    }

    // The tokens up to the end given, splitting the last, as one of the given type. Each span in `marks` is a token of
    // its own and is marked, with its message.
    take(end, type, marks = []) {
        const r = this.recogniser;
        const cuts = marks.flatMap(mark => [mark.start, mark.end]);
        while (r.peek().start < end) {
            const token = r.peek();
            if (!["name", "number", "punct"].includes(token.kind)) r.fail(null);
            const mark = marks.find(m => m.start === token.start);
            r.lexer.split(
                token,
                Math.min(end, ...cuts.filter(at => at > token.start)) - token.start,
            );
            r.next().type = type;
            if (mark) r.stricter(token, mark.message);
        }
    }

    operand(mnemonic) {
        const r = this.recogniser;
        const rules = this.rules;
        const value = () => r.assemblerValue(mnemonic);
        if (rules.implied.has(mnemonic)) return;
        if (this.takesAccumulator(mnemonic, r.peek())) {
            r.lexer.split(r.peek(), 1);
            return void (r.next().type = "keyword");
        }
        if (mnemonic === "JMP" && r.isPunct("(")) return this.indirectJump();
        if (!rules.addressed.has(mnemonic) && !rules.accumulator.has(mnemonic)) return value();
        if (r.isPunct("#")) {
            if (rules.noImmediate.has(mnemonic)) r.fail("No such variable");
            r.next().type = "symbol";
            return value();
        }
        if (rules.indirect.has(mnemonic) && r.isPunct("(")) {
            const opener = r.next();
            value();
            if (r.isPunct(",")) return this.indexedIndirect(mnemonic);
            this.closeIndirect(opener);
            // BASIC IV takes (&70) as an address in the zero page, and ignores what follows it.
            if (rules.basicIV && !r.isPunct(",")) return;
            if (!r.isPunct(","))
                r.fail(
                    "Index",
                    r.last,
                    r.is("end"),
                    `Expected ,Y after ): BASIC II has ${mnemonic} (address),Y but not ${mnemonic} (address)`,
                );
            return this.index(mnemonic, AfterBrackets, "Y");
        }
        value();
        const registers = rules.indexRegisters[mnemonic] || ["X", "Y"];
        if (registers.length && r.isPunct(",")) this.index(mnemonic, "", ...registers);
    }

    // A ( after JMP is indirect addressing on both BASICs: after the ) the rest is ignored, as it is for any address.
    // Only BASIC IV reads JMP (&1234,X); on BASIC II the comma is an Index error.
    indirectJump() {
        const r = this.recogniser;
        const opener = r.next();
        r.assemblerValue("JMP");
        if (r.isPunct(",")) {
            if (this.rules.basicIV) return this.indexedIndirect("JMP");
            r.fail("Index", r.peek(), false, "BASIC II has JMP (address) but not JMP (address,X)");
        }
        this.closeIndirect(opener);
    }

    // After the comma in (address,X).
    indexedIndirect(mnemonic) {
        const r = this.recogniser;
        this.index(mnemonic, InsideBrackets, "X");
        this.closeIndirect(r.peek());
    }

    // The ) of an indirect operand; where the statement ends without one, the error is at `unclosed`.
    closeIndirect(unclosed) {
        const r = this.recogniser;
        if (r.isPunct(")")) return void r.next();
        const ended = r.atEnd();
        const explanation = ended
            ? `Expected a closing ) after ${r.last.text}`
            : `Expected a closing ) here, not ${r.peek().text}`;
        r.fail("Index", ended ? unclosed : r.peek(), r.is("end"), explanation);
    }

    // A comma and an index register; `where` is where it goes in the operand, for the message.
    index(mnemonic, where, ...registers) {
        const r = this.recogniser;
        r.next().type = "symbol";
        const token = r.peek();
        const register = token.text?.[0];
        if (!r.is("name") || !this.rules.indexRegister(mnemonic, registers, register)) {
            const code = this.capitalisable(token) ? CapitaliseRegisterCode : undefined;
            r.fail("Index", token, r.is("end"), this.wrongIndex(mnemonic, where, registers), code);
        }
        r.lexer.split(token, 1);
        r.next().type = "keyword";
    }

    // Whether the register in capitals leaves the statement with no error, not even one where the line ends too soon.
    capitalisable(token) {
        const r = this.recogniser;
        if (r.probing || token.kind !== "name") return false;
        const {text} = r.lexer;
        const capital = text[token.start].toUpperCase();
        return r.valid(
            text.slice(0, token.start) + capital + text.slice(token.start + 1),
            token,
            token.start,
            true,
        );
    }

    wrongIndex(mnemonic, where, registers) {
        const r = this.recogniser;
        const typed = r.is("name") ? r.peek().text[0] : "";
        const register = typed.toUpperCase();
        const allowed = registers.join(" or ");
        const takes = `${mnemonic} takes ${allowed}${where}`;
        if (registers.includes(register))
            return `BASIC II reads the index register after ${mnemonic} only in capitals: ${register}, not ${typed}`;
        if (register === "X" || register === "Y")
            return `${mnemonic} cannot be indexed by ${register}${where}, only by ${allowed}`;
        if (r.atEnd() || r.isPunct("]"))
            return `Expected an index register after the comma: ${takes}`;
        return `${r.peek().text} is not an index register: ${takes}`;
    }
}
