import {expect, test} from "@playwright/test";
import {Buffer} from "node:buffer";
import {readFile} from "node:fs/promises";

const lines = page => page.locator(".monaco-editor .view-line");
const saved = Buffer.from('\r\x00\x0a\x0b \xf1 "HI"\r\xff', "latin1");

async function drop(page, name, contents) {
    const dataTransfer = await page.evaluateHandle(
        ([name, contents]) => {
            const transfer = new DataTransfer();
            transfer.items.add(new File([new Uint8Array(contents)], name));
            return transfer;
        },
        [name, [...contents]],
    );
    for (const type of ["dragenter", "dragover", "drop"])
        await page.locator("#editor .view-lines").dispatchEvent(type, {dataTransfer});
}

test.describe("Loading a file", () => {
    test.beforeEach(async ({page, baseURL}) => {
        await page.route(
            url => url.origin !== new URL(baseURL).origin,
            route => route.fulfill({status: 204, body: ""}),
        );
        await page.goto(`/#${encodeURIComponent(JSON.stringify({v: 1, program: "REM OLD"}))}`);
        await expect(lines(page)).toHaveText(["REM OLD"]);
    });

    test("with the Load button, and Ctrl+Z brings back what was there", async ({page}) => {
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", {name: "Load a program from a file"}).click();
        await (
            await chooser
        ).setFiles({name: "MYPROG", mimeType: "application/octet-stream", buffer: saved});
        await expect(lines(page)).toHaveText(['10 PRINT "HI"']);
        await page.keyboard.press("Control+Z");
        await expect(lines(page)).toHaveText(["REM OLD"]);
    });

    test("that the Save button downloaded, with its indentation", async ({page}) => {
        const program = "REPEAT\n  CLS\nUNTIL 0\n";
        await drop(page, "indented.bas", Buffer.from(program));
        await expect(lines(page)).toHaveText(["REPEAT", "CLS", "UNTIL 0"]);
        const downloading = page.waitForEvent("download");
        await page.getByRole("button", {name: "Save the program to a file"}).click();
        const download = await downloading;
        expect(download.suggestedFilename()).toBe("program.bas");
        const contents = await readFile(await download.path());
        expect(contents.toString()).toBe(program);
        await page.getByRole("button", {name: "New program"}).click();
        await expect(lines(page)).toHaveText([""]);
        await drop(page, "program.bas", contents);
        await expect(lines(page)).toHaveText(["REPEAT", "CLS", "UNTIL 0"]);
    });

    test("saving again releases the last download", async ({page}) => {
        const save = async () => {
            const downloading = page.waitForEvent("download");
            await page.getByRole("button", {name: "Save the program to a file"}).click();
            return (await downloading).url();
        };
        const readable = url =>
            page.evaluate(
                url =>
                    fetch(url).then(
                        () => true,
                        () => false,
                    ),
                url,
            );
        const first = await save();
        expect(await readable(first)).toBe(true);
        const second = await save();
        expect(await readable(first)).toBe(false);
        expect(await readable(second)).toBe(true);
    });

    test("by dropping it on the page", async ({page}) => {
        const url = page.url();
        await drop(page, "prog.bas", Buffer.from("CLS\nEND\n"));
        await expect(lines(page)).toHaveText(["CLS", "END"]);
        expect(page.url()).toBe(url);
    });

    test("keeps the last file chosen when an earlier one is slow to read", async ({page}) => {
        await page.evaluate(() => {
            const read = Blob.prototype.arrayBuffer;
            Blob.prototype.arrayBuffer = async function () {
                if (this.name === "slow") {
                    await new Promise(resolve => (window.finishSlowRead = resolve));
                    window.slowReadDone = true;
                }
                return read.call(this);
            };
        });
        await drop(page, "slow", Buffer.from("REM SLOW"));
        await drop(page, "quick", Buffer.from("REM QUICK"));
        await expect(lines(page)).toHaveText(["REM QUICK"]);
        await page.evaluate(() => window.finishSlowRead());
        await page.waitForFunction(() => window.slowReadDone);
        await expect(lines(page)).toHaveText(["REM QUICK"]);
    });

    test("says why a file cannot be loaded, and keeps the program", async ({page}) => {
        await drop(page, "owl.png", Buffer.from([0x89, 0x50, 0, 0]));
        await expect(page.locator(".monaco-editor .monaco-editor-overlaymessage")).toContainText(
            "Could not load owl.png",
        );
        await expect(lines(page)).toHaveText(["REM OLD"]);
    });
});
