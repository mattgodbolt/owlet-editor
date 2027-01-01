import {readFile} from "node:fs/promises";
import {expect, test} from "@playwright/test";

// Assembles bytes that include &0A and &0D, the two a program line cannot hold, between D% and P%.
const Assembler = [
    "10 MODE 7",
    "20 DIM D% 99:P%=D%",
    "30 [OPT 0",
    "40 LDA #&0A:LDX #&0D:STA &70:STX &71",
    '50 .msg EQUS "Hello, owl!":EQUB 13:EQUB 0:EQUB &0A',
    "60 RTS",
    "70 ]",
    "80 END",
].join("\n");
const Assembled = "A9 0A A2 0D 85 70 86 71 48 65 6C 6C 6F 2C 20 6F 77 6C 21 0D 00 0A 60";
// The bytes as text, with the control codes as the characters 256 higher.
const AssembledText = "©Ċ¢čƅpƆqHello, owl!čĀĊ`";
// The screen is in shadow RAM, and what BASIC writes at the same addresses goes to main RAM.
const Shadow = ['10 MODE 135:PRINT "HELLO";', "20 ?&7C00=&11:?&7C01=&22", "30 END"].join("\n");

const link = (program, state) =>
    `/#${encodeURIComponent(JSON.stringify({v: 1, program, ...state}))}`;

const debugButton = page => page.getByRole("button", {name: "Debug BASIC"});
const memoryButton = page => page.locator("#debugger").getByRole("button", {name: "Memory"});
const summary = page => page.locator("#memory-summary");
const copied = page => page.evaluate(() => navigator.clipboard.readText());
const rangeBytes = page =>
    page
        .locator("#memory-dump .memory-byte.in-range")
        .evaluateAll(cells => cells.map(cell => cell.textContent).join(" "));
/** The addresses of the rows that can be seen whole, as numbers. */
const rowsInView = page =>
    page.locator("#memory-dump").evaluate(dump => {
        const view = dump.getBoundingClientRect();
        return [...dump.querySelectorAll(".memory-row")]
            .filter(row => {
                const {top, bottom} = row.getBoundingClientRect();
                return top >= view.top - 1 && bottom <= view.top + dump.clientHeight + 1;
            })
            .map(row => parseInt(row.querySelector(".memory-address").textContent.slice(1), 16));
    });
const firstRow = async page => (await rowsInView(page))[0];

async function setRange(page, first, mode, second) {
    await page.getByLabel("Start address").fill(first);
    await page.locator("#memory-mode").selectOption(mode);
    await page.getByLabel("End address, or length").fill(second);
}

/**
 * Opens the built page on a program with the Memory tab shown, waits for the program to end unless it `runsOn`, and
 * returns what will have any page or console errors.
 */
async function open(page, context, baseURL, program, {state = {}, runsOn = false} = {}) {
    const problems = [];
    page.on("pageerror", error => problems.push(`page error: ${error.message}`));
    page.on("console", message => {
        if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.fulfill({status: 204, body: ""}),
    );
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(link(program, state));
    // The buttons do nothing until the page has set up, so the click is tried until it takes.
    await expect(async () => {
        await debugButton(page).click();
        await expect(debugButton(page)).toHaveAttribute("aria-pressed", "true", {timeout: 1000});
    }).toPass();
    await memoryButton(page).click();
    await expect(page.locator("#debugger .debug-status")).toHaveText(
        runsOn ? /^Running line/ : "At BASIC's prompt",
        {timeout: 20000},
    );
    return problems;
}

test.describe("The Memory tab", () => {
    test("shows, then copies, what a program assembled from D% to P%-1", async ({
        page,
        context,
        baseURL,
    }) => {
        const problems = await open(page, context, baseURL, Assembler);
        await setRange(page, "D%", "end", "P%-1");
        await expect(summary(page)).toHaveText(
            /^23 bytes, &\w{4} to &\w{4}: 2 x &0A and 2 x &0D can break a program line$/,
        );
        await expect.poll(() => rangeBytes(page)).toBe(Assembled);
        await expect(page.locator('.memory-byte.in-range[data-byte="0D"]')).toHaveCount(2);
        const text = await page
            .locator("#memory-dump .memory-character.in-range")
            .evaluateAll(cells => cells.map(cell => cell.textContent).join(""));
        expect(text).toBe("▫▫▫▫▫p▫qHello, owl!▫·▫`");

        await page.getByRole("button", {name: "Copy"}).click();
        await expect(page.locator("#memory-result")).toHaveText("Copied");
        expect(await copied(page)).toBe(AssembledText);

        await setRange(page, "msg", "length", "&B");
        await expect(page.locator("#memory-result")).toBeEmpty();
        await page.getByRole("button", {name: "Copy"}).click();
        await expect.poll(() => copied(page)).toBe("Hello, owl!");

        await setRange(page, "&FFF0", "length", "&11");
        await expect(summary(page)).toHaveText("The range runs past &FFFF, to &10000");
        await expect(page.getByRole("button", {name: "Copy"})).toBeDisabled();
        expect(problems).toEqual([]);
    });

    test("downloads the range's bytes", async ({page, context, baseURL}) => {
        const problems = await open(page, context, baseURL, Assembler);
        await setRange(page, "D%", "end", "P%-1");
        await expect(summary(page)).toHaveText(/^23 bytes/);
        const downloading = page.waitForEvent("download");
        await page.getByRole("button", {name: "Save .bin"}).click();
        const download = await downloading;
        expect(download.suggestedFilename()).toMatch(/^memory-\w{4}-\w{4}\.bin$/);
        const bytes = await readFile(await download.path());
        expect(bytes.toString("hex")).toBe(Assembled.replaceAll(" ", "").toLowerCase());
        expect(problems).toEqual([]);
    });

    test("goes to the start address, scrolls through all of memory, and steps through the problem bytes", async ({
        page,
        context,
        baseURL,
    }) => {
        const problems = await open(page, context, baseURL, Assembler);
        const start = page.getByLabel("Start address");
        const dump = page.locator("#memory-dump");
        await start.fill("&8000");
        await expect.poll(() => firstRow(page)).toBe(0x8000);

        await dump.hover();
        await page.mouse.wheel(0, 180);
        await expect.poll(() => firstRow(page)).toBeGreaterThan(0x8000);
        await start.press("Enter");
        await expect.poll(() => firstRow(page)).toBe(0x8000);

        await dump.press("End");
        await expect.poll(async () => (await rowsInView(page)).at(-1)).toBe(0xfff0);
        await dump.press("Home");
        await expect.poll(() => firstRow(page)).toBe(0);

        await setRange(page, "D%", "end", "P%-1");
        const found = page.locator(".memory-byte.found");
        const seen = [];
        for (let i = 0; i < 5; ++i) {
            await page.getByRole("button", {name: "Next"}).click();
            await expect(found).toBeInViewport();
            seen.push(await found.getAttribute("title"));
        }
        expect(seen.map(title => title.split(": ")[1])).toEqual(["10", "13", "13", "10", "10"]);
        expect(seen[4]).toBe(seen[0]);
        expect(problems).toEqual([]);
    });

    test("goes to a start address once the program has given it a value", async ({
        page,
        context,
        baseURL,
    }) => {
        const program = ["10 T%=TIME:REPEAT UNTIL TIME>T%+300", "20 here=&7000", "30 END"];
        const problems = await open(page, context, baseURL, program.join("\n"), {runsOn: true});
        await setRange(page, "here", "length", "1");
        await expect(summary(page)).toHaveText("Start: No such variable: here");
        await expect.poll(() => firstRow(page), {timeout: 20000}).toBe(0x7000);
        expect(problems).toEqual([]);
    });

    test("follows the program as it runs, and stays put while it is paused", async ({
        page,
        context,
        baseURL,
    }) => {
        const program = [
            "10 T%=TIME:!&70=0",
            "20 REPEAT:?&70=(?&70+1)AND7:IF TIME>T%+300 THEN ?&72=13",
            "30 UNTIL FALSE",
        ].join("\n");
        const problems = await open(page, context, baseURL, program, {runsOn: true});
        await setRange(page, "&70", "length", "4");
        await expect(summary(page)).toHaveText(/^4 bytes, &0070 to &0073/);
        const first = await rangeBytes(page);
        await expect.poll(() => rangeBytes(page)).not.toBe(first);
        await expect(summary(page)).toHaveText(/1 x &0D can break/, {timeout: 20000});
        await page.locator("#play-pause").click();
        await expect.poll(() => page.evaluate(() => window.theEmulator.running)).toBe(false);
        const nextFrames = () =>
            page.evaluate(
                () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))),
            );
        await nextFrames();
        const paused = await rangeBytes(page);
        await nextFrames();
        expect(await rangeBytes(page)).toBe(paused);
        expect(problems).toEqual([]);
    });

    test("reads the Master's shadow screen when Shadow RAM is chosen, and main RAM as the program does", async ({
        page,
        context,
        baseURL,
    }) => {
        const problems = await open(page, context, baseURL, Shadow, {state: {model: "Master"}});
        await setRange(page, "&7C00", "length", "5");
        await expect.poll(() => rangeBytes(page)).toBe("11 22 20 20 20");
        await expect(page.locator("#memory-shadow")).toBeVisible();
        await page
            .getByLabel("Which memory to show")
            .selectOption({label: "Shadow RAM (the screen in a shadow mode), &3000 to &7FFF"});
        await expect.poll(() => rangeBytes(page)).toBe("48 45 4C 4C 4F");
        await expect(page.locator("#memory-shadow")).toBeHidden();
        await page.getByRole("button", {name: "Copy"}).click();
        await expect.poll(() => copied(page)).toBe("HELLO");
        expect(problems).toEqual([]);
    });

    test("fits a phone held upright, eight bytes to a row", async ({page, context, baseURL}) => {
        await page.setViewportSize({width: 390, height: 844});
        const problems = await open(page, context, baseURL, Assembler);
        await setRange(page, "D%", "end", "P%-1");
        await expect.poll(() => rangeBytes(page)).toBe(Assembled);
        const rows = await rowsInView(page);
        expect(rows.length).toBeGreaterThanOrEqual(5);
        expect(rows[1] - rows[0]).toBe(8);
        const overflow = await page
            .locator("#memory-dump")
            .evaluate(dump => dump.scrollWidth - dump.clientWidth);
        expect(overflow).toBe(0);
        expect(problems).toEqual([]);
    });
});
