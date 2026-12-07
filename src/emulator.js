import _ from "underscore";
import * as canvasLib from "jsbeeb/src/web/canvas";
import {PassthroughFilter} from "jsbeeb/src/video-filters/passthrough-filter";
import {Keyboard} from "jsbeeb/src/web/keyboard";
import {keyCodes} from "jsbeeb/src/keymap";
import {Video} from "jsbeeb/src/video";
import * as models from "jsbeeb/src/models";
import {machineSpec, nullIo} from "jsbeeb/src/machine-spec";
import Promise from "promise";
import ResizeObserver from "resize-observer-polyfill";
import Snapshot from "./snapshot";
import {setTotalCycles, totalCycles} from "./cycles";
import {AudioHandler} from "jsbeeb/src/web/audio-handler";
import {chipBindings, restoreChipBindings} from "./chip-bindings";
import {Sound, soundRequested} from "./sound";
import {DefaultMachine, Machines} from "./machines";
import {oneAtATime} from "./one-at-a-time";
import {Picture} from "./picture";

const MaxSecondsPerFrame = 0.1;
const urlParams = new URLSearchParams(window.location.search);

let beebjitIncoming = false;

// jsbeeb maps the keypad's Enter to the Master's keypad key, which a Model B lacks; Owlet has always made it Return.
function keypadEnterAsReturn(event) {
    if (event.code !== "NumpadEnter") return event;
    return new Proxy(event, {
        get: (target, property) => {
            if (property === "code") return keyCodes.ENTER;
            const value = target[property];
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
}

class ScreenResizer {
    constructor(screen) {
        this.screen = screen;
        const origHeight = screen.height();
        const origWidth = screen.width();
        this.desiredAspectRatio = origWidth / origHeight;
        this.minHeight = origHeight / 4;
        this.minWidth = origWidth / 4;
        // The height at the bottom of the parent that a panel under the screen takes.
        this.reserved = 0;
        this.observer = new ResizeObserver(() => this.resizeScreen());
        this.observer.observe(this.screen.parent()[0]);
        this.resizeScreen();
    }

    resizeScreen() {
        const InnerBorder = 0;
        let width = Math.max(this.minWidth, this.screen.parent().innerWidth() - InnerBorder);
        let height = Math.max(
            this.minHeight,
            this.screen.parent().innerHeight() - InnerBorder - this.reserved,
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
        // bestCanvas puts a copy of the element in the page when it falls back to 2D, so everything that follows
        // takes the element it hands back.
        this.canvas = canvasLib.bestCanvas(this.root.find(".screen")[0], PassthroughFilter);
        const screen = this.root.find(this.canvas.element);
        this.picture = new Picture(this.canvas.fb32);
        // The latest paint's video chip and rows, to paint them again when the picture changes in between.
        this.painted = null;
        this.beamShown = false;
        // The machine and cycle the beam was last painted at, so that a paused machine is not painted again.
        this.beamPaintedAt = null;
        this.emuStatus = document.getElementById("emu_status");
        this.frames = 0;
        this.frameSkip = 0;
        this.resizer = new ScreenResizer(screen);
        this.leftMargin = 115;
        this.rightMargin = 130;
        this.topMargin = 45;
        this.bottomMargin = 30;
        this.loopEnabled = true;
        this.loopStart = 60680000;
        this.loopLength = 6000000 + 320000;
        this.state = null;
        this.snapshot = new Snapshot();
        this.loop = !!urlParams.get("loop");
        this.showCoords = false; // coordinate display mode

        window.theEmulator = this;

        this.setMachine(DefaultMachine, true);

        this.audio = new AudioHandler({
            cpuSpeed: this.model.cyclesPerSecond,
            isAtom: false,
            hasMusic5000: false,
            noSeek: true,
            onAudioState: () => {},
            onNotice: () => {},
        });
        this.sound = new Sound(this.audio);
        // Armed now, before the browser can start the audio of its own accord, which a link that asked for sound
        // wants and anything else does not.
        if (soundRequested(window.location.search)) this.sound.arm();
        this.sound.reconcile();
        this.cpu = null;
        this.cpuMachine = null;
        this.keyboard = null;

        screen.mousemove(event => this.mouseMove(event));
        screen.mouseleave(() => this.mouseLeave());
        screen.keyup(event => this.keyUp(event.originalEvent));
        screen.keydown(event => this.keyDown(event.originalEvent));
        screen.blur(() => this.clearKeys());
        setInterval(this.timer.bind(this), 1000);
        this.lastFrameTime = 0;
        // Called after each animation frame's run, while something watches the machine.
        this.onFrame = null;
        // Called with the video chip and the part of its framebuffer shown, as each of this machine's paints is taken.
        this.onPaint = null;
        // Called when a program is about to start on a machine that has just booted, or has been given a saved state.
        this.onProgramStart = null;
        this.onAnimFrame = _.bind(this.frameFunc, this);
        this.ready = false;
        this.rebuilding = false;
        // Builds that overlapped would hand the sound chip back and forth and could finish out of order, so each
        // waits for the one before; each builds the machine chosen when it starts, so the last chosen is the last built.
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
        this.model = models.findModel(machine);
        // A snapshot to loop back to is of the machine it was taken on.
        this.state = null;
        return true;
    }

    get hasGxr() {
        // The GXR ROM is the Model B's; the Master's graphics extension is a different ROM, which Owlet does not have.
        return this.useGxr && !this.model.isMaster;
    }

    buildCpu() {
        const emulator = this;
        const video = new Video(
            this.model.isMaster,
            this.canvas.fb32.length,
            // jsbeeb's video chip paints into a framebuffer of its own, so copy it over to the canvas's.
            function (minx, miny, maxx, maxy, paintedTo) {
                emulator.paint(this, minx, miny, maxx, maxy, paintedTo);
            },
        );
        return new this.model.Cpu(this.model, {
            ...nullIo({
                video,
                soundChip: this.audio.soundChip,
                model: this.model,
            }),
            ddNoise: this.audio.ddNoise,
            config: machineSpec({
                keyLayout: "natural",
                extraRoms: this.hasGxr ? ["gxr.rom"] : [],
            }),
        });
    }

    async build() {
        // The ROMs a machine is fitted with are fixed when it is built, so each initialise builds afresh.
        // The new CPU is only swapped in once it is loaded and reset, so a frame never runs a half-built one.
        // Building it hands the one sound chip to its scheduler, so the old CPU must not run in the meantime.
        this.rebuilding = true;
        const bindings = chipBindings(this.audio.soundChip);
        const machine = Machines[this.machine];
        try {
            const cpu = this.buildCpu();
            await Promise.all([cpu.initialise(), this.audio.ddNoise.initialise()]);
            this.clearKeys();
            this.cpu = cpu;
            this.cpuMachine = machine;
            this.keyboard = new Keyboard({
                processor: cpu,
                inputEnabledFunction: () => false,
                runningFunction: () => this.running,
                keyLayout: "natural",
            });
            this.ready = true;
        } catch (e) {
            // The old CPU goes on, so it keeps the sound chip.
            restoreChipBindings(this.audio.soundChip, bindings);
            throw e;
        } finally {
            this.rebuilding = false;
        }
    }

    get cyclesPerSecond() {
        return this.cpu.model.cyclesPerSecond;
    }

    get totalCycles() {
        return totalCycles(this.cpu);
    }

    setTotalCycles(cycles) {
        setTotalCycles(this.cpu, cycles);
    }

    timer() {
        if (this.cpu && !beebjitIncoming && !this.showCoords) {
            this.emuStatus.textContent = `${Math.floor(this.totalCycles / this.cyclesPerSecond)} s`;
        }
    }

    start() {
        if (this.running) return;
        this.running = true;
        this.sound.setRunning(true);
        requestAnimationFrame(this.onAnimFrame);
        this.onRunningChange?.(true);
    }

    pause() {
        this.running = false;
        this.sound.setRunning(false);
        this.onRunningChange?.(false);
    }

    async beebjit(tokenised) {
        this.pause();
        const processor = this.cpu;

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
        if (processor !== this.cpu) {
            clearInterval(counterInterval);
            return;
        }
        const t0 = performance.now();
        this.snapshot.load(this.state, this.cpu);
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

    async runProgram(tokenised) {
        // A CPU that is being replaced must not run, as the new one has taken the sound chip's scheduler.
        if (!this.ready || this.rebuilding) return;
        this.cpu.reset(true);
        const processor = this.cpu;
        await processor.execute(this.cpuMachine.startCycles);
        // The machine may have been replaced meanwhile, and the program is not the new one's to run.
        if (processor !== this.cpu) return;
        this.onProgramStart?.();
        const page = processor.readmem(0x18) << 8;
        for (let i = 0; i < tokenised.length; ++i) {
            processor.writemem(page + i, tokenised.charCodeAt(i));
        }
        // Set VARTOP (0x12/3) and TOP(0x02/3)
        const end = page + tokenised.length;
        const endLow = end & 0xff;
        const endHigh = (end >>> 8) & 0xff;
        processor.writemem(0x02, endLow);
        processor.writemem(0x03, endHigh);
        processor.writemem(0x12, endLow);
        processor.writemem(0x13, endHigh);
        this.writeToKeyboardBuffer("RUN\r");
        this.start();
    }

    writeToKeyboardBuffer(text) {
        const processor = this.cpu;
        const keyboardBuffer = 0x0300; // BBC Micro OS 1.20
        const IBPaddress = this.cpuMachine.keyboardWritePointer;
        let inputBufferPointer = processor.readmem(IBPaddress);
        for (let a = 0; a < text.length; a++) {
            processor.writemem(keyboardBuffer + inputBufferPointer, text.charCodeAt(a));
            inputBufferPointer++;
            if (inputBufferPointer > 0xff) {
                inputBufferPointer = 0xe0;
            }
        }
        processor.writemem(IBPaddress, inputBufferPointer);
    }

    frameFunc(now) {
        requestAnimationFrame(this.onAnimFrame);
        // Take snapshot
        if (this.loop && !this.state && this.totalCycles >= this.loopStart) {
            this.pause();
            this.state = this.snapshot.save(this.cpu).state;
            this.start();
            console.log("snapshot taken at " + this.totalCycles + " cycles");
        }

        // Loop back
        if (this.loop && this.state && this.totalCycles >= this.loopStart + this.loopLength) {
            this.pause();
            this.snapshot.load(this.state, this.cpu);
            this.setTotalCycles(this.loopStart);
            this.start();
        }

        if (this.running && !this.rebuilding && this.lastFrameTime !== 0) {
            const sinceLast = now - this.lastFrameTime;
            let cycles = ((sinceLast * this.cyclesPerSecond) / 1000) | 0;
            cycles = Math.min(cycles, this.cyclesPerSecond * MaxSecondsPerFrame);
            try {
                if (!this.cpu.execute(cycles)) {
                    this.pause(); // TODO: breakpoint
                }
            } catch (e) {
                this.pause();
                console.log(`Emulator stopped at PC=${this.cpu.pc.toString(16)}`);
                throw e;
            }
        }
        this.lastFrameTime = now;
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
        else if (this.picture.restoreWholeField()) this.present();
    }

    paintBeam() {
        if (!this.beamShown || this.running || !this.cpu || this.rebuilding) return;
        const at = {cpu: this.cpu, cycles: this.totalCycles};
        if (at.cpu === this.beamPaintedAt?.cpu && at.cycles === this.beamPaintedAt.cycles) return;
        this.beamPaintedAt = at;
        this.cpu.video.debugPaint();
    }

    paint(video, minx, miny, maxx, maxy, paintedTo) {
        if (paintedTo === undefined) {
            this.frames++;
            if (this.frames < this.frameSkip) return;
            this.frames = 0;
        }
        this.picture.take(video, miny, maxy, paintedTo);
        this.painted = {video, minx, miny, maxx, maxy};
        if (video === this.cpu?.video) this.onPaint?.(video, this.shownArea);
        this.present();
    }

    /** The part of the video chip's framebuffer the screen shows, edge to edge, as of the latest paint. */
    get shownArea() {
        if (!this.painted) return null;
        const {video, minx, miny, maxx, maxy} = this.painted;
        const teletextAdjustX = video.teletextMode ? 15 : 0;
        return {
            left: minx + this.leftMargin + teletextAdjustX,
            top: miny + this.topMargin,
            right: maxx - this.rightMargin + teletextAdjustX,
            bottom: maxy - this.bottomMargin,
        };
    }

    present() {
        const {video} = this.painted;
        const {left, top, right, bottom} = this.shownArea;
        this.canvas.paint(left, top, right, bottom, {
            fields: 1,
            lineBaseEven: video.lineBaseEven,
            lineBaseOdd: video.lineBaseOdd,
            phaseBaseEven: video.phaseBaseEven,
            phaseBaseOdd: video.phaseBaseOdd,
            lineGrid: video.lineGrid,
        });
    }

    keyDown(event) {
        if (!this.keyboard) return;
        // A keypad Home, with Num Lock off, is "Numpad7" by code but "Home" by key.
        if (
            this.running &&
            event.ctrlKey &&
            (event.code === keyCodes.HOME || event.key === "Home")
        ) {
            this.pause();
            event.preventDefault();
            return;
        }
        this.keyboard.keyDown(this.cpu.model.isMaster ? event : keypadEnterAsReturn(event));
    }

    clearKeys() {
        if (this.keyboard) this.keyboard.clearKeys();
    }

    mouseLeave() {
        this.showCoords = false;
        this.timer();
    }

    mouseMove(event) {
        if (!this.cpu) return;
        this.showCoords = true;
        const processor = this.cpu;
        const screen = this.root.find(".screen");
        let screenMode = processor.readmem(0x0355);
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

    keyUp(event) {
        if (this.keyboard)
            this.keyboard.keyUp(this.cpu.model.isMaster ? event : keypadEnterAsReturn(event));
    }
}
