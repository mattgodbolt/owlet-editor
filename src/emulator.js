import {AudioState, createAudio, createBeeb, findModel, KeyLayout} from "jsbeeb/web";
import {installBasic, readPointers} from "jsbeeb/basic";
import {keyCodes} from "jsbeeb/keymap";
import ResizeObserver from "resize-observer-polyfill";
import Snapshot from "./snapshot";
import {Sound, soundRequested} from "./sound";
import {DefaultMachine, Machines} from "./machines";
import {oneAtATime} from "./one-at-a-time";

// What of the picture's border is left off.
const Crop = {left: 115, top: 45, right: 130, bottom: 30};
// How much further right than the other modes' jsbeeb draws MODE 7.
const TeletextShift = 16;
const TeletextCrop = {
    ...Crop,
    left: Crop.left + TeletextShift,
    right: Crop.right - TeletextShift,
};
const urlParams = new URLSearchParams(window.location.search);

let beebjitIncoming = false;

// jsbeeb maps the keypad's Enter to the Master's keypad key, which a Model B lacks; Owlet has always made it Return.
const KeypadEnterAsReturn = [{host: "NUMPADENTER", key: "RETURN"}];
// Not one of jsbeeb's own ROMs, which the build finds through jsbeeb, so vite.config.mjs copies it from where make roms
// fetches it.
const GxrRomUrl = new URL(`${import.meta.env.BASE_URL}roms/gxr.rom`, window.location.href).href;

/** What Sound needs of jsbeeb's audio, which outlives each machine, and of the machine that is playing on it. */
class MachineAudio {
    constructor(audio) {
        this.audio = audio;
        this.ready = Promise.resolve();
        this.muted = true;
        this.beeb = null;
        this.fault = null;
        // Called when the machine's own sound could not be set up, which is known only after it is playing.
        this.onFault = null;
    }

    get audioContext() {
        return this.audio.context;
    }

    get noAudio() {
        return !this.audio.context || this.fault !== null;
    }

    get failure() {
        return this.audio.state === AudioState.noWorklet
            ? "No audio worklet API"
            : (this.audio.reason ?? this.fault);
    }

    tryResume() {
        return this.audio.resume();
    }

    play(beeb) {
        this.beeb = beeb;
        this.fault = null;
        beeb.sound.muted = this.muted;
        beeb.addEventListener("audiostate", ({state, reason}) => {
            if (state !== AudioState.failed || beeb !== this.beeb) return;
            this.fault = `The audio system could not be started (${reason})`;
            this.onFault?.();
        });
    }

    setMuted(muted) {
        this.muted = muted;
        if (this.beeb) this.beeb.sound.muted = muted;
    }

    mute() {
        this.setMuted(true);
    }

    unmute() {
        this.setMuted(false);
    }
}

class ScreenResizer {
    constructor(parent) {
        this.parent = parent;
        const {screen} = this;
        const origHeight = screen.height();
        const origWidth = screen.width();
        this.desiredAspectRatio = origWidth / origHeight;
        this.minHeight = origHeight / 4;
        this.minWidth = origWidth / 4;
        // The height at the bottom of the parent that a panel under the screen takes.
        this.reserved = 0;
        this.observer = new ResizeObserver(() => this.resizeScreen());
        this.observer.observe(this.parent[0]);
        this.resizeScreen();
    }

    get screen() {
        return this.parent.find(".screen");
    }

    resizeScreen() {
        const InnerBorder = 0;
        let width = Math.max(this.minWidth, this.parent.innerWidth() - InnerBorder);
        let height = Math.max(
            this.minHeight,
            this.parent.innerHeight() - InnerBorder - this.reserved,
        );
        if (width / height <= this.desiredAspectRatio) {
            height = width / this.desiredAspectRatio;
        } else {
            width = height * this.desiredAspectRatio;
        }
        this.screen.height(height).width(width);
    }
}

export class Emulator {
    constructor(root) {
        this.root = root;
        const screenParent = this.root.find(".screen").parent();
        // The latest whole frame's machine, the part of it the screen shows, and where the displayed area is in it.
        this.painted = null;
        this.beamShown = false;
        // The machine and cycle the beam was last painted at, so that a paused machine is not painted again.
        this.beamPaintedAt = null;
        this.emuStatus = document.getElementById("emu_status");
        this.resizer = new ScreenResizer(screenParent);
        this.loopStart = 60680000;
        this.loopLength = 6000000 + 320000;
        this.state = null;
        this.snapshot = new Snapshot();
        this.loop = !!urlParams.get("loop");
        this.showCoords = false; // coordinate display mode

        window.theEmulator = this;

        this.setMachine(DefaultMachine, true);

        this.audio = createAudio();
        this.machineAudio = new MachineAudio(this.audio);
        this.sound = new Sound(this.machineAudio);
        this.machineAudio.onFault = () => this.sound.audioFailed();
        // Armed now, before the browser can start the audio of its own accord, which a link that asked for sound
        // wants and anything else does not.
        if (soundRequested(window.location.search)) this.sound.arm();
        this.sound.reconcile();
        this.beeb = null;
        this.beebMachine = null;
        // Added to the cycles the machine has run, for one given the state of another that had run for longer.
        this.cyclesBefore = 0;

        screenParent.on("mousemove", ".screen", event => this.mouseMove(event));
        screenParent.on("mouseleave", ".screen", () => this.mouseLeave());
        // Ahead of the machine, which listens on the screen itself.
        screenParent[0].addEventListener("keydown", event => this.keyDown(event), true);
        setInterval(this.timer.bind(this), 1000);
        // Called on each animation frame, while something watches the machine.
        this.onFrame = null;
        // Called with `painted` as each of this machine's frames is painted, and when a paused one is shown to the beam.
        this.onPaint = null;
        // Called when a program is about to start on a machine that has just booted, or has been given a saved state.
        this.onProgramStart = null;
        // Called for each character printed, when the output is cleared, and for each new machine, whose printer is empty.
        this.onPrinterChange = null;
        this.onAnimFrame = () => this.frameFunc();
        this.ready = false;
        this.rebuilding = false;
        // Builds that overlapped could finish out of order, so each waits for the one before; each builds the machine
        // chosen when it starts, so the last chosen is the last built.
        this.initialise = oneAtATime(() => this.build());
    }

    /**
     * Chooses the machine, and whether it has the GXR ROM fitted, that the next initialise() builds; returns whether
     * that is a change. Both run at 2MHz, so the audio, which is built for one speed, carries on.
     */
    setMachine(machine, gxr) {
        if (machine === this.machine && gxr === this.useGxr) return false;
        this.machine = machine;
        this.useGxr = gxr;
        this.model = findModel(machine);
        // A snapshot to loop back to is of the machine it was taken on.
        this.state = null;
        return true;
    }

    /** The screen's canvas, looked up as jsbeeb puts a copy in its place if WebGL fails having claimed it. */
    get screen() {
        return this.root.find(".screen")[0];
    }

    get hasGxr() {
        // The GXR ROM is the Model B's; the Master's graphics extension is a different ROM, which Owlet does not have.
        return this.useGxr && !this.model.isMaster;
    }

    async build() {
        // The ROMs a machine is fitted with are fixed when it is built, so each initialise builds afresh. The last
        // machine goes on until the new one is ready, and for good if the new one fails.
        this.rebuilding = true;
        const machine = Machines[this.machine];
        try {
            const beeb = await createBeeb({
                canvas: this.screen,
                model: this.machine,
                start: false,
                audio: this.audio,
                fittings: {extraRoms: this.hasGxr ? [GxrRomUrl] : []},
                input: {
                    keyLayout: KeyLayout.natural,
                    keymap: this.model.isMaster ? [] : KeypadEnterAsReturn,
                    gamepads: () => [],
                    // Alt and a number types a character on some keyboards (# on a UK Mac), and is no shortcut here.
                    keepShortcuts: ".screen",
                },
                display: {crop: Crop, replaceCanvas: true},
                sound: {discNoise: false},
                // With no discs, a command that looks for one leaves the drive's motor on.
                loadWhileHidden: false,
            });
            this.beeb?.destroy();
            this.beeb = beeb;
            this.beebMachine = machine;
            this.cyclesBefore = 0;
            this.machineAudio.play(beeb);
            beeb.video.onFrame(frame => this.frame(beeb, frame));
            beeb.printer.addEventListener("output", () => this.onPrinterChange?.());
            this.onPrinterChange?.();
            beeb.addEventListener("error", ({error}) => {
                this.pause();
                reportError(error);
            });
            if (this.running) beeb.start();
            this.ready = true;
        } finally {
            this.rebuilding = false;
        }
    }

    get cyclesPerSecond() {
        return this.model.cyclesPerSecond;
    }

    get totalCycles() {
        return this.cyclesBefore + this.beeb.cycles;
    }

    setTotalCycles(cycles) {
        this.cyclesBefore = cycles - this.beeb.cycles;
    }

    timer() {
        if (this.beeb && !beebjitIncoming && !this.showCoords) {
            this.emuStatus.textContent = `${Math.floor(this.totalCycles / this.cyclesPerSecond)} s`;
        }
    }

    start() {
        if (this.running) return;
        this.running = true;
        this.sound.setRunning(true);
        this.beeb?.start();
        this.animate();
        this.onRunningChange?.(true);
    }

    pause() {
        this.running = false;
        this.beeb?.pause();
        this.sound.setRunning(false);
        this.onRunningChange?.(false);
    }

    async beebjit(tokenised) {
        this.pause();
        const {beeb} = this;

        beebjitIncoming = true;

        function myCounter() {
            this.emuStatus.innerHTML += ".";
            if (this.emuStatus.innerHTML.length > 18) this.emuStatus.innerHTML = "Calling beebjit";
        }

        this.emuStatus.innerHTML = "Calling beebjit";
        const counterInterval = setInterval(myCounter.bind(this), 200);
        const basic = btoa(tokenised).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

        const response = await fetch(
            "https://api.bbcmic.ro/beta?saveAddress=0&saveLength=8000&basic=" + basic,
            {
                headers: {
                    "x-api-key": "YrqLWPW1mvbEIJs1bT0m3DAoTJLKd9xaGEQaI5xa",
                },
            },
        );
        beebjitIncoming = false;
        this.state = await response.json();
        // The machine may have been replaced meanwhile, and the snapshot is of a Model B, not the new one's to load.
        if (beeb !== this.beeb) {
            clearInterval(counterInterval);
            return;
        }
        const t0 = performance.now();
        this.snapshot.load(this.state, this.beeb);
        this.onProgramStart?.();
        this.loopStart = this.cyclesPerSecond * 60 * 60 * 3; // 3 hours
        this.setTotalCycles(this.loopStart);
        this.loopLength = 6000000 + 320000;

        const t1 = performance.now();
        const t2 = Math.round((t1 - t0) * 1000) / 1000;
        console.log(`State snapshot loaded in ${t2}ms.`);

        this.start();

        clearInterval(counterInterval);
        this.timer();
    }

    /**
     * Boots the machine and runs the program on it, or leaves it at the prompt if the program does not fit. Returns
     * how many bytes there are for a program, or null if the machine was not there to say.
     */
    async runProgram(tokenised) {
        if (!this.ready || this.rebuilding) return null;
        const {beeb} = this;
        beeb.pause();
        beeb.reset({hard: true});
        this.clearPrinter();
        this.cyclesBefore = -beeb.cycles;
        await beeb.run(this.beebMachine.startCycles);
        // The machine may have been replaced meanwhile, and the program is not the new one's to run.
        if (beeb !== this.beeb) return null;
        this.onProgramStart?.();
        const {page, himem} = readPointers(beeb.memory.peek);
        const room = himem - page;
        if (tokenised.length <= room) {
            installBasic(tokenised, {
                readByte: beeb.memory.peek,
                writeByte: (address, value) => beeb.memory.write(address, [value]),
            });
            this.writeToKeyboardBuffer("RUN\r");
        }
        if (this.running) beeb.start();
        else this.start();
        return room;
    }

    clearPrinter() {
        this.beeb.printer.clear();
        this.onPrinterChange?.();
    }

    writeToKeyboardBuffer(text) {
        const {memory} = this.beeb;
        const keyboardBuffer = 0x0300; // BBC Micro OS 1.20
        const IBPaddress = this.beebMachine.keyboardWritePointer;
        let inputBufferPointer = memory.peek(IBPaddress);
        for (let a = 0; a < text.length; a++) {
            memory.write(keyboardBuffer + inputBufferPointer, [text.charCodeAt(a)]);
            inputBufferPointer++;
            if (inputBufferPointer > 0xff) {
                inputBufferPointer = 0xe0;
            }
        }
        memory.write(IBPaddress, [inputBufferPointer]);
    }

    /** Has frameFunc called on each animation frame from now on. */
    animate() {
        if (this.animating) return;
        this.animating = true;
        requestAnimationFrame(this.onAnimFrame);
    }

    frameFunc() {
        requestAnimationFrame(this.onAnimFrame);
        // Take snapshot
        if (this.loop && !this.state && this.totalCycles >= this.loopStart) {
            this.pause();
            this.state = this.snapshot.save(this.beeb).state;
            this.start();
            console.log("snapshot taken at " + this.totalCycles + " cycles");
        }

        // Loop back
        if (this.loop && this.state && this.totalCycles >= this.loopStart + this.loopLength) {
            this.pause();
            this.snapshot.load(this.state, this.beeb);
            this.setTotalCycles(this.loopStart);
            this.start();
        }

        this.paintBeam();
        if (this.onFrame) this.onFrame();
    }

    /** Shrinks the screen to leave `height` pixels under it, for a panel there. */
    reserveBelowScreen(height) {
        if (height === this.resizer.reserved) return;
        this.resizer.reserved = height;
        // The screen is centred in what is left.
        this.root.css("padding-bottom", height ? `${height}px` : "");
        this.resizer.resizeScreen();
    }

    /**
     * Shows the beam while the machine is paused, as jsbeeb's debugger does when it stops: the screen has this field
     * down to the beam, marked with a dot, and the last field below it. Running, the screen shows whole fields as ever;
     * a paint to the beam after each animation frame would show only where the run happened to stop, and split even a
     * picture that does not tear.
     */
    showBeam(shown) {
        if (shown === this.beamShown) return;
        this.beamShown = shown;
        this.beamPaintedAt = null;
        if (shown) this.paintBeam();
        else this.beeb?.video.showWholeFrame();
    }

    paintBeam() {
        if (!this.beamShown || this.running || !this.beeb || this.rebuilding) return;
        const {beeb} = this;
        const at = {beeb, cycles: beeb.cycles};
        if (at.beeb === this.beamPaintedAt?.beeb && at.cycles === this.beamPaintedAt.cycles) return;
        this.beamPaintedAt = at;
        beeb.video.paintToBeam();
        if (this.painted?.beeb === beeb) this.onPaint?.(this.painted);
    }

    frame(beeb, {minx, miny, maxx, maxy, displayed}) {
        if (beeb !== this.beeb) return;
        if (displayed) beeb.video.crop = displayed.teletext ? TeletextCrop : Crop;
        const {left, top, right, bottom} = beeb.video.crop;
        this.painted = {
            beeb,
            shown: {left: minx + left, top: miny + top, right: maxx - right, bottom: maxy - bottom},
            area: displayed,
        };
        this.onPaint?.(this.painted);
    }

    /** The part of the machine's 1024 by 625 picture the screen shows, edge to edge, as of the latest whole frame. */
    get shownArea() {
        return this.painted?.shown ?? null;
    }

    keyDown(event) {
        if (!event.target.closest(".screen")) return;
        // A keypad Home, with Num Lock off, is "Numpad7" by code but "Home" by key.
        if (
            this.running &&
            event.ctrlKey &&
            (event.code === keyCodes.HOME || event.key === "Home")
        ) {
            this.pause();
            event.preventDefault();
            event.stopPropagation();
        }
    }

    mouseLeave() {
        this.showCoords = false;
        this.timer();
    }

    mouseMove(event) {
        if (!this.beeb) return;
        this.showCoords = true;
        const screen = this.root.find(".screen");
        let screenMode = this.beeb.memory.peek(0x0355);
        let W;
        let H;
        let graphicsMode = true;
        switch (screenMode) {
            case 0:
                W = 80;
                H = 32;
                break;
            case 1:
            case 4:
                W = 40;
                H = 32;
                break;
            case 2:
            case 5:
                W = 20;
                H = 32;
                break;
            case 3:
                W = 80;
                H = 25.6;
                graphicsMode = false;
                break;
            case 6:
                W = 40;
                H = 25.6;
                graphicsMode = false;
                break;
            case 7:
                W = 40;
                H = 25.6;
                graphicsMode = false;
                break;
            default:
                // Unknown screen mode!
                return;
        }
        // 8 and 16 here are fudges to allow for a margin around the screen
        // canvas - not sure exactly where that comes from...
        let x = event.offsetX - 8;
        let y = event.offsetY - 8;
        const sw = screen.width() - 16;
        const sh = screen.height() - 16;
        let X = Math.floor((x * W) / sw);
        let Y = Math.floor((y * H) / sh);
        let html = `Text: (${X},${Y})`;
        if (graphicsMode) {
            // Graphics Y increases up the screen.
            y = sh - y;
            x = Math.floor((x * 1280) / sw);
            y = Math.floor((y * 1024) / sh);
            html += ` &nbsp; Graphics: (${x},${y})`;
        }
        this.emuStatus.innerHTML = html;
    }
}
