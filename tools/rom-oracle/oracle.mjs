// A differential test of the highlighter against BBC BASIC II (or, with --master, the Master's BASIC IV): generated statements are run on the real ROM (in
// jsbeeb, from the jsbeeb dependency's ROMs) and highlighted by src/parser, and the statements where the two
// disagree about whether there is a syntax error are reported, grouped by the shape of statement they came from.
//
//   node tools/rom-oracle/oracle.mjs [--seed N] [--count N] [--examples N] [--summary] [--input extra.json] [--master]
//
// --count is the number of random statements on top of the fixed set (every keyword at the start of a statement,
// abbreviated, misspelt...). --input adds statements from a JSON list of {shape, text}. --summary prints only the
// counts. Results go to .cache/rom-oracle/: the ROM's verdicts are cached there by statement, so a rerun after a
// change to src/parser only runs the highlighter (delete the directory after changing rom.mjs); results.json has every
// statement's verdicts. --master runs BASIC IV and the parser's BASIC IV rules; its files are in .cache/rom-oracle/master/.
//
// FALSE-VALID: the ROM reports a syntax error and nothing is highlighted as invalid. FALSE-INVALID: the ROM runs the
// statement without error and something is highlighted as invalid. A statement that stops with any other error (or
// runs too long) is inconclusive, since BASIC reads a statement only as far as it runs it. A statement that runs says
// nothing about what BASIC skips (see unread.mjs and dropMarksNeverRead), so invalid tokens there are left out. A
// disagreement is per statement: it does not say where the error is. A statement can also be UNFINISHED or STRICTER,
// and only a mark's first token is evidence; docs/highlighting.md ("Checking against the ROM") has the policy for both.
// Not run by npm test.
import fs from "fs";
import path from "path";
import {fileURLToPath} from "url";
import {highlightLine, programProblems, readLines} from "../../src/parser/highlight.js";
import {BasicIVDialect, ModelBDialect} from "../../src/parser/dialect.js";
import {generate, generateColor} from "./generate.mjs";
import {generateBasicIV} from "./generate-iv.mjs";
import {createRom, MaxLineLength, SyntaxErrors} from "./rom.mjs";
import {isUnread, unreadRanges} from "./unread.mjs";

const Root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const Master = option("master", false);
const OutDir = path.join(Root, ".cache/rom-oracle", Master ? "master" : "");
const dialect = Master ? BasicIVDialect : ModelBDialect;

function option(name, fallback) {
    const index = process.argv.indexOf(`--${name}`);
    if (index < 0) return fallback;
    return typeof fallback === "boolean" ? true : process.argv[index + 1];
}

function readJson(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
        return fallback;
    }
}

// A line number would make BASIC store the line rather than run it. A statement of MaxLineLength or more cannot be
// tokenised as a line of a program, which the verdict needs.
const runnable = text => text.length < MaxLineLength && !/^\s*\d/.test(text);

const isCovered = (spans, [start, end]) =>
    Array.from({length: end - start}, (_, i) => start + i).every(at =>
        spans.some(([from, to]) => from <= at && at < to),
    );

// For each text, the ROM's verdict and its tokenisation (null if it cannot be run).
async function romVerdicts(texts) {
    const cacheFile = path.join(OutDir, "rom.json");
    const cache = readJson(cacheFile, {});
    const missing = [...new Set(texts.filter(text => !(text in cache)))];
    if (missing.length) {
        const rom = await createRom(Master ? "Master" : undefined);
        const start = Date.now();
        for (const text of missing) {
            cache[text] = runnable(text)
                ? {...(await rom.judge(text)), tokens: await rom.tokenise(text)}
                : {timeout: true, tokens: null};
        }
        rom.destroy();
        const seconds = (Date.now() - start) / 1000;
        console.log(
            `ROM: ${missing.length} statements in ${seconds.toFixed(1)}s (${Math.round(missing.length / seconds)}/s)`,
        );
        fs.writeFileSync(cacheFile, JSON.stringify(cache));
    }
    return texts.map(text => cache[text]);
}

// For each text: its invalid tokens as [start, end], and the spans of its problems that are unfinished, stricter than
// the ROM on purpose, or text the ROM ignores (junk after an assembler instruction or an ON target); and whether it is lenient on
// purpose, which is where it read a COLOR as COLOUR, which BASIC II does not. A span is empty where the line ends and
// the missing text goes; `deliberateEnds` are the unfinished ones that are also stricter (the empty target at the end
// of an ON ... PROC list, which the ROM runs if the value picks another target).
function highlighterVerdicts(texts) {
    return texts.map(text => {
        const tokens = highlightLine(text, dialect).tokens.filter(
            (token, i, all) => i === 0 || token.type !== all[i - 1].type,
        );
        const invalid = tokens.flatMap((token, i) =>
            token.type.includes("invalid")
                ? [[token.offset, i + 1 < tokens.length ? tokens[i + 1].offset : text.length]]
                : [],
        );
        const problems = programProblems(readLines(text, dialect));
        const spans = field => problems.flatMap(p => (p[field] ? [[p.start, p.end]] : []));
        const [reading] = readLines(text, dialect);
        return {
            lenient: reading.colors.length > 0,
            invalid,
            unfinished: spans("unfinished"),
            deliberateEnds: problems.flatMap(p =>
                p.unfinished && p.stricter ? [[p.start, p.end]] : [],
            ),
            stricter: spans("stricter"),
            ignored: spans("code"),
        };
    });
}

// The invalid tokens outside the text that BASIC skipped, if given its tokenisation.
function readMarks(text, invalid, tokens) {
    const ranges = tokens && unreadRanges(text, tokens);
    return invalid.filter(([start, end]) => !isUnread(ranges, start, end));
}

// Where the ROM ran a statement that is still marked invalid, the ROM is asked whether it reads the mark at all: the
// statement is cut there and "}", which BASIC never accepts, put in its place. If BASIC still runs it, the mark is
// in text BASIC never reads, and the next one is tried. The first mark left is kept as `field` of the result.
async function dropMarksNeverRead(results, marks, field) {
    let pending = results.flatMap((r, i) => (r.rom === "valid" && marks[i].length ? [i] : []));
    while (pending.length) {
        const cut = await romVerdicts(
            pending.map(i => `${results[i].text.slice(0, marks[i][0][0])}}`),
        );
        pending = pending.filter((i, n) => {
            if (cut[n].timeout || cut[n].error !== null) return false;
            marks[i].shift();
            return marks[i].length > 0;
        });
    }
    results.forEach((r, i) => (r[field] = marks[i].length ? r.text.slice(...marks[i][0]) : null));
}

function romClass(verdict) {
    if (verdict.timeout || (verdict.error !== null && !SyntaxErrors.has(verdict.error)))
        return "inconclusive";
    return verdict.error === null ? "valid" : "syntax error";
}

function report(results, examples) {
    const count = filter => results.filter(filter).length;
    const conclusive = results.filter(r => r.rom !== "inconclusive");
    const agree = count(
        r =>
            r.rom !== "inconclusive" &&
            (r.rom === "valid" ? r.invalid === null && !r.unfinished : r.invalid || r.unfinished),
    );
    console.log(
        `${results.length} statements: ${conclusive.length} conclusive on the ROM ` +
            `(${count(r => r.rom === "valid")} valid, ${count(r => r.rom === "syntax error")} syntax errors), ` +
            `${count(r => r.rom === "inconclusive")} inconclusive`,
    );
    console.log(
        `Agreement on conclusive statements: ${agree}/${conclusive.length} ` +
            `(${((100 * agree) / conclusive.length).toFixed(1)}%)`,
    );
    const kinds = [
        [
            "FALSE-VALID (the ROM rejects it, nothing highlighted invalid)",
            r => r.rom === "syntax error" && !r.invalid && !r.unfinished && !r.lenient,
        ],
        [
            "LENIENT (the ROM rejects it, accepted on purpose as COLOR for COLOUR; see docs/rom-deviations.md)",
            r => r.rom === "syntax error" && !r.invalid && !r.unfinished && r.lenient,
        ],
        [
            "FALSE-INVALID (the ROM accepts it, highlighted invalid)",
            r => r.rom === "valid" && r.invalid,
        ],
        [
            "STRICTER (the ROM accepts it, highlighted invalid on purpose; see docs/rom-deviations.md)",
            r => r.rom === "valid" && r.stricter,
        ],
        [
            "UNFINISHED-BUT-VALID (the ROM accepts it, shown as ending too soon)",
            r => r.rom === "valid" && r.unfinished,
        ],
        [
            "UNFINISHED (the ROM rejects it, only because the line ends too soon; agreed)",
            r => r.rom === "syntax error" && !r.invalid && r.unfinished,
        ],
    ];
    for (const [title, test] of kinds) {
        const wrong = results.filter(test);
        console.log(`\n${title}: ${wrong.length}`);
        const byShape = new Map();
        for (const r of wrong) byShape.set(r.shape, [...(byShape.get(r.shape) || []), r]);
        for (const [shape, rs] of [...byShape].sort((a, b) => b[1].length - a[1].length)) {
            const total = count(r => r.shape === shape && r.rom !== "inconclusive");
            console.log(
                `  ${String(rs.length).padStart(5)} of ${String(total).padEnd(5)} ${shape}`,
            );
            for (const r of rs.slice(0, examples)) {
                const why = r.invalid
                    ? `invalid: ${JSON.stringify(r.invalid)}`
                    : r.stricter
                      ? `on purpose: ${JSON.stringify(r.stricter)}`
                      : r.unfinished && r.rom === "valid"
                        ? "unfinished"
                        : r.message;
                console.log(`          ${r.text.padEnd(32)} ${why}`);
            }
        }
    }
}

async function main() {
    fs.mkdirSync(OutDir, {recursive: true});
    const statements = generate({
        seed: Number(option("seed", 1)),
        count: Number(option("count", 3000)),
    });
    if (Master)
        statements.push(
            ...generateBasicIV({
                seed: Number(option("seed", 1)),
                count: Number(option("count", 3000)),
            }),
        );
    else statements.push(...generateColor());
    const extra = option("input", null);
    if (extra) statements.push(...readJson(extra, []));
    const texts = statements.map(s => s.text);
    const rom = await romVerdicts(texts);
    const highlighted = highlighterVerdicts(texts);
    const results = statements.map((s, i) => ({
        ...s,
        lenient: highlighted[i].lenient,
        rom: runnable(s.text) ? romClass(rom[i]) : "inconclusive",
        message: rom[i].timeout ? "(timeout)" : rom[i].message || null,
    }));
    const romTokens = i => (results[i].rom === "valid" ? rom[i].tokens : null);
    const marks = results.map((r, i) => readMarks(r.text, highlighted[i].invalid, romTokens(i)));
    // Where the ROM runs a statement, the marks that are deliberate are kept apart from the others.
    const onPurpose = results.map((r, i) =>
        r.rom === "valid" ? marks[i].filter(mark => isCovered(highlighted[i].stricter, mark)) : [],
    );
    marks.forEach((list, i) => (marks[i] = list.filter(mark => !onPurpose[i].includes(mark))));
    await dropMarksNeverRead(results, marks, "invalid");
    // Text the ROM ignores on purpose cannot be tested by cutting the statement there, as the cut is ignored too.
    const ignored = onPurpose.map((list, i) =>
        list.filter(mark => isCovered(highlighted[i].ignored, mark)),
    );
    onPurpose.forEach(
        (list, i) => (onPurpose[i] = list.filter(mark => !ignored[i].includes(mark))),
    );
    await dropMarksNeverRead(results, onPurpose, "stricter");
    results.forEach((r, i) => {
        if (!r.stricter && ignored[i].length) r.stricter = r.text.slice(...ignored[i][0]);
    });
    results.forEach((r, i) => {
        const ends = r.invalid ? [] : readMarks(r.text, highlighted[i].unfinished, romTokens(i));
        const deliberate = ([start, end]) =>
            highlighted[i].deliberateEnds.some(([from, to]) => from === start && to === end);
        // Where the ROM runs the statement, an end that is stricter on purpose is that, not a line that ends too soon.
        // Only the ON ... PROC list reaches this: unread.mjs already covers the empty target of a GOTO or GOSUB list.
        const onlyDeliberate = r.rom === "valid" && ends.length > 0 && ends.every(deliberate);
        r.unfinished = ends.length > 0 && !onlyDeliberate;
        if (onlyDeliberate && !r.stricter) r.stricter = "end of line";
    });
    fs.writeFileSync(path.join(OutDir, "results.json"), JSON.stringify(results, null, 1));
    report(results, option("summary", false) ? 0 : Number(option("examples", 3)));
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
