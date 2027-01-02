// Reads a line of BBC BASIC II as the interpreter does, by recursive descent over the lexer's tokens, and marks the
// token at which BASIC would stop with an error: one per statement, then on to the next colon, as BASIC reports only
// the first. Where there is no rule for a statement, anything is accepted.
import {Assembler, mnemonicsFor} from "./assembler.js";
import {isFnProc, isStatementKeyword, pseudoVariables} from "../tokens.js";
import {BasicIIDialect, canStartStatement} from "./dialect.js";
import {Lexer, lexLine} from "./lexer.js";
import {isMismatch} from "./mismatch.js";
import {BasicVFixCode, basicVFix, basicVOperator} from "./basic-v.js";

// Recursion deeper than this is an error: the 6502's stack gives out long before it.
const MaxDepth = 64;
export const SpaceBeforeKeywordCode = "space-before-keyword";
const IgnoredInOnListCode = "ignored-in-on-list";
export const CurlyQuoteCode = "curly-quote";
export const ZeroBeforeGcolArgumentCode = "zero-before-gcol-argument";
export const SpacedKeywords = [
    "TO",
    "STEP",
    "AND",
    "DIV",
    "EOR",
    "MOD",
    "OR",
    "GOTO",
    "GOSUB",
    "PROC",
    "ELSE",
];

const FnProcNameStart = /[\w`@]/;

const OnErrorLocal =
    "BASIC V accepts ON ERROR LOCAL (not emulated here), but BASIC II and IV take LOCAL as the error handler: the first error fails with Not LOCAL, which runs the handler again, so the program loops forever and Escape does not stop it";

const StrayElse =
    "ELSE is not after an IF or ON that has no ELSE yet: BASIC accepts it and ignores the rest of the line";

const namelessDefinition = word =>
    `DEF ${word} has no name, so nothing can call it (a call needs the name straight after ${word}): BASIC skips a DEF, so this runs without error`;

const FnOrProc = ["FN", "PROC"];

const DefWithoutFnOrProc =
    "DEF should be followed by FN or PROC, or it defines nothing: BASIC skips the rest of the line, so this runs without error";

const DefNotAtLineStart =
    "BASIC only reads a DEF at the start of a line, so this defines nothing (and BASIC skips the rest of the line if it runs it)";

const NamelessOnTarget =
    "PROC has no name (it needs one straight after it, with no space): BASIC stops with Bad call if this target is chosen, but runs the line otherwise";

const OnTargets = {
    lineNumber:
        "BASIC ignores everything after the line number here, up to the next comma (20E1 is line 20, not 200)",
    expression: "BASIC ignores everything after the expression here, up to the next comma",
    procedure: "BASIC ignores everything after the procedure call here, up to the next comma",
};

const emptyTarget = error =>
    `This target is empty, and BASIC stops if the ON value picks it (BASIC: ${error})`;

const names = text => new Set(text.split(" "));
export const NoArgument = names(
    "PI TRUE FALSE POS VPOS COUNT ERL ERR TIME PAGE LOMEM HIMEM GET GET$",
);
export const OneArgument = names(
    "ABS ACS ADVAL ASC ASN ATN CHR$ COS DEG EVAL EXP INKEY INKEY$ INT LEN LN LOG NOT RAD SGN SIN SQR TAN USR VAL " +
        "OPENIN OPENOUT OPENUP",
);
export const ChannelFunction = names("BGET EOF EXT PTR");
// The fewest and most arguments of the functions whose keyword ends in "(".
export const BracketFunction = {
    "INSTR(": [2, 3],
    "LEFT$(": [2, 2],
    "MID$(": [2, 3],
    "RIGHT$(": [2, 2],
    "STRING$(": [2, 2],
    "POINT(": [2, 2],
};
// The number of expressions each of these statements takes.
export const ExpressionCount = {
    ...Object.fromEntries(
        "CLEAR CLG CLS END ENDPROC REPORT RETURN RUN STOP".split(" ").map(name => [name, 0]),
    ),
    ...Object.fromEntries(
        "CHAIN COLOUR COLOR MODE OSCLI UNTIL WIDTH".split(" ").map(name => [name, 1]),
    ),
    GCOL: 2,
    MOVE: 2,
    DRAW: 2,
    PLOT: 3,
    SOUND: 4,
    ENVELOPE: 14,
};
const RelativeMoveStart = /(?:MOVE|DRAW)\s+BY\s*-/y;
const NotCode = names("comment data oscli");
export const TextKeyword = names("REM DATA");
// Operators from other languages, with what BASIC calls those it has (null for the rest).
export const ForeignOperators = new Map([
    ["==", "="],
    ["!=", "<>"],
    ["**", "^"],
    ["><", "<>"],
    ["=<", "<="],
    ["=>", ">="],
    ...["-=", "+=", "/=", "*=", "^=", "<<", ">>"].map(operator => [operator, null]),
]);
const Relations = names("= < > <= >= <>");
const Sums = names("+ -");
const Products = names("* /");
// What a value is, where BASIC would give "Type mismatch" if the line ran and it were the other; undefined is not known.
export const Str = "a string";
const Num = "a number";
const StringArgument = names("ASC EVAL LEN VAL OPENIN OPENOUT OPENUP");
const UnknownResult = names("EVAL FN");
// What the arguments of a bracket function take, and the statements that take strings; the others take numbers.
const BracketArguments = {
    "INSTR(": [Str, Str, Num],
    "LEFT$(": [Str, Num],
    "MID$(": [Str, Num, Num],
    "RIGHT$(": [Str, Num],
    "STRING$(": [Num, Str],
    "POINT(": [Num, Num],
};
const StringStatements = names("CHAIN OSCLI");
// What takes a value, to say what it needs if it is given the other.
const needs = (by, type = Num) => ({by, type});
const Indirection = {"?": needs("?"), "!": needs("!"), $: needs("$")};
const MinusNeeds = needs("-");
const SpcNeeds = needs("SPC");
// What + gives: the type of both sides if they agree, of the one that is known if the other is not (the whole is a
// Type mismatch if the unknown turns out to be the other type), and not known if they are known and differ.
const sumType = (left, right) => (left && right && left !== right ? undefined : (left ?? right));
const typeOfName = text => (text.endsWith("$") ? Str : Num);
export const typeOfKeyword = keyword =>
    UnknownResult.has(keyword) ? undefined : typeOfName(keyword.replace(/\($/, ""));

// `unfinished` is an error only because the line ends: more text could still make it valid.
// What the ROM says when it does not find the punctuation, and when what should be an operand is a & with no digits or
// a string with no end.
const ExpectedPunct = {",": "Missing ,", "=": "Mistake", "#": "Missing #"};
const OperandErrors = {hex: "Bad HEX", string: 'Missing "'};
// BASIC IV words one of its errors differently.
const BadHexIV = "Bad Hex";
const TooMany = "Too many arguments before )";
const GcolOneArgument =
    "GCOL needs two arguments here, as in GCOL 0,C; BASIC V accepts a single argument, and GCOL C means GCOL 0,C there";
const MissingAfterOperand = new Set([...Object.values(OperandErrors), BadHexIV]);

// The words a name at the end of a line might be the start of.
// TOP is not in the table: BASIC reads it as TO and a P.
const CompletionWords = new Map();
function completions(assembling, dialect) {
    const key = `${dialect.basicIV} ${assembling}`;
    if (!CompletionWords.has(key)) {
        const keywords = [...new Set([...dialect.keywords.map(kw => kw.keyword), "TOP"])];
        CompletionWords.set(
            key,
            assembling ? [...new Set([...keywords, ...mnemonicsFor(dialect)])] : keywords,
        );
    }
    return CompletionWords.get(key);
}

const CurlyQuotes = /[\u201c\u201d]/g;
const isCurlyQuote = token => token.kind === "punct" && token.text.search(CurlyQuotes) === 0;
// A string in straight quotes, which may hold curly ones, or one with a curly quote at either end or both.
const StringInAnyQuotes = /"[^"]*"|[\u201c\u201d][^"\u201c\u201d]*["\u201c\u201d]?/g;
const straightenQuotes = line =>
    line.replace(StringInAnyQuotes, string =>
        string.startsWith('"') ? string : string.replace(CurlyQuotes, '"'),
    );

const AnotherArgument = "a comma or a closing )";

// What may follow the cursor on a line being typed for the line to be read as ending at the cursor: closing brackets,
// which the editor adds as an opening one is typed, before a colon, ELSE, THEN or the end of the line.
export const TypedToEnd = /^[ )]*(?::|ELSE|THEN|$)/i;
const ThenFollows = /^[ )]*THEN/i;

// What might be typed before a ) to supply what is missing: an operand, or more arguments.
const Fillers = ["1", "A", "A$", ",1", "1,1", ",1,1"];

export const ColorSpelling = "COLOR";
const ColourSpelling = "COLOUR";

// `at` is the token that was next when BASIC stopped.
class Failure {
    constructor(message, token, unfinished, at, explanation, code) {
        this.message = message;
        this.token = token;
        this.unfinished = unfinished;
        this.at = at;
        this.explanation = explanation;
        this.code = code;
        this.fix = undefined;
        // What should be here, where the ROM's error names something else or nothing.
        this.wanted = undefined;
    }
}

// Whether the text starts with one statement that BASIC reads to its end, with no error and not too soon.
function readsStatement(text, dialect) {
    const probe = new Recogniser(text, false, dialect, true);
    try {
        probe.statement();
        return probe.atEnd();
    } catch (e) {
        if (e instanceof Failure) return false;
        throw e;
    }
}

export class Recogniser {
    constructor(text, inAssembler, dialect, probing = false, typingAt = null) {
        this.dialect = dialect;
        this.lexer = new Lexer(text, dialect);
        this.basicIV = dialect.basicIV;
        this.assembler = new Assembler(this);
        this.inAssembler = inAssembler;
        // Whether the assembler is reading the statements of a block.
        this.assembling = false;
        this.startsInAssembler = inAssembler;
        this.probing = probing;
        // Where the cursor is on a line being typed, as an offset, or null.
        this.typingAt = typingAt;
        // Whether a statement is unfinished only because it is read as ending at `typingAt`.
        this.endsAtCursor = false;
        this.depth = 0;
        this.last = null;
        // The "[" that opened the assembler block this line leaves open, if it did.
        this.opener = null;
        // Each statement's error: {message, token, unfinished}, in the order of the line.
        this.problems = [];
        // Where the names that were read as COLOR (the Model B's alias for COLOUR) start.
        this.colors = [];
        // The MOVE BY-x,y and DRAW BY-x,y statements of the line that have a fix, for the warning that BY is never set.
        this.relativeMoves = [];
    }

    get tokens() {
        return this.lexer.tokens;
    }

    peek(n = 0) {
        return this.lexer.peek(n);
    }

    next() {
        const token = this.lexer.next();
        if (token.kind !== "end") this.last = token;
        return token;
    }

    is(kind, ...texts) {
        const token = this.peek();
        return token.kind === kind && (texts.length === 0 || texts.includes(token.text));
    }

    isPunct(...texts) {
        return this.is("punct", ...texts);
    }

    isKeyword(...keywords) {
        const token = this.peek();
        return token.kind === "keyword" && keywords.includes(token.kw.keyword);
    }

    // Whether the next token follows the last with no space between.
    adjacent() {
        return !this.peek().spaced;
    }

    // `message` is the ROM's error, and `explanation` says what is wrong where the ROM's error alone would not. The
    // error is unfinished if the line ends where the text is wrong. `code` names the quick fix that mends it.
    fail(
        message,
        token = this.peek(),
        unfinished = token.kind === "end",
        explanation = undefined,
        code = undefined,
    ) {
        throw new Failure(message, token, unfinished, this.peek(), explanation, code);
    }

    // Fails at a curly quote where a string could stand, with the quick fix that straightens those of the line.
    failAtCurlyQuote(message) {
        const token = this.peek();
        const {source} = this.lexer;
        const explanation = `BASIC uses " for literal strings, not ${token.text}`;
        const failure = new Failure(message, token, false, token, explanation, CurlyQuoteCode);
        failure.fix = {
            start: 0,
            end: source.length,
            text: straightenQuotes(source),
            title: 'Replace curly quotes with "',
        };
        throw failure;
    }

    // Fails where something other than what `wanted` names stands.
    failWanting(wanted, message) {
        const failure = new Failure(message, this.peek(), this.peek().kind === "end", this.peek());
        failure.wanted = wanted;
        throw failure;
    }

    expectPunct(text, message = ExpectedPunct[text]) {
        if (!this.isPunct(text)) this.fail(message);
        return this.next();
    }

    // The end of a statement: the end of the line, a colon or ELSE.
    atEnd() {
        return this.endsStatement(this.peek());
    }

    endsStatement(token) {
        if (token.kind === "punct") return token.text === ":";
        if (token.kind === "keyword") return token.kw.keyword === "ELSE";
        return token.kind === "end";
    }

    // Reads the whole line and marks its errors; returns whether an assembler block is open at its end.
    line() {
        this.waitingForElse = false;
        if (this.inAssembler) this.inAssembler = this.assembler.block();
        while (!this.is("end")) {
            const statementStart = this.peek();
            try {
                this.depth = 0;
                this.statement();
                if (this.isKeyword("ELSE")) {
                    const token = this.next();
                    // BASIC skips the rest of the line at an ELSE it runs into; an IF or ON jumps past the first one after it.
                    if (!this.waitingForElse) {
                        this.markStray(token);
                        return this.skipLine();
                    }
                    this.waitingForElse = false;
                    if (this.is("linenum")) this.next();
                    continue;
                }
                if (!this.atEnd()) this.failBeforeKeyword("Syntax error");
            } catch (e) {
                this.recover(e, statementStart, () => this.atEnd());
            }
            if (this.isPunct(":")) this.next();
        }
        return this.inAssembler;
    }

    // Marks the statement that failed, and skips what is left of it.
    recover(e, statementStart, atEnd, assembling = false) {
        if (!(e instanceof Failure)) throw e;
        const problem = this.mark(e, statementStart, assembling);
        while (!atEnd()) this.next();
        this.redden(problem);
    }

    // BASIC stops at the first error of a line, so an ELSE after one is never read.
    markStray(token) {
        if (this.problems.every(problem => problem.stricter)) this.stricter(token, StrayElse);
    }

    // Marks a token that BASIC accepts but that is almost certainly a mistake; the problem's text starts at `from`.
    stricter(token, message, code, from = token) {
        token.invalid = true;
        this.problems.push({
            message,
            token: from,
            end: token.end,
            unfinished: false,
            hole: false,
            stricter: true,
            code,
        });
    }

    skipLine() {
        while (!this.is("end")) this.next();
        return this.inAssembler;
    }

    // An error at the end of a statement is shown on its last token, and one straight after a name that BASIC did not
    // read as an abbreviation (H.TO, where HIMEM cannot be followed by a letter) on the name. A line that ends where
    // BASIC wants more is marked after its last token (`eol`), where the missing text goes.
    mark(failure, statementStart, assembling) {
        let {token} = failure;
        const {message, explanation, code, fix, wanted} = failure;
        const ended =
            failure.unfinished ||
            this.completable(token, statementStart, assembling) ||
            this.typedUpTo(statementStart);
        const hole = !ended && this.repairable(failure, statementStart);
        const unfinished = ended || hole;
        const atEnd = token.kind === "end" || token.text === ":" || token.kw?.keyword === "ELSE";
        const movedBack = atEnd && this.last !== null && this.last.start >= statementStart.start;
        // What is missing goes after the marked token, rather than in its place, where the mark moved back from the end
        // of the statement, and always for a string's closing quote and the digits after a &.
        const missingAfter = movedBack || MissingAfterOperand.has(message);
        const eol =
            unfinished &&
            !hole &&
            movedBack &&
            token.kind === "end" &&
            this.last !== null &&
            !this.lexer.text.slice(this.last.end).trim() &&
            !this.completable(this.last, statementStart, assembling);
        if (movedBack) token = this.last;
        const tokens = this.lexer.tokens;
        const before = tokens[tokens.lastIndexOf(token) - 1];
        const after = token === this.peek() ? this.peek(1) : null;
        const adjacent = (first, second) => first && second && first.end === second.start;
        const marked = before && before.abbreviation && adjacent(before, token) ? before : token;
        const problem = {
            message,
            token: marked,
            end: marked.end,
            unfinished,
            hole,
            eol,
            missingAfter,
            ...(explanation && {explanation}),
            ...(code && {code}),
            ...(fix && {fix}),
            ...(wanted && {wanted}),
        };
        this.problems.push(problem);
        if (unfinished) return problem;
        marked.invalid = true;
        // Both halves of an operator from another language, such as == or **.
        for (const [first, second] of [
            [before, token],
            [token, after],
        ]) {
            if (adjacent(first, second) && ForeignOperators.has(first.text + second.text))
                first.invalid = second.invalid = true;
        }
        return problem;
    }

    // BASIC never reads past the token it stopped at, so the rest of the statement, up to the next colon or ELSE (or
    // the "]" that closes an assembler block), is as wrong as that token; text that is not code stays as it is.
    redden(problem) {
        if (problem.unfinished) return;
        const stop = this.peek().start;
        let spaces = [];
        for (const token of this.lexer.tokens) {
            if (token.start <= problem.token.start || token.start >= stop) continue;
            if (token.kind === "white") spaces.push(token);
            else if (!NotCode.has(token.kind) && !TextKeyword.has(token.kw?.keyword)) {
                for (const space of spaces) space.invalid = true;
                token.invalid = true;
                problem.end = token.end;
            }
            if (token.kind !== "white") spaces = [];
        }
    }

    // Whether the name or keyword at the end of the line, or the keyword before a name that follows it with no space
    // (END, P), starts a longer keyword, or a mnemonic in an assembler block, that makes the statement valid (MOD is
    // MODE, TO is TOP).
    completable(token, statementStart, assembling) {
        const {text} = this.lexer;
        if (
            this.probing ||
            !["name", "keyword"].includes(token.kind) ||
            text.slice(token.end).trim()
        )
            return false;
        const tokens = this.lexer.tokens;
        const before = tokens[tokens.indexOf(token) - 1];
        const starts = [token.start];
        if (before?.kind === "keyword" && before.end === token.start) starts.push(before.start);
        return starts.some(start => {
            const typed = text.slice(start).toUpperCase();
            return completions(assembling, this.dialect).some(word => {
                if (word.length <= typed.length || !word.startsWith(typed)) return false;
                return this.valid(text.slice(0, start) + word, statementStart, text.length);
            });
        });
    }

    // Whether the statement is the one being typed, with only `TypedToEnd` after the cursor, and is unfinished read as
    // if the line ended at the cursor.
    typedUpTo(statementStart) {
        const at = this.typingAt;
        const {text} = this.lexer;
        if (this.probing || at === null || at <= statementStart.start) return false;
        if (!TypedToEnd.test(text.slice(at))) return false;
        const typed = new Recogniser(text.slice(0, at), this.startsInAssembler, this.dialect);
        typed.line();
        const inStatement = token => token.start >= statementStart.start;
        // THEN does not end a statement, so a wrong statement in front of it is not unfinished for lack of typing: it
        // is only when the typing is an IF's condition, which is what a THEN completes.
        if (ThenFollows.test(text.slice(at)) && !this.inCondition(typed, statementStart))
            return false;
        const unfinished =
            !typed.tokens.some(token => inStatement(token) && typed.endsStatement(token)) &&
            typed.problems.every(problem => problem.unfinished || !inStatement(problem.token)) &&
            !typed.tokens.some(token => token.invalid && inStatement(token));
        if (unfinished) this.endsAtCursor = true;
        return unfinished;
    }

    // Whether the statement at `statementStart`, as `typed` read it, ends in an IF that has not reached its THEN: the
    // last IF, which in IF X THEN IF Y is the inner one.
    inCondition(typed, statementStart) {
        const keywords = typed.tokens
            .filter(token => token.start >= statementStart.start)
            .map(token => token.kw?.keyword);
        const lastIf = keywords.lastIndexOf("IF");
        return (
            lastIf >= 0 &&
            !keywords.slice(lastIf).includes("THEN") &&
            typed.problems.some(p => p.unfinished)
        );
    }

    // Whether the text, a probe of the line with something added, has no error from the statement at `statementStart`
    // up to the next colon or ELSE after `from`, other than one where the line ends too soon unless `complete` is set,
    // and other than one that is only stricter than the ROM and that `allow` accepts.
    valid(candidate, statementStart, from, complete = false, allow = () => false) {
        const probe = new Recogniser(candidate, this.startsInAssembler, this.dialect, true);
        probe.line();
        const stop =
            probe.tokens.find(
                token =>
                    token.start >= from &&
                    (token.kind === "punct" ? token.text === ":" : token.kw?.keyword === "ELSE"),
            )?.start ?? candidate.length;
        const inRange = start => start >= statementStart.start && start < stop;
        const stricter = probe.problems.filter(p => p.stricter && allow(p));
        const onlyStricter = token =>
            stricter.some(p => p.token.start <= token.start && token.end <= p.end);
        return (
            probe.problems.every(
                p => (p.unfinished && !complete) || !inRange(p.token.start) || stricter.includes(p),
            ) &&
            !probe.tokens.some(
                token => token.invalid && inRange(token.start) && !onlyStricter(token),
            )
        );
    }

    // Whether the statement stopped at a ) with something missing before it: the argument an editor that closes
    // brackets has not been given yet (LEFT$(B$)). Text typed in front of existing text is not one: GOTO:PRINT is red,
    // as BASIC stops there, and no typing at the end of the line mends it.
    repairable({at}, statementStart) {
        if (this.probing || at.kind !== "punct" || at.text !== ")") return false;
        const head = this.lexer.text.slice(0, at.start);
        const tail = this.lexer.text.slice(at.start);
        return Fillers.some(filler => {
            const space = /[\w`$%]$/.test(head) && /^[\w`]/.test(filler) ? " " : "";
            const candidate = head + space + filler + tail;
            return this.valid(
                candidate,
                statementStart,
                candidate.length - tail.length,
                false,
                isMismatch,
            );
        });
    }

    // Reads what the ROM words differently from the same text elsewhere (the arguments of a call, whose DEF may take
    // none; the operand after a ? or !, which a number cannot have), so an error in it has no message.
    unworded(read) {
        try {
            read();
        } catch (e) {
            if (e instanceof Failure) e.message = null;
            throw e;
        }
    }

    nested(read) {
        if (++this.depth > MaxDepth) this.fail(null, this.peek(), false);
        try {
            return read();
        } finally {
            this.depth--;
        }
    }

    statement() {
        const start = this.peek();
        try {
            this.nested(() => this.unnestedStatement());
        } catch (e) {
            if (e instanceof Failure) this.offerBasicVFix(e, start);
            throw e;
        }
        this.noteRelativeMove(start);
    }

    // Records a MOVE BY-x,y or DRAW BY-x,y that BASIC II and IV read with BY as a variable, if the fix for BASIC V's
    // reading is there; whether BY is ever set is for the program to say (see relativeMoveWarnings).
    noteRelativeMove(start) {
        if (this.probing || start.kind !== "keyword") return;
        RelativeMoveStart.lastIndex = start.start;
        if (!RelativeMoveStart.test(this.lexer.text)) return;
        const fix = basicVFix(
            this.lexer.text,
            start.start,
            this.dialect,
            (candidate, from) => this.valid(candidate, start, from, true),
            this.lexer.source,
        );
        if (fix) this.relativeMoves.push({word: start.kw.keyword, fix});
    }

    // Adds to the error of a BASIC V statement the quick fix that writes it for BASIC II or IV, if there is one.
    offerBasicVFix(failure, start) {
        if (this.probing || failure.explanation || failure.code) return;
        const fix = basicVFix(
            this.lexer.text,
            start.start,
            this.dialect,
            (candidate, from) => this.valid(candidate, start, from, true),
            this.lexer.source,
        );
        if (!fix) return;
        const {explanation, ...edit} = fix;
        Object.assign(failure, {explanation, code: BasicVFixCode, fix: edit});
    }

    unnestedStatement() {
        const token = this.peek();
        if (this.atEnd()) return;
        if (token.kind === "oscli") return void this.next();
        // BASIC reads * as a command wherever it starts a statement, though the tokeniser may not have seen one start
        // there (IFX REPEAT*FX15).
        if (this.isPunct("*")) return void this.lexer.raw(/.*/y, "oscli");
        if (this.isPunct("=")) {
            this.next();
            return this.expression();
        }
        if (this.isPunct("[")) {
            this.opener = this.next();
            this.inAssembler = this.assembler.block();
            // After the block's "]" a statement can follow with no colon.
            return this.inAssembler || this.statement();
        }
        if (token.kind === "name" && this.readsAsColor(token)) return this.statement();
        if (token.kind !== "keyword") return this.assignment();
        const {keyword} = token.kw;
        if (!canStartStatement(this.dialect, token.kw)) this.fail("Syntax error");
        // A command is one only to the prompt, so a program that reaches one stops there.
        if (this.dialect.immediateCommands.includes(keyword))
            this.fail("Syntax error", token, undefined, this.commandExplanation(token));
        this.next();
        // The lexer has made these the statement forms of the pseudo-variables; EXT can only be BASIC IV's EXT#.
        if (pseudoVariables.has(keyword) || keyword === "EXT") return this.pseudoVariable(keyword);
        if (keyword in ExpressionCount) return this.arguments(ExpressionCount[keyword], token);
        if (this[keyword]) return this[keyword]();
        while (!this.atEnd()) this.next();
    }

    // Says why a command in a program is a mistake, and for a name that starts with one (LISTED, LIST%) where BASIC
    // read the command from and what to write instead.
    commandExplanation(token) {
        const {keyword} = token.kw;
        const name = /^[\w`]*[%$]?/.exec(this.lexer.text.slice(token.start))[0];
        if (token.text.endsWith(".") || name.length === token.text.length)
            return `Command ${keyword} cannot be used in a program`;
        return `BASIC reads the start of ${name} as the command ${keyword}, which cannot be used in a program: rename the variable, for example _${name} or E${name}, or use lower case (${name.toLowerCase()})`;
    }

    // Whether the name that starts a statement is COLOR and an expression, which the dialect then reads as the keyword
    // (and the next statement() reads on from). That is only so where the name could not be read as itself: COLORS=7
    // assigns to a variable, and COLOR alone is a variable still to be typed.
    readsAsColor(name) {
        if (!this.dialect.usColor || !name.text.startsWith(ColorSpelling)) return false;
        const rest = this.lexer.source.slice(name.start);
        if (readsStatement(rest, BasicIIDialect)) return false;
        const colour = ColourSpelling + rest.slice(ColorSpelling.length);
        if (!readsStatement(colour, this.dialect)) return false;
        this.colors.push(name.start);
        this.lexer.relex(name);
        return true;
    }

    pseudoVariable(keyword) {
        if (keyword === "PTR" || keyword === "EXT") {
            this.expectPunct("#");
            this.operand(needs(`${keyword}#`));
        }
        const target = this.timeString(keyword) ? Str : Num;
        this.expectPunct("=");
        this.assigned(target);
    }

    // BASIC IV reads TIME$, the clock as a string, as one word, with the $ straight after TIME.
    timeString(keyword) {
        if (!this.basicIV || keyword !== "TIME" || !this.isPunct("$") || !this.adjacent())
            return false;
        this.next().type = "keyword";
        return true;
    }

    assignment() {
        const string = this.variable();
        const [sign, equals] = [this.peek(), this.peek(1)];
        if (this.isPunct("+", "-") && equals.text === "=" && equals.start === sign.end)
            this.fail("Mistake", undefined, undefined, basicVOperator(`${sign.text}=`, string));
        this.expectPunct("=");
        this.assigned(string ? Str : Num);
    }

    // Told the type a value must have where the text ends just before it, for completions.
    expecting() {}

    // Reads a value that BASIC would stop at with "Type mismatch" when it ran if it were not of `target`'s type, and
    // marks its first token if it is the other. A `target` of undefined takes either.
    value(target, read, message, condition = false) {
        const after = this.last;
        const first = this.peek();
        const marked = this.problems.length;
        if (first.kind === "end" && !condition) this.expecting(target);
        read();
        if (this.problems.length === marked && this.misfit(after, target))
            this.mismatch(first, message(this.type));
    }

    // Whether the value read after `after` is of the wrong type, and no more typing could mend it.
    misfit(after, target) {
        const {type} = this;
        return Boolean(
            target &&
            type &&
            type !== target &&
            !this.couldBecomeFit(after, target) &&
            !((type === Str || this.loneName(after)) && this.typingAtEnd()),
        );
    }

    // Reads an expression that `want.by` takes. A `condition` may start with a string that is then compared, so it
    // does not limit what completions offer.
    takes({by, type}, condition = false) {
        this.value(
            type,
            () => this.expression(),
            given => `${by} needs ${type}, but is given ${given}`,
            condition,
        );
    }

    assemblerValue(mnemonic) {
        this.takes(needs(mnemonic, mnemonic.toUpperCase() === "EQUS" ? Str : Num));
    }

    // Reads the value an assignment gives, and marks the "=" if BASIC would stop at it with "Type mismatch" when it ran:
    // it is stricter than the ROM, which does not see it until the assignment runs. A value of unknown type, or one that
    // is already marked, is not marked again.
    assigned(target, ends = () => this.atEnd()) {
        const equals = this.last;
        const marked = this.problems.length;
        if (this.peek().kind === "end") this.expecting(target);
        this.expression();
        if (this.problems.length > marked || !ends() || !this.misfit(equals, target)) return;
        this.mismatch(equals, `= cannot assign ${this.type} to ${target}`);
    }

    // Whether the value is a lone word at the end of the line that may be the start of a longer keyword of the type the
    // target takes (A$=L is the start of LEFT$), or, typed on the Master, TIME that is to be TIME$.
    couldBecomeFit(after, target) {
        const {text} = this.lexer;
        const word = this.last;
        if (
            this.probing ||
            !["name", "keyword"].includes(word.kind) ||
            text.slice(after.end, word.start).trim()
        )
            return false;
        if (this.basicIV && target === Str && word.kw?.keyword === "TIME")
            return this.typingAtEnd();
        if (word.end !== text.length) return false;
        const typed = text.slice(word.start).toUpperCase();
        return completions(false, this.dialect).some(
            keyword =>
                keyword.length > typed.length &&
                keyword.startsWith(typed) &&
                [target, undefined].includes(typeOfKeyword(keyword)),
        );
    }

    // BASIC stops with "FOR variable" at a string loop variable, whatever it is given, so the "=" is red unless the
    // value is itself marked first: the loop counts in numbers.
    stringLoop(equals) {
        const marked = this.problems.length;
        this.expression();
        if (this.problems.length === marked)
            this.mismatch(equals, "= cannot assign a number to a string");
    }

    // Whether the value is one name with no type suffix, which a $ typed next could make a string.
    loneName(after) {
        const word = this.last;
        return (
            word.kind === "name" &&
            !/[%$]$/.test(word.text) &&
            !this.lexer.text.slice(after.end, word.start).trim()
        );
    }

    // Whether the cursor is at the end of the statement being read, which more typing could still change; if so, the
    // statement is read as written once the cursor leaves it or a pause has passed.
    typingAtEnd() {
        const at = this.typingAt;
        const {text} = this.lexer;
        if (
            at === null ||
            at < this.last.end ||
            text.slice(this.last.end, at).trim() ||
            !TypedToEnd.test(text.slice(at))
        )
            return false;
        this.endsAtCursor = true;
        return true;
    }

    // The arguments of one of the statements in ExpressionCount.
    arguments(count, statementToken) {
        const {keyword} = statementToken.kw;
        const want = needs(keyword, StringStatements.has(keyword) ? Str : Num);
        const first = this.peek();
        for (let n = 0; n < count; n++) {
            if (n > 0) {
                if (keyword === "GCOL" && count === 2 && this.endsStatement(this.peek()))
                    this.fail(
                        "Missing ,",
                        undefined,
                        undefined,
                        GcolOneArgument,
                        this.gcolFix(statementToken, first),
                    );
                this.expectPunct(",");
            }
            this.takes(want, keyword === "UNTIL");
        }
    }

    // The quick fix code for GCOL with one argument, if 0, before it leaves the statement with no error (other than a
    // line that ends too soon).
    gcolFix(statementToken, argument) {
        if (this.probing) return undefined;
        const {text} = this.lexer;
        const candidate = `${text.slice(0, argument.start)}0,${text.slice(argument.start)}`;
        return this.valid(candidate, statementToken, argument.start)
            ? ZeroBeforeGcolArgumentCode
            : undefined;
    }

    // The arguments of a bracket, then its ")"; an unclosed bracket is shown at its "(".
    // `by` takes arguments of `types`: one for each, or one for all of them.
    bracket(opener, fewest = 1, most = Infinity, by = null, types = undefined) {
        let count = 0;
        const argument = () => {
            const type = Array.isArray(types) ? types[count] : types;
            if (type) this.takes(needs(by, type));
            else this.expression();
            count++;
        };
        argument();
        while (this.isPunct(",")) {
            // BASIC stops at the comma before an argument too many, whatever follows it.
            if (count === most)
                this.fail(
                    "Missing )",
                    this.peek(),
                    false,
                    this.closedLater() ? TooMany : undefined,
                );
            this.next();
            argument();
        }
        if (count < fewest) this.fail("Missing ,");
        this.close(
            opener,
            count === most || most === Infinity ? "Missing )" : null,
            count < most ? AnotherArgument : "a closing )",
        );
    }

    // Whether a ")" in the statement closes the bracket the next token is in.
    closedLater() {
        let depth = 0;
        for (let n = 0; ; n++) {
            const token = this.peek(n);
            if (this.assembling ? this.assembler.endsStatement(token) : this.endsStatement(token))
                return false;
            if (token.text === "(" || token.kw?.keyword.endsWith("(")) depth++;
            else if (token.text === ")" && depth-- === 0) return true;
        }
    }

    // The ")" of a bracket; an unclosed one is shown at its "(", and `needed` is what may follow the last argument.
    close(opener, message = "Missing )", needed = AnotherArgument) {
        if (this.isPunct(")")) return void this.next();
        if (!this.atEnd()) this.fail(message);
        this.fail(message, opener, this.is("end"), `Expected ${needed} after ${this.last.text}`);
    }

    // A `wanted` of null leaves the message to say only what is not expected.
    name(message = "Syntax error", wanted = "a variable") {
        if (!this.is("name")) {
            if (wanted) this.failWanting(wanted, message);
            this.fail(message);
        }
        this.next();
        if (this.isPunct("(") && this.adjacent()) this.subscripts();
    }

    subscripts() {
        this.bracket(this.next(), 1, Infinity, "An array index", Num);
    }

    // Something that can be assigned to: X, X(1), $X, ?X, X?1, ?X!1, X?Y?Z (but X?1?2=3 is a Mistake). Returns whether
    // it holds a string.
    variable(message, wanted) {
        if (this.isPunct("$")) {
            this.next();
            this.primary(Indirection.$);
            return true;
        }
        let string = false;
        if (this.isPunct("?", "!")) this.primary(Indirection[this.next().text]);
        else {
            string = this.peek().text?.endsWith("$") ?? false;
            this.name(message, wanted);
        }
        if (!string && this.isPunct("?", "!") && this.adjacent()) {
            const operator = this.next();
            this.unworded(() => this.operand(Indirection[operator.text]));
        }
        return string;
    }

    expression() {
        this.conjunction();
        while (this.isKeyword("OR", "EOR")) {
            this.numbers(this.next(), () => this.conjunction());
            this.type = Num;
        }
    }

    // Tighter than OR and EOR, so X OR "Y" AND Z marks the "Y".
    conjunction() {
        this.relation();
        while (this.isKeyword("AND")) {
            this.numbers(this.next(), () => this.relation());
            this.type = Num;
        }
    }

    // BASIC raises "Type mismatch" when it runs a line (not when it reads it) that gives a string to something that
    // wants a number, or the other way round, so these are stricter than the ROM.
    mismatch(token, message) {
        if (token.invalid) return;
        this.stricter(token, `Type mismatch: ${message}`);
        this.problems.at(-1).mismatch = true;
    }

    // Reads the right side of an operator that takes numbers, and returns whether either side is a string. A string on
    // the left is marked at the operator, which cannot follow it, and one on the right where it starts.
    numbers(operator, read) {
        const what = operator.kw ? operator.kw.keyword : operator.text;
        const message = (type, side) => `${what} needs numbers, but ${type} is ${side} it`;
        if (this.type === Str) {
            this.mismatch(operator, message(Str, "before"));
            read();
            return true;
        }
        this.value(Num, read, type => message(type, "after"));
        return this.type === Str;
    }

    // BASIC compares only two values: X<Y<Z is an error.
    relation() {
        this.sum();
        if (this.peek().kind === "punct" && Relations.has(this.peek().text)) {
            const left = this.type;
            const operator = this.next();
            this.value(
                left,
                () => this.sum(),
                type => `${operator.text} cannot compare ${left} with ${type}`,
            );
            this.type = Num;
        }
    }

    // Tighter than a sum, so "x"+FNs*2 adds a number to a string. A product with a string operand has no type, so the
    // sum around it does not mark the same mistake again.
    product() {
        this.power();
        let left = this.type;
        while (
            (this.peek().kind === "punct" && Products.has(this.peek().text)) ||
            this.isKeyword("MOD", "DIV")
        ) {
            this.type = left;
            left = this.numbers(this.next(), () => this.power()) ? undefined : Num;
        }
        this.type = left;
    }

    // Tighter than a product, so 2*"x"^2 marks the "x" as what ^ cannot take.
    power() {
        this.operand();
        let left = this.type;
        while (this.isPunct("^")) {
            this.type = left;
            left = this.numbers(this.next(), () => this.operand()) ? undefined : Num;
        }
        this.type = left;
    }

    sum() {
        this.product();
        let left = this.type;
        while (this.peek().kind === "punct" && Sums.has(this.peek().text)) {
            const operator = this.next();
            this.type = left;
            if (operator.text === "-") {
                this.numbers(operator, () => this.product());
                left = Num;
            } else {
                this.value(
                    left,
                    () => this.product(),
                    type => `+ cannot add ${type} to ${left}`,
                );
                left = sumType(left, this.type);
            }
        }
        this.type = left;
    }

    // A ? or ! between two values must touch the first, which must be a number variable: X=D ?1, X=1?D and X=A$?1 are
    // errors (but PRINT A$?1 is two items). What follows is an operand in turn, so X?Y?Z is fine and X?1?Z is not.
    // Returns whether a ? or ! can follow. `want` is what the operand is for, and marks it if it is the other type.
    operand(want) {
        const variable = this.primary(want);
        if (!variable || this.type === Str || !this.isPunct("?", "!") || !this.adjacent())
            return variable && this.type !== Str;
        const operator = this.next();
        this.unworded(() => this.operand(Indirection[operator.text]));
        this.type = Num;
        return false;
    }

    primary(want) {
        return this.nested(() => this.unnestedPrimary(want));
    }

    // Gives the operand its type and, if `want` is the other, marks `token`, the operand's first (so that a word being
    // typed that gives the wrong one is red, whatever comes after it).
    typed(token, type, want) {
        this.type = type;
        if (want && type && type !== want.type)
            this.mismatch(token, `${want.by} needs ${want.type}, but is given ${type}`);
    }

    unnestedPrimary(want) {
        const token = this.peek();
        this.type = undefined;
        if (token.kind === "end" && want) this.expecting(want.type);
        if (this.isPunct("?", "!", "$")) {
            this.next();
            const result = token.text === "$" ? Str : Num;
            this.typed(token, result, want);
            this.primary(Indirection[token.text]);
            this.type = result;
            return result === Num;
        }
        // One sign only: BASIC rejects --1 and -+1, and a string constant after one.
        if (this.isPunct("-", "+")) {
            this.next();
            if (this.isPunct("-", "+")) this.fail("No such variable");
            if (this.peek().kind === "string")
                this.fail(
                    "No such variable",
                    this.peek(),
                    false,
                    token.text === "-"
                        ? "Type mismatch: - needs a number, but is given a string"
                        : "Type mismatch: + cannot be given a string constant",
                );
            const variable = this.primary(token.text === "-" ? MinusNeeds : undefined);
            this.typed(token, token.text === "-" ? Num : this.type, want);
            return variable;
        }
        if (this.isPunct("(")) {
            const variable = this.bracket(this.next(), 1, 1);
            this.typed(token, this.type, want);
            return variable;
        }
        if (token.kind === "number" || (token.kind === "string" && token.closed)) {
            this.next();
            this.typed(token, token.kind === "string" ? Str : Num, want);
            return;
        }
        if (token.kind === "hex" && token.text.length > 1) {
            this.next();
            this.typed(token, Num, want);
            return;
        }
        if (token.kind === "name") {
            const type = typeOfName(token.text);
            this.typed(token, type, want);
            this.name();
            this.type = type;
            return true;
        }
        if (isCurlyQuote(token)) this.failAtCurlyQuote("No such variable");
        if (token.kind !== "keyword" || isStatementKeyword(token.kw))
            this.fail(
                this.operandError(token),
                token,
                this.unfinishedOperand(token),
                this.shiftExplanation(token),
            );
        this.next();
        const {keyword} = token.kw;
        const result = this.timeString(keyword) ? Str : typeOfKeyword(keyword);
        if (NoArgument.has(keyword)) return this.typed(token, result, want);
        if (OneArgument.has(keyword)) return this.argument(token, result, want);
        if (ChannelFunction.has(keyword)) {
            this.typed(token, Num, want);
            this.expectPunct("#");
            const variable = this.operand(needs(`${keyword}#`));
            this.type = Num;
            return variable;
        }
        if (keyword in BracketFunction) {
            this.typed(token, result, want);
            this.bracket(token, ...BracketFunction[keyword], keyword, BracketArguments[keyword]);
            return void (this.type = result);
        }
        if (keyword === "RND") {
            this.typed(token, Num, want);
            if (this.isPunct("(") && this.adjacent()) this.bracket(this.next(), 1, 1, keyword, Num);
            return void (this.type = Num);
        }
        if (keyword === "STR$") {
            this.typed(token, Str, want);
            if (this.isPunct("~")) this.next().type = "operator";
            return this.argument(token, Str);
        }
        if (keyword === "FN") return (this.call(), void (this.type = undefined));
        if (keyword === "TO" && this.top()) return this.typed(token, Num, want);
        this.fail("No such variable", token);
    }

    // The operand of a function that takes one value, and what the function gives.
    argument(token, result, want) {
        const keyword = token.kw.keyword;
        if (want) this.typed(token, result, want);
        const variable = this.operand(needs(keyword, StringArgument.has(keyword) ? Str : Num));
        this.type = result;
        return variable;
    }

    // The explanation for the second < or > of a BASIC V shift, where BASIC II and IV read the first as a comparison.
    shiftExplanation(token) {
        const first = this.last;
        if (
            token.kind !== "punct" ||
            !["<", ">"].includes(token.text) ||
            first?.text !== token.text ||
            first.end !== token.start
        )
            return undefined;
        const third = this.peek(1);
        const logical = token.text === ">" && third.text === ">" && third.start === token.end;
        return basicVOperator(`${first.text}${token.text}${logical ? ">" : ""}`);
    }

    operandError(token) {
        if (token.kind === "hex" && this.basicIV) return BadHexIV;
        return OperandErrors[token.kind] || "No such variable";
    }

    // The end of the line, or text that can still be finished: a string with no end yet, or a & with no digits.
    unfinishedOperand(token) {
        return (
            token.kind === "end" ||
            (token.end === this.lexer.text.length && ["string", "hex"].includes(token.kind))
        );
    }

    // TO followed by P is TOP where a value is expected.
    top() {
        const after = this.peek();
        if (after.kind !== "name" || after.text[0] !== "P" || !this.adjacent()) return false;
        this.lexer.split(after, 1);
        this.last.top = true;
        this.next().type = "keyword";
        return true;
    }

    call() {
        if (!this.named()) this.badCall(this.last);
        this.callArguments();
    }

    // Whether a name follows the FN or PROC just read. A call takes an @ into the name, though the tokeniser ends a
    // name before one.
    named() {
        return FnProcNameStart.test(this.lexer.text.charAt(this.last.end));
    }

    badCall(keyword) {
        const {keyword: word} = keyword.kw;
        const kind = word === "FN" ? "function" : "procedure";
        const explanation = `${word} needs a ${kind} name straight after it, with no space`;
        this.fail("Bad call", keyword, keyword.end === this.lexer.text.length, explanation);
    }

    // Whether "(" after a space is the call's depends on the DEF: FNg (1) is fine if FNg has a parameter.
    callArguments() {
        if (this.is("fnname")) this.next();
        if (this.isPunct("(")) this.unworded(() => this.bracket(this.next()));
    }

    // TAB( and SPC, which only PRINT and INPUT take.
    printItem() {
        if (this.isKeyword("TAB(")) return (this.bracket(this.next(), 1, 2, "TAB(", Num), true);
        if (this.isKeyword("SPC")) return (this.next(), this.operand(SpcNeeds), true);
        return false;
    }

    separator(...texts) {
        if (!this.isPunct(...texts)) return false;
        this.next().type = "operator";
        return true;
    }

    PRINT() {
        if (this.isPunct("#")) {
            this.next();
            this.takes(needs("PRINT#"));
            while (this.isPunct(",")) {
                this.next();
                this.expression();
            }
            return;
        }
        // An item is a value, and can directly follow another (PRINT X"a"); ~ (hex) can start any item.
        for (;;) {
            if (this.separator("'", ",", ";", "~") || this.printItem()) continue;
            if (this.atEnd()) return;
            this.expression();
        }
    }

    INPUT() {
        if (this.isPunct("#")) {
            this.next();
            this.takes(needs("INPUT#"));
            while (this.isPunct(",")) {
                this.next();
                this.variable();
            }
            return;
        }
        if (this.isKeyword("LINE")) this.next();
        for (;;) {
            if (this.separator("'", ",", ";") || this.printItem()) continue;
            if (this.atEnd()) return;
            const prompt = this.peek();
            if (isCurlyQuote(prompt)) this.failAtCurlyQuote("Syntax error");
            // A prompt, SPC or TAB( could stand here too.
            if (prompt.kind !== "string") this.variable(undefined, null);
            else if (prompt.closed) this.next();
            else this.fail('Missing "', prompt, true);
        }
    }

    // Items need nothing between them (VDU 1 2), and one comma or semicolon may follow each (VDU 1,,2 is an error). BASIC IV
    // also ends an item with a |, which sends nine zeros.
    VDU() {
        while (!this.atEnd()) {
            this.takes(needs("VDU"));
            if (this.basicIV) this.separator(",", ";", "|");
            else this.separator(",", ";");
        }
        if (this.is("end")) this.expecting(Num);
    }

    // A line number, or an expression that gives one; GOSUB is the same.
    GOTO() {
        const by = this.last.kw?.keyword ?? "ON";
        if (this.is("linenum")) this.next();
        else this.takes(needs(by));
    }

    RESTORE() {
        if (!this.atEnd()) this.GOTO();
    }

    TRACE() {
        if (this.isKeyword("ON", "OFF")) this.next();
        else this.GOTO();
    }

    ON() {
        if (this.isKeyword("ERROR")) {
            this.next();
            if (this.isKeyword("OFF")) return void this.next();
            if (this.isKeyword("LOCAL")) {
                this.stricter(this.peek(), OnErrorLocal);
                return void this.skipLine();
            }
            return this.statement();
        }
        this.takes(needs("ON"));
        if (!this.isKeyword(...this.dialect.onBranches)) this.failBeforeKeyword("ON syntax");
        const branch = this.next();
        const procedures = branch.kw.keyword === "PROC";
        let nameless = procedures && !this.named();
        let from = this.peek().start;
        // A sole empty target with no ELSE stops whatever the value, and is the error the expression gives.
        const soleEmpty = this.atEnd() && !this.elseFollows();
        const emptyFirst = !procedures && !soleEmpty && this.emptyTarget();
        let target = null;
        if (emptyFirst) {
            this.markEmptyTarget(procedures);
        } else {
            try {
                target = this.onTarget(procedures);
            } catch (e) {
                // Whatever is typed after a PROC with no name cannot give it one, so the mark stays with the failure.
                if (nameless && e instanceof Failure) this.namelessTarget(branch);
                throw e;
            }
        }
        // With one target and no ELSE after it on the line, BASIC stops whatever the value: Bad call at 1, ON range
        // otherwise.
        if (nameless && this.atEnd() && !this.elseFollows()) this.badCall(branch);
        if (nameless) this.namelessTarget(branch);
        this.waitingForElse = true;
        for (;;) {
            // BASIC II counts the commas of the list in the raw text, so past a comma inside a string we cannot tell
            // which target it is reading and mark nothing more. BASIC IV reads a string as one item.
            if (this.splitsAtStringComma(from)) break;
            if (nameless) this.skipToComma();
            else this.ignoredAfter(target);
            if (this.splitsAtStringComma(from)) break;
            if (!this.isPunct(",")) return;
            this.next();
            from = this.peek().start;
            if (this.emptyTarget()) {
                this.markEmptyTarget(procedures);
                continue;
            }
            if (procedures && !this.isKeyword("PROC")) break;
            // BASIC reads only the target it counts to, so a later one that does not parse is not an error.
            try {
                const keyword = procedures ? this.next() : null;
                nameless = procedures && !this.named();
                if (nameless) this.namelessTarget(keyword);
                target = this.onTarget(procedures);
            } catch (e) {
                if (!(e instanceof Failure)) throw e;
                break;
            }
        }
        while (!this.atEnd()) this.next();
    }

    emptyTarget() {
        return this.isPunct(",") || this.atEnd();
    }

    // The empty target ends at the token here, marked as stricter than BASIC; at the end of the line, where the target
    // may still be typed, it is unfinished, after the comma.
    markEmptyTarget(procedures) {
        const token = this.peek();
        const message = emptyTarget(procedures ? "ON syntax" : "No such variable");
        if (token.kind !== "end") return this.stricter(token, message);
        this.problems.push({
            message,
            token: this.last,
            end: this.last.end,
            unfinished: true,
            hole: false,
            eol: true,
            stricter: true,
        });
    }

    // A PROC in an ON list with no name, which BASIC reads only if the value picks it.
    namelessTarget(keyword) {
        if (!this.nameMayFollow(keyword)) this.stricter(keyword, NamelessOnTarget);
    }

    // Whether the token is the first on the line, after any spaces and an explicit line number.
    startsLine(token) {
        return (
            this.lexer.tokens.find(t => t.kind !== "white" && !(t.kind === "linenum" && t.own)) ===
            token
        );
    }

    // Whether the keyword ends the text, with nothing after it, not even a space, and the cursor is at the end or the
    // text is a probe of what could be typed, so that a name may still be typed straight after it.
    nameMayFollow(keyword) {
        if (keyword.end !== this.lexer.text.length) return false;
        if (this.probing) return true;
        const typed = this.typingAt !== null && this.typingAt >= this.lexer.text.length;
        if (typed) this.endsAtCursor = true;
        return typed;
    }

    // Whether the text ends after `def` with nothing but spaces or the start of FN or PROC, at the cursor or in a probe
    // of what could be typed, so that the rest of the word may still be typed.
    fnProcMayFollow(def) {
        const {text} = this.lexer;
        const typed = this.probing || (this.typingAt !== null && this.typingAt >= text.length);
        const rest = text.slice(def.end).trimStart();
        if (!typed || !FnOrProc.some(word => word.startsWith(rest))) return false;
        if (!this.probing) this.endsAtCursor = true;
        return true;
    }

    elseFollows() {
        const from = this.peek().start;
        return lexLine(this.lexer.source, this.dialect).some(
            token => token.start >= from && token.kw?.keyword === "ELSE",
        );
    }

    // Whether a string with a comma in it lies between `from` and the next token, on BASIC II, which splits it there.
    splitsAtStringComma(from) {
        if (this.basicIV) return false;
        const text = this.lexer.text.slice(from, this.peek().start);
        return (text.match(/"(?:[^"]|"")*"/g) ?? []).some(string => string.includes(","));
    }

    // Reads a target of an ON list and returns what it is.
    onTarget(procedures) {
        if (procedures) {
            this.callArguments();
            return OnTargets.procedure;
        }
        const target = this.is("linenum") ? OnTargets.lineNumber : OnTargets.expression;
        // Not type checked: BASIC II splits this string at its comma, so it is no one target.
        if (this.is("string") && this.peek().text.includes(",")) this.expression();
        else this.GOTO();
        return target;
    }

    // BASIC jumps once it has a target and skips the others by their commas, so what follows a target up to the next
    // comma is never read. The first of it is marked, as it is after an assembler instruction.
    ignoredAfter(target) {
        if (this.atEnd() || this.isPunct(",")) return;
        const token = this.peek();
        const code = this.spaceFix(token);
        const keyword = SpacedKeywords.find(word => token.text.startsWith(word));
        const message = code
            ? `${token.text} is read as a name, not the keyword ${keyword}: BASIC recognises a keyword only at the start of a word, and there is no space before this one. ${target}; probably a space was meant before ${keyword}`
            : `${target}; probably a space or comma is missing`;
        this.stricter(this.next(), message, code ?? IgnoredInOnListCode);
        this.skipToComma();
    }

    skipToComma() {
        while (!this.atEnd() && !this.isPunct(",")) this.next();
    }

    IF() {
        this.waitingForElse = true;
        this.takes(needs("IF"), true);
        if (this.isKeyword("THEN")) {
            this.next();
            if (this.is("linenum")) return void this.next();
        }
        this.statement();
    }

    FOR() {
        const string = this.variable(null, "a numeric variable");
        const equals = this.expectPunct("=");
        if (string) this.stringLoop(equals);
        else this.assigned(Num, () => this.peek().kw?.keyword === "TO");
        if (!this.isKeyword("TO")) this.failBeforeKeyword("No TO");
        this.next();
        // A string loop variable has already stopped BASIC, so its bounds are not checked.
        const bound = by => (string ? this.expression() : this.takes(needs(by)));
        bound("TO");
        if (this.isKeyword("STEP")) {
            this.next();
            bound("STEP");
        }
    }

    // BASIC reads a keyword after a number such as 2E4 as part of a name: fails at the token, with the quick fix that
    // inserts a space before the keyword if there is one.
    failBeforeKeyword(message) {
        const token = this.peek();
        this.fail(message, token, undefined, undefined, this.spaceFix(token));
    }

    // The quick fix code for a name that starts with a keyword, if a space before it leaves the statement with no
    // error (other than a line that ends too soon).
    spaceFix(token) {
        if (
            this.probing ||
            token.kind !== "name" ||
            !SpacedKeywords.some(keyword => token.text.startsWith(keyword)) ||
            (token.text.startsWith("ELSE") && !this.waitingForElse)
        )
            return undefined;
        const {text} = this.lexer;
        const candidate = `${text.slice(0, token.start)} ${text.slice(token.start)}`;
        return this.valid(candidate, token, token.start) ? SpaceBeforeKeywordCode : undefined;
    }

    NEXT() {
        // A string variable cannot count a loop.
        while (this.isPunct(",") || (this.is("name") && !this.peek().text.endsWith("$")))
            this.next();
        const variableDue = this.last.kw?.keyword === "NEXT" || this.last.text === ",";
        if (!this.atEnd() && (variableDue || this.is("name")))
            this.failWanting("a numeric variable", "Syntax error");
    }

    REPEAT() {
        this.statement();
    }

    DIM() {
        do {
            if (this.isPunct(",")) this.next();
            if (!this.is("name")) this.fail(null);
            this.next();
            if (this.isPunct("(") && this.adjacent()) this.subscripts();
            else this.takes(needs("DIM"));
        } while (this.isPunct(","));
    }

    // BASIC only reads a DEF when it looks for the FN or PROC it defines, and only looks at the start of a line.
    DEF() {
        if (!this.startsLine(this.last)) {
            this.stricter(this.last, DefNotAtLineStart);
            while (!this.is("end") && !this.isKeyword("ELSE")) this.next();
            return;
        }
        const token = this.peek();
        if (token.kind !== "keyword" || !isFnProc(token.kw)) {
            if (!this.fnProcMayFollow(this.last)) this.stricter(this.last, DefWithoutFnOrProc);
            return void this.skipLine();
        }
        this.next();
        if (!this.named() && !this.nameMayFollow(token))
            this.stricter(token, namelessDefinition(token.kw.keyword));
        if (this.is("fnname")) this.next();
        if (this.isPunct("(")) {
            const opener = this.next();
            this.variables();
            this.close(opener);
        }
        this.statement();
    }

    PROC() {
        this.call();
    }

    variables() {
        this.variable(null);
        while (this.isPunct(",")) {
            this.next();
            this.variable(null);
        }
    }

    LOCAL() {
        this.variables();
    }

    // READ takes empty items (READ A,,B) and none at all.
    READ() {
        while (!this.atEnd()) {
            if (!this.isPunct(",")) this.variable(null);
            if (!this.atEnd()) this.expectPunct(",", "Syntax error");
        }
    }

    CALL() {
        this.takes(needs("CALL"));
        while (this.isPunct(",")) {
            this.next();
            this.variable("No such variable");
        }
    }

    LET() {
        this.assignment();
    }

    CLOSE() {
        this.expectPunct("#");
        this.takes(needs("CLOSE#"));
    }

    BPUT() {
        this.expectPunct("#");
        this.takes(needs("BPUT#"));
        this.expectPunct(",");
        this.takes(needs("BPUT#"));
    }
}

Recogniser.prototype.GOSUB = Recogniser.prototype.GOTO;

// Reads a line that stops where the text does, and notes the keywords BASIC looks for there, whether a statement can
// start there and where the innermost statement it ends in starts (after THEN, or an IF's condition), for completions.
export class ExpectingRecogniser extends Recogniser {
    constructor(text, inAssembler, dialect) {
        super(text, inAssembler, dialect);
        this.words = new Set();
        this.statementNext = false;
        this.lastStatementStart = 0;
        this.expected = undefined;
    }

    // The type the value that the word typed starts must have.
    expecting(type) {
        this.expected = type;
    }

    isKeyword(...keywords) {
        if (this.peek().kind === "end") for (const keyword of keywords) this.words.add(keyword);
        return super.isKeyword(...keywords);
    }

    statement() {
        if (this.peek().kind === "end") this.statementNext = true;
        this.lastStatementStart = this.peek().start;
        super.statement();
    }
}
