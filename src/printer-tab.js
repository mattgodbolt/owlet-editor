import {toClipboard} from "./save-memory";
import {owletText} from "./tokens";

// The MOS ends a line with LF CR, less the character *FX6 has it keep from the printer: LF at first on a Model B, and
// none on a Master. VDU 1 sends either regardless.
const LineEnd = /\r\n?|\n\r?/g;

/** The printer's output as text the editor can take: lines, and any other byte as the character Owlet writes for it. */
export const printedText = output => owletText(output.replace(LineEnd, "\n"));

/** The Printer tab: what the machine has printed since Run, and a button that pulses when there is some not yet seen. */
export class PrinterTab {
    constructor(emulator) {
        this.emulator = emulator;
        this.button = document.getElementById("printer-button");
        this.paper = document.getElementById("printer-paper");
        this.empty = document.getElementById("printer-empty");
        this.status = document.getElementById("printer-status");
        this.actions = document.querySelectorAll("#printer button");
        this.shown = false;
        this.refreshDue = false;
        emulator.onPrinterChange = () => this.changed();
    }

    get output() {
        return this.emulator.beeb?.printer.text ?? "";
    }

    setShown(shown) {
        this.shown = shown;
        if (!shown) return;
        this.setUnread(false);
        this.render();
    }

    // Told of every character, so the work waits for the next frame.
    changed() {
        if (this.refreshDue) return;
        this.refreshDue = true;
        requestAnimationFrame(() => {
            this.refreshDue = false;
            if (this.shown) this.render();
            else this.setUnread(this.output !== "");
        });
    }

    setUnread(unread) {
        this.button.classList.toggle("unread", unread);
        if (unread) this.button.setAttribute("aria-label", "Printer: new output");
        else this.button.removeAttribute("aria-label");
    }

    render() {
        const {paper} = this;
        const text = printedText(this.output);
        const atEnd = paper.scrollTop + paper.clientHeight >= paper.scrollHeight - 1;
        paper.textContent = text;
        if (atEnd) paper.scrollTop = paper.scrollHeight;
        paper.hidden = !text;
        this.empty.hidden = !!text;
        for (const button of this.actions) button.disabled = !text;
        this.status.textContent = "";
    }

    async copy() {
        try {
            await toClipboard(printedText(this.output));
            this.status.textContent = "Copied";
        } catch (e) {
            this.status.textContent = `Could not copy to the clipboard: ${e.message}`;
        }
    }
}
