import $ from "jquery";
import {
    editor as monacoEditor,
    KeyCode,
    KeyMod,
    MarkerSeverity,
} from "monaco-editor/editor/editor.api";
import "monaco-editor/editor/contrib/hover/browser/hoverContribution";
import "monaco-editor/editor/contrib/codeAction/browser/codeActionContributions";

import {Emulator} from "./emulator";
import {BasicDebugger} from "./basic-debugger";
import {PrinterTab} from "./printer-tab";
import {SaveMemory} from "./save-memory";
import {wrapTab} from "./wrap-tab";
import Examples from "./examples.yaml";
import {abbreviateCode, expandCode} from "./expand-code";
import {partialDetokenise} from "./detokenise";
import {acceptDroppedFiles, programFile, programFromFile} from "./load-file";
import {owletText} from "./tokens";
import {firstLineBeyond, fitsBasicV, lineFits, programLineCount, tokeniserFor} from "./tokeniser";
import {encode} from "base2048";
import "./owlet-editor.less";
import {
    getSyntaxMarkers,
    getWarnings,
    LanguageId,
    rebuildBracketPairs,
    registerBbcBasicLanguage,
    setTypingPoint,
    withoutCodes,
} from "./bbcbasic";
import {registerCompletions} from "./completions";
import {registerOccurrences} from "./occurrences";
import * as models from "jsbeeb/web";
import {dialectFor} from "./parser/dialect";
import {problemCount} from "./problem-count";
import {getLineNumberMarkers} from "./line-numbers";
import {
    Choices,
    DefaultMachine,
    choiceFor,
    choiceOf,
    labelOf,
    modelQuery,
    withMachine,
} from "./machines";
import {followImplicitLineNumbers} from "./renumber";
import {
    closeMarkerWidget,
    dismissFixedProblem,
    fitMarkerWidgetToWrappedMessage,
    closeStaleProblemWidgetWhenIdle,
    markerWidgetLine,
} from "./marker-widget";
import {tapeImage} from "./tape-export";
import {discImage} from "./disc-export";
import {createVduReference} from "./vdu-reference";
import {describeBuild} from "./version";

const TweetMaximum = 500;
const StateVersion = 1;
const SyntaxMarkerDelayMs = 500;
const IdleRecheckMs = 3000;
// The owner of the markers for what stopped the program when it was last run.
const RunMarkers = "updateProgram";

function defaultLineNumber(line) {
    return line * 10;
}

/**
 * The browser does not scroll the page for a cursor the editor has moved off the screen, or, in portrait, behind the
 * toolbar fixed over the bottom of it, so this does.
 */
function keepCursorOnScreen(editor) {
    const toolbar = document.getElementById("editor_toolbar");
    editor.onDidChangeCursorPosition(() => {
        if (!editor.hasTextFocus()) return;
        // After Monaco has scrolled the cursor into its own view.
        requestAnimationFrame(() => {
            const cursor = editor.getScrolledVisiblePosition(editor.getPosition());
            if (!cursor) return;
            const top = editor.getDomNode().getBoundingClientRect().top + cursor.top;
            const bottom =
                getComputedStyle(toolbar).position === "fixed"
                    ? toolbar.getBoundingClientRect().top
                    : window.innerHeight;
            if (top < 0) window.scrollBy(0, top);
            else if (top + cursor.height > bottom) window.scrollBy(0, top + cursor.height - bottom);
        });
    });
}

let lastDownloadUrl;

function downloadBlob(blob, name) {
    // Nothing says when a download has finished with its URL, so each is kept until the next one.
    if (lastDownloadUrl) window.URL.revokeObjectURL(lastDownloadUrl);
    lastDownloadUrl = window.URL.createObjectURL(blob);
    // Never added to the page, so nothing else there sees the click.
    const link = document.createElement("a");
    link.href = lastDownloadUrl;
    link.download = name;
    link.click();
}

export class OwletEditor {
    constructor(onChangeHandler, onMachineChangeHandler) {
        const editorPane = $("#editor");
        this.editStatus = $("#edit_status");
        this.problems = $("#problems").on("click", () => {
            this.editor.focus();
            this.editor.trigger("problems", "editor.action.marker.next", null);
        });
        const build = describeBuild(
            import.meta.env.OWLET_GIT_SHA,
            import.meta.env.OWLET_BUILD_DATE,
        );
        $("#version").append(
            build.url ? $("<a>").attr("href", build.url).text(build.label) : build.label,
        );
        this.fileLoads = 0;
        this.onChangeHandler = onChangeHandler;
        this.onMachineChangeHandler = onMachineChangeHandler;

        // The emulator starts on the default machine; setMachine changes the dialect when another is chosen.
        this.dialect = dialectFor(models.findModel(DefaultMachine));
        this.registerLanguage();

        monacoEditor.defineTheme("bbcbasicTheme", {
            base: "vs-dark",
            inherit: true,
            colors: {},
            rules: [
                {token: "variable", foreground: "bb8844"},
                {token: "number", foreground: "22bb88"},
                {token: "number.hex", fontStyle: "bold"},
                {token: "number.float", fontStyle: "italic"},
                {token: "constant.linenum", foreground: "44eeaa"},
                {token: "keyword.oscli", foreground: "bb66bb"},
                {token: "keyword.directive", fontStyle: "bold"},
            ],
        });

        this.editor = monacoEditor.create(editorPane[0], {
            value: "",
            minimap: {
                enabled: false,
            },
            // Enter would replace a name that begins a keyword, as A at the end of PRINT A becomes ABS; Tab accepts.
            acceptSuggestionOnEnter: "off",
            wordBasedSuggestions: "off",
            lineNumbers: defaultLineNumber,
            language: LanguageId,
            theme: "bbcbasicTheme",
            renderWhitespace: "none", // seems to fix odd space/font interaction
            fontSize: 16,
            scrollBeyondLastLine: false,
            wordWrap: "on",
            lineDecorationsWidth: 0,
            automaticLayout: true,
        });

        this.editor.addAction({
            id: "execute-basic",
            label: "Run",
            keybindings: [KeyMod.CtrlCmd | KeyCode.Enter],
            keybindingContext: null,
            contextMenuGroupId: "navigation",
            contextMenuOrder: 1.5,
            run: () => this.updateProgram(),
        });

        this.editor.addAction({
            id: "expand-code",
            label: "Expand code",
            keybindings: [KeyMod.CtrlCmd | KeyCode.KeyE],
            keybindingContext: null,
            contextMenuGroupId: "navigation",
            contextMenuOrder: 1.5,
            run: () => this.expandCode(),
        });

        this.editor.addAction({
            id: "abbreviate-code",
            label: "Abbreviate code",
            keybindings: [KeyMod.Alt | KeyCode.KeyA],
            keybindingContext: null,
            contextMenuGroupId: "navigation",
            contextMenuOrder: 1.5,
            run: () => this.abbreviateCode(),
        });

        // Alt+F8 and Ctrl+. are often intercepted outside the page (the problem hover advertises them); these come
        // later, so the hover footer shows them instead.
        monacoEditor.addKeybindingRules([
            {
                keybinding: KeyMod.Alt | KeyCode.Enter,
                command: "editor.action.quickFix",
                when: "editorTextFocus",
            },
            {keybinding: KeyCode.F8, command: "editor.action.marker.next", when: "editorFocus"},
        ]);

        this.followLineNumbers = followImplicitLineNumbers(this.editor, this.dialect);
        this.unsentLines = this.editor.createDecorationsCollection();
        this.greyUnsentLines();
        fitMarkerWidgetToWrappedMessage(this.editor);
        closeStaleProblemWidgetWhenIdle(this.editor);
        keepCursorOnScreen(this.editor);
        // An unfinished line is not marked while the cursor is on it, so moving off it marks it, unless an edit has the
        // markers about to be made anyway. This waits for a microtask because Monaco moves the cursor to a problem
        // before it has the widget there.
        this.editor.onDidChangeCursorPosition(({position}) => {
            if (this.typingEdited || position.lineNumber !== this.typingPoint?.lineNumber)
                this.followTyping();
            if (!this.syntaxTimer && position.lineNumber !== this.syntaxCursorLine)
                queueMicrotask(() => {
                    if (
                        !this.syntaxTimer &&
                        this.editor.getPosition().lineNumber !== this.syntaxCursorLine
                    )
                        this.showSyntaxMarkers();
                });
        });
        this.editor.getModel().onDidChangeContent(() => {
            this.typingEdited = true;
            queueMicrotask(() => {
                if (this.typingEdited) this.followTyping();
            });
            const basicText = this.getBasicText();
            this.onChangeHandler(basicText);
            this.lineNumberDetect(basicText);
            this.greyUnsentLines();
            this.updateStatus(basicText);
            this.updateWarnings();
            this.updateSyntaxMarkers();
        });

        this.emulator = new Emulator($("#emulator"));
        this.saveMemory = new SaveMemory(this.emulator);
        this.printerTab = new PrinterTab(this.emulator);
        for (const modal of document.querySelectorAll("dialog.modal")) wrapTab(modal);
        this.emulator.onRunningChange = running => this.showRunning(running);
        this.basicDebugger = new BasicDebugger(this.editor, this.emulator, () => this.dialect);

        this.examples = {};
        for (const example of Examples.examples) this.addExample(example);
    }

    static stateForBasicProgram(program, choice = DefaultMachine) {
        return withMachine({v: StateVersion, program: program}, choice);
    }

    static decodeStateString(stateString, fixup = true) {
        try {
            const state = JSON.parse(decodeURIComponent(stateString));
            if (state.v !== 3 && state.v !== 1) return null;
            return state;
        } catch (e) {
            if (e instanceof URIError && fixup) {
                // URLs shared on Discord lose the "%25" that encodes a literal "%". Handle this as best we can.
                // See https://github.com/mattgodbolt/owlet-editor/issues/103
                const fixupRegex = /%([^0-9A-F][^0-9A-F]?)/g;
                return OwletEditor.decodeStateString(
                    stateString.replaceAll(fixupRegex, "%25$1"),
                    false,
                );
            }
            return null;
        }
    }

    chooseExample(id) {
        const example = this.examples[id];
        if (example.basic) {
            this.updateEditorText(example.basic, "load example");
            this.updateProgram();
        }
    }

    updateWarnings() {
        const model = this.editor.getModel();
        monacoEditor.setModelMarkers(
            model,
            "warnings",
            withoutCodes(getWarnings(model.getValue(), this.dialect)),
        );
    }

    // The line being typed is the one the cursor is on after an edit, until the cursor leaves it. Monaco reports the
    // cursor's move after the edit, and before its own listeners colour the line again (suggestions do, as you type);
    // an edit that leaves the cursor where it was (Delete) reports no move, and is followed once it is done.
    followTyping() {
        const edited = this.typingEdited;
        this.typingEdited = false;
        const model = this.editor.getModel();
        const {lineNumber, column} = this.editor.getPosition();
        if (!edited && lineNumber === this.typingPoint?.lineNumber) return;
        const text = edited ? model.getLineContent(lineNumber) : null;
        this.typingPoint = edited ? {lineNumber, text, column: column - 1} : null;
        setTypingPoint(model, this.typingPoint);
    }

    // The markers for lines that end too soon, and for lines that are not there yet, would be wrong while the line is
    // still being typed, so they come only after the typing stops. The old ones stay until then; Monaco moves them
    // along with the text.
    updateSyntaxMarkers() {
        this.readAsWritten = false;
        clearTimeout(this.syntaxTimer);
        this.syntaxTimer = setTimeout(() => this.showSyntaxMarkers(), SyntaxMarkerDelayMs);
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.recheckWhenIdle(), IdleRecheckMs);
    }

    // After IdleRecheckMs without an edit the line is read as it stands, as if the cursor had left it, until the next edit.
    recheckWhenIdle() {
        this.readAsWritten = true;
        this.typingEdited = false;
        this.typingPoint = null;
        setTypingPoint(this.editor.getModel(), null);
        this.showSyntaxMarkers();
    }

    showSyntaxMarkers() {
        clearTimeout(this.syntaxTimer);
        this.syntaxTimer = null;
        const model = this.editor.getModel();
        this.syntaxCursorLine = this.editor.getPosition().lineNumber;
        const cursorLine = this.readAsWritten ? 0 : this.syntaxCursorLine;
        const text = model.getValue();
        const {lineNumber, column} = this.typingPoint ?? {};
        const typingAt = lineNumber === cursorLine ? column : null;
        // The line the problem widget is open on keeps its marker, or the widget would be taken for one whose problem has gone.
        const shownLine = markerWidgetLine(this.editor);
        const syntax = getSyntaxMarkers(text, this.dialect, cursorLine, typingAt, shownLine);
        const lineNumbers = getLineNumberMarkers(
            text,
            this.dialect,
            shownLine === cursorLine ? 0 : cursorLine,
        );
        monacoEditor.setModelMarkers(model, "syntax", withoutCodes(syntax));
        monacoEditor.setModelMarkers(model, "lineNumbers", lineNumbers);
        const warnings = getWarnings(text, this.dialect);
        const running = monacoEditor.getModelMarkers({resource: model.uri, owner: RunMarkers});
        const summary = problemCount({syntax, lineNumbers, running, warnings});
        const [first] = [...syntax, ...lineNumbers, ...running, ...warnings].sort(
            (a, b) => a.startLineNumber - b.startLineNumber || a.startColumn - b.startColumn,
        );
        this.problems
            .prop("hidden", !summary)
            .text(summary)
            .attr("title", first?.message ?? "");
        dismissFixedProblem(this.editor);
    }

    updateEditorText(newText, updateType) {
        if (updateType) {
            this.editor.pushUndoStop();
            const previousSelections = this.editor.getSelections();
            this.editor.executeEdits(
                updateType,
                [
                    {
                        range: this.editor.getModel().getFullModelRange(),
                        text: newText,
                    },
                ],
                previousSelections,
            );
            this.editor.pushUndoStop();
            // Monaco colours the lines of a replaced text in idle time, which a running emulator can leave it no
            // chance of, so the whole text is coloured here.
            this.editor
                .getModel()
                .tokenization.forceTokenization(this.editor.getModel().getLineCount());
            closeMarkerWidget(this.editor);
        } else {
            this.setProgram(newText);
        }
    }

    setProgram(text) {
        const model = this.editor.getModel();
        model.setValue(text);
        closeMarkerWidget(this.editor);
        rebuildBracketPairs(model);
    }

    addExample(example) {
        this.examples[example.id] = example;

        const $examples = $("#examples");
        const newElem = $examples
            .find("div.template")
            .clone()
            .removeClass("template")
            .addClass("example")
            .click(() => this.chooseExample(example.id))
            .appendTo($examples);

        if (example.link) newElem.click(() => (window.location.href = example.link));

        newElem.find(".thumb").attr("src", example.thumb);
        newElem.find(".name").text(example.name);
        newElem.find(".description").text(example.description);
        if (example.basic)
            newElem.find(".code").text(example.basic.split("\n").slice(0, 3).join("\n"));
    }

    toStateString(basicText) {
        const state = OwletEditor.stateForBasicProgram(basicText, this.choice);
        return encodeURIComponent(JSON.stringify(state))
            .replace(/[(]/g, "%28")
            .replace(/[)]/g, "%29");
    }

    async setState(state) {
        // Turn invisible characters into equivalent visible ones.
        const basic = owletText(state.program).replace(/[\u201c\u201d]/g, '"'); // BBCMicrobot normalises smartquotes like this.
        this.setProgram(basic);
        this.selectView("screen");

        if (state.mode > 1) {
            // A snapshot from bbcmicrobot is of a Model B.
            if (this.setMachine(DefaultMachine)) await this.emulator.initialise();
            //  Load BBC Micro state snapshot
            await this.updateProgram();
            this.emulator.pause();
            this.emulator.snapshot.load(state.state, this.emulator.beeb);
            this.emulator.setTotalCycles(this.emulator.cyclesPerSecond * 60 * 60 * 3);
            this.emulator.start();
        } else {
            this.setMachine(choiceOf(state));
            await this.emulator.initialise();
            this.updateProgram();
        }
    }

    registerLanguage() {
        registerBbcBasicLanguage(this.dialect);
        registerOccurrences(this.dialect);
        registerCompletions(this.dialect);
    }

    /** Has the editor read BBC BASIC as the chosen machine's BASIC does. */
    useDialect(dialect) {
        if (dialect === this.dialect) return;
        this.dialect = dialect;
        this.registerLanguage();
        this.followLineNumbers.dispose();
        this.followLineNumbers = followImplicitLineNumbers(this.editor, dialect);
    }

    /** The menu choice the emulator is on. */
    get choice() {
        return choiceFor(this.emulator.machine, this.emulator.useGxr);
    }

    /** Chooses the machine the emulator builds next, and its BASIC for the editor; returns whether it changed. */
    setMachine(choice) {
        const {machine, gxr} = Choices[choice];
        const changed = this.emulator.setMachine(machine, gxr);
        $("#machine").val(choice);
        // The snapshot beebjit sends is of a Model B, with or without the GXR.
        const sendable = machine === DefaultMachine;
        $("#rocket")
            .prop("disabled", !sendable)
            .attr("title", sendable ? "send to beebjit" : "bbcmicrobot snapshots are of a Model B");
        this.useDialect(dialectFor(this.emulator.model, this.emulator.useGxr));
        this.updateWarnings();
        this.showSyntaxMarkers();
        this.onMachineChangeHandler(choice);
        return changed;
    }

    async chooseMachine(choice) {
        const $machine = $("#machine").prop("disabled", true);
        const previous = this.choice;
        try {
            this.setMachine(choice);
            await this.emulator.initialise();
            this.run();
        } catch (e) {
            // The machine that was running goes on.
            this.setMachine(previous);
            throw e;
        } finally {
            $machine.prop("disabled", false);
        }
    }

    /** Replaces the program with the one in `file`, which Ctrl+Z undoes. */
    async loadFile(file) {
        // A file slow to read, as from a network share, must not replace one chosen after it.
        const load = ++this.fileLoads;
        let program, problem;
        try {
            program = await programFromFile(file, this.dialect);
        } catch (e) {
            problem = `Could not load ${file.name}: ${e.message}.`;
        }
        if (load !== this.fileLoads) return;
        if (program) {
            this.updateEditorText(program.text, "load file");
            this.editor.setPosition({lineNumber: 1, column: 1});
            this.editor.revealLine(1);
        }
        this.editor.focus();
        const message = problem ?? program.note;
        if (message)
            this.editor
                .getContribution("editor.contrib.messageController")
                .showMessage(message, this.editor.getPosition());
    }

    run() {
        this.updateProgram();
        this.emulator.pause();
        this.selectView("screen");
    }

    lineNumberDetect(text) {
        if (/^\s*\d+/.test(text)) {
            this.editor.updateOptions({lineNumbers: "off"});
        } else {
            this.editor.updateOptions({lineNumbers: defaultLineNumber});
        }
    }

    // Monaco greys the line number of an empty last line. Grey the numbers of all the blank lines at the end of the
    // program, as none of those lines is sent to the emulator.
    greyUnsentLines() {
        const lines = this.editor.getModel().getLinesContent();
        const sent = programLineCount(lines);
        this.unsentLines.set(
            lines.slice(sent).map((line, i) => ({
                range: {
                    startLineNumber: sent + i + 1,
                    startColumn: 1,
                    endLineNumber: sent + i + 1,
                    endColumn: 1,
                },
                options: {lineNumberClassName: "dimmed-line-number"},
            })),
        );
    }

    getBasicText() {
        // We strip leading text here to avoid issues with any tokenisers that
        // aren't expecting any. This does mean "getBasicText()" doesn't round-trip
        // back; we lose the leading spaces. That's _probably_ a feature.
        // Added for #31.
        return this.editor
            .getModel()
            .getLinesContent()
            .map(line => line.trimStart())
            .join("\n");
    }

    /** The tokeniser of the chosen machine's BASIC. */
    get tokeniser() {
        return tokeniserFor(this.emulator.model);
    }

    tryGetTokenisedText() {
        try {
            return this.tokeniser.tokenise(this.getBasicText());
        } catch (e) {
            return null;
        }
    }

    async updateProgram() {
        const tokenised = this.tryGetTokenisedText();
        const model = this.editor.getModel();
        const markers = [];
        if (tokenised) {
            const version = model.getVersionId();
            const room = await this.emulator.runProgram(tokenised);
            // The program may have been edited meanwhile, and its lines be elsewhere.
            if (room !== null && tokenised.length > room && model.getVersionId() === version) {
                const lineNumber = firstLineBeyond(tokenised, room);
                markers.push({
                    severity: MarkerSeverity.Error,
                    message: `The program is too big to run: it is ${tokenised.length} bytes once tokenised and there is room for ${room}, which runs out at this line (BASIC: No room)`,
                    startLineNumber: lineNumber,
                    startColumn: 1,
                    endLineNumber: lineNumber,
                    endColumn: model.getLineMaxColumn(lineNumber),
                });
            }
        } else {
            // Try and find the lines that are too long. The line number markers show any numbered too high.
            const numLines = this.editor.getModel().getLineCount();
            for (let lineNum = 1; lineNum <= numLines; ++lineNum) {
                if (!lineFits(this.tokeniser, this.editor.getModel().getLineContent(lineNum))) {
                    markers.push({
                        severity: MarkerSeverity.Error,
                        message: "Unable to tokenise line - too many characters?",
                        startLineNumber: lineNum,
                        startColumn: 0,
                        endLineNumber: lineNum,
                        endColumn: Infinity,
                    });
                }
            }
        }
        monacoEditor.setModelMarkers(model, RunMarkers, markers);
        this.showSyntaxMarkers();
    }

    updateStatus(basicText) {
        let outputProgram = basicText;
        this.editStatus
            .find(".count")
            .text(`${outputProgram.length}`)
            .toggleClass("too_long", outputProgram.length > TweetMaximum);
    }

    /**
     * Shows on the screen button whether the emulator is running, however it got so: the icon and colour are the state,
     * the name is what a click does.
     */
    showRunning(running) {
        const click = !running ? "resume" : this.view === "screen" ? "pause" : "show";
        $("#screen-button").attr({
            "data-state": running ? "running" : "paused",
            "aria-label": `${click[0].toUpperCase()}${click.slice(1)} the emulator`,
            title: `Emulator ${running ? "running" : "paused"}: click to ${click} it`,
        });
    }

    /**
     * Shows `selected` in the emulator's pane, pausing the emulator unless that is its screen (which pauses only when chosen
     * again) or the Printer tab, which leaves it as it was so that a program can be watched printing.
     */
    selectView(selected) {
        const again = selected === this.view;
        this.view = selected;
        if (selected === "screen") {
            if (again && this.emulator.running) this.emulator.pause();
            else this.emulator.start();
        } else if (selected !== "printer") {
            this.emulator.pause();
        }

        for (const element of ["screen", "about", "examples", "reference", "printer"]) {
            $(`#${element}`).toggle(element === selected);
            $(`#${element}-button`)
                .toggleClass("selected", element === selected)
                .attr("aria-current", element === selected ? "page" : null);
        }
        this.basicDebugger.setScreenShown(selected === "screen");
        this.printerTab.setShown(selected === "printer");
        this.showRunning(this.emulator.running);
    }

    /** Shows `view`, or goes back to the screen if it is already shown. */
    toggleView(view) {
        this.selectView(this.view === view ? "screen" : view);
    }

    share() {
        const shareModal = document.getElementById("share");
        const copyText = document.getElementById("copyText");
        shareModal.showModal();
        // A link made with the sound on asks for it, though the browser still needs a click to allow it.
        const sound = this.emulator.sound.isOn ? "?sound" : "";
        copyText.value = `${location.origin}/${sound}#${this.toStateString(this.getBasicText())}`;
    }

    /** Downloads the program as text, which Load reads back unchanged. */
    saveProgram() {
        // Not getBasicText(), which loses the indentation.
        const text = this.editor.getModel().getLinesContent().join("\n");
        downloadBlob(new Blob([programFile(text)]), "program.bas");
    }

    abbreviateCode() {
        this.updateEditorText(abbreviateCode(this.getBasicText(), this.dialect), "abbreviate code");
    }

    expandCode() {
        const fits = line => lineFits(this.tokeniser, line);
        this.updateEditorText(expandCode(this.getBasicText(), this.dialect, fits), "expand code");
    }

    tokenise() {
        const rawTokenised = this.tryGetTokenisedText();
        if (!rawTokenised) {
            // TODO, something went wrong.
            return;
        }
        this.updateEditorText(
            partialDetokenise(rawTokenised, this.dialect, this.getBasicText()),
            "tokenise",
        );
    }

    copy() {
        const copyText = document.getElementById("copyText");
        copyText.select();
        copyText.setSelectionRange(0, 99999); // For mobile devices
        document.execCommand("copy");
    }

    closeModal() {
        document.getElementById("share").close();
        this.saveMemory.close();
    }

    codeToTweet() {
        let text = this.getBasicText();
        if (text.length > TweetMaximum) {
            text = encode(text.split("").map(c => c.charCodeAt(0)));
        }
        return encodeURIComponent(text);
    }

    toggleSound() {
        const {sound} = this.emulator;
        if (sound.isOn) sound.disable();
        else sound.enable();
    }

    showSound(state) {
        const $sound = $("#sound");
        const labels = {
            off: ["Sound off", "Turn sound on"],
            armed: [
                "Click for sound",
                "Sound is on its way: click anywhere or press a key to turn it on",
            ],
            on: ["Sound on", "Turn sound off"],
            unavailable: [
                "No sound",
                `Sound is not available: ${this.emulator.sound.failure}${this.emulator.sound.retryable ? ". Click to try again" : ""}`,
            ],
        };
        const [label, title] = labels[state];
        // The name is the words on the button (and stays when portrait hides them), so "click Sound off" matches it;
        // it says whether sound is on, so aria-pressed would only say it again.
        $sound.attr({
            "data-state": state,
            "aria-label": label,
            title,
        });
        $("#sound-label").text(label);
    }

    async rocket() {
        // The snapshot beebjit loads is of a Model B, whatever machine is running.
        if (this.emulator.machine !== DefaultMachine) return;
        this.updateProgram();
        const $rocket = $("#rocket");
        $rocket.addClass("backgroundAnimated");
        const program = await this.tokeniser.tokenise(this.getBasicText());
        await this.emulator.beebjit(program);
        $rocket.removeClass("backgroundAnimated");
    }

    async downloadDisc() {
        const program = await this.tokeniser.tokenise(this.getBasicText());
        downloadBlob(new Blob([discImage(program, this.emulator.beeb)]), "owletExport.ssd");
    }

    async openCassette() {
        let tokenized = await this.tokeniser.tokenise(this.getBasicText());

        let uef = btoa(String.fromCharCode.apply(null, tapeImage(tokenized, this.emulator.beeb)));
        uef = uef.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); // make URL safe base64

        window.open(`https://bbcmic.ro/tape/index.html?DATA=${uef}`, "_new");
    }

    /** Opens the program in the BBC Micro emulator at `site`, or marks its lines that stop it if BASIC cannot hold it. */
    openInEmulator(site) {
        if (this.tryGetTokenisedText()) {
            const gxr = this.emulator.hasGxr ? "&rom=gxr.rom" : "";
            const program = encodeURIComponent(this.getBasicText());
            window.open(
                `${site}?embedBasic=${program}${gxr}${modelQuery(this.emulator.machine)}`,
                "_blank",
            );
        } else {
            this.updateProgram();
        }
        this.closeModal();
    }

    openInArchimedes() {
        const program = this.getBasicText();
        if (fitsBasicV(program))
            window.open(`https://archi.medes.live/#basic=${encodeURIComponent(program)}`, "_blank");
        this.closeModal();
    }

    async initialise(initialState) {
        await this.emulator.initialise();

        const {sound} = this.emulator;
        sound.onChange = state => this.showSound(state);
        this.showSound(sound.state);
        // The button turns sound on itself, so a click on it is not also taken as the one that arms.
        sound.ignore = event =>
            event.target instanceof Element && event.target.closest("#sound") !== null;
        const actions = {
            run: () => this.run(),
            new: () => this.updateEditorText("", "new"),
            load: () => $("#load-file").trigger("click"),
            tokenise: () => this.tokenise(),
            abbreviate: () => this.abbreviateCode(),
            expand: () => this.expandCode(),
            share: () => this.share(),
            save: () => this.saveProgram(),
            memory: () => this.saveMemory.open(),

            emulator: () => this.selectView("screen"),
            examples: () => this.selectView("examples"),
            about: () => this.selectView("about"),
            reference: () => this.toggleView("reference"),
            printer: () => this.toggleView("printer"),
            copyPrinter: () => this.printerTab.copy(),
            clearPrinter: () => this.emulator.clearPrinter(),

            virtualbeeb: () => this.openInEmulator("https://virtual.bbcmic.ro/"),
            jsbeeb: () => this.openInEmulator("https://bbc.xania.org/"),
            archimedes: () => this.openInArchimedes(),
            rocket: () => this.rocket(),
            sound: () => this.toggleSound(),
            debug: () => this.basicDebugger.toggle(),
            beam: () => this.basicDebugger.toggleBeam(),
            copy: () => {
                this.copy();
                this.closeModal();
            },
            cassette: () => {
                this.openCassette();
                this.closeModal();
            },
            disc: () => {
                this.downloadDisc();
                this.closeModal();
            },
            tweet: () => {
                /* FIXME Automate posting to Mastodon?
                window.open(
                    `https://twitter.com/intent/tweet?screen_name=BBCmicrobot&text=${this.codeToTweet()}`,
                    "_new"
                );
                */
                this.closeModal();
            },
            copyMem: () => this.saveMemory.copy(),
            closeModal: () => this.closeModal(),
        };
        $("button[data-action]").click(e => actions[e.target.dataset.action]());
        const $machine = $("#machine");
        for (const choice of Object.keys(Choices))
            $("<option>").val(choice).text(labelOf(choice)).appendTo($machine);
        $machine.change(() => this.chooseMachine($machine.val()));

        $("#load-file").change(event => {
            const [file] = event.target.files;
            // So that choosing the same file again loads it again.
            event.target.value = "";
            if (file) this.loadFile(file);
        });
        acceptDroppedFiles(file => {
            // A dialog is in front of the editor.
            if (!document.querySelector("dialog[open]")) this.loadFile(file);
        });

        createVduReference($("#reference")[0]);

        this.setState(initialState);
    }
}
