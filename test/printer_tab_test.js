import {describe, expect, it} from "vitest";
import {printedText} from "../src/printer-tab";

describe("The printer's output as text", () => {
    it.each([
        ["CR, as a Model B sends", "A\r\rB\r", "A\n\nB\n"],
        ["LF CR, as a Master sends", "A\n\r\n\rB\n\r", "A\n\nB\n"],
        ["CR LF", "A\r\n\r\nB\r\n", "A\n\nB\n"],
        ["LF", "A\n\nB\n", "A\n\nB\n"],
    ])("ends a line at %s", (_, output, text) => {
        expect(printedText(output)).toBe(text);
    });

    it("has the editor's character for a byte that is not text", () => {
        expect(printedText("\x07 \x80`\xff")).toBe("\u0107 \u0180`\xff");
    });
});
