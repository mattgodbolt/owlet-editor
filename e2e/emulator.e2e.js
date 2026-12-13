import {expect, test} from "@playwright/test";

const Program = ["A%=GET", "REPEAT UNTIL FALSE"].join("\n");
const AsciiHash = 35;
const ResidentA = 0x0404;
const ResidentB = 0x0408;
const Started = 90;
const CyclesPerSecond = 2000000;

const peek = (page, address) =>
    page.evaluate(address => window.theEmulator?.beeb?.memory.peek(address), address);

/** Opens `program`, and waits until it is running: the page builds a machine before the one it runs it on. */
const open = async (page, baseURL, program) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.goto(
        `/#${encodeURIComponent(JSON.stringify({v: 1, program: `B%=${Started}\n${program}`}))}`,
    );
    await expect.poll(() => peek(page, ResidentB)).toBe(Started);
};
const running = page => page.evaluate(() => window.theEmulator.beeb.running);

test("a character typed with Alt and a number reaches the program", async ({page, baseURL}) => {
    await open(page, baseURL, Program);
    await page.locator(".screen").focus();
    const typed = () =>
        page.evaluate(async address => {
            const screen = document.querySelector(".screen");
            // As a UK Mac gives #.
            const key = {key: "#", code: "Digit3", altKey: true, bubbles: true, cancelable: true};
            screen.dispatchEvent(new KeyboardEvent("keydown", key));
            await new Promise(resolve => setTimeout(resolve, 100));
            screen.dispatchEvent(new KeyboardEvent("keyup", key));
            return window.theEmulator.beeb.memory.peek(address);
        }, ResidentA);
    // Pressed again until the program has started and is waiting for it.
    await expect.poll(typed).toBe(AsciiHash);
});

test("Ctrl+Home pauses from the screen, and is left alone in the debugger beside it", async ({
    page,
    baseURL,
}) => {
    await open(page, baseURL, Program);
    await page.getByRole("button", {name: "Debug BASIC"}).click();
    await page.getByRole("button", {name: "Show beam"}).focus();
    await page.keyboard.press("Control+Home");
    expect(await running(page)).toBe(true);
    await page.locator(".screen").focus();
    await page.keyboard.press("Control+Home");
    expect(await running(page)).toBe(false);
});

test("the time run counts on from where it is set, and from nothing at Run", async ({
    page,
    baseURL,
}) => {
    await open(page, baseURL, Program);
    const {set, after, ran, fresh} = await page.evaluate(async () => {
        const emulator = window.theEmulator;
        emulator.pause();
        // Three hours and an odd cycle, which overflows 32 bits.
        const set = emulator.cyclesPerSecond * 60 * 60 * 3 + 1;
        emulator.setTotalCycles(set);
        const before = emulator.beeb.cycles;
        await emulator.beeb.run(1000);
        const ran = emulator.beeb.cycles - before;
        const after = emulator.totalCycles;
        const run = emulator.runProgram("\r\xff");
        const fresh = emulator.totalCycles;
        await run;
        return {set, after, ran, fresh};
    });
    expect(ran).toBeGreaterThan(0);
    expect(after).toBe(set + ran);
    expect(fresh).toBeLessThan(CyclesPerSecond);
});

for (const [motor, command] of [
    ["disc", "*CAT"],
    ["tape", "*MOTOR 1"],
])
    test(`the machine waits in a hidden tab, even after ${command} has left the ${motor} motor on`, async ({
        page,
        baseURL,
    }) => {
        await open(page, baseURL, [command, "REPEAT UNTIL FALSE"].join("\n"));
        const cycles = () => page.evaluate(() => window.theEmulator.beeb.cycles);
        // *CAT never returns, as it waits for a disc, so this allows for the motor to have come on.
        const opened = await cycles();
        await expect.poll(cycles).toBeGreaterThan(opened + CyclesPerSecond);

        const setVisibility = state =>
            page.evaluate(state => {
                Object.defineProperty(document, "visibilityState", {
                    configurable: true,
                    value: state,
                });
                document.dispatchEvent(new Event("visibilitychange"));
            }, state);
        await setVisibility("hidden");
        const hidden = await cycles();
        await page.waitForTimeout(500);
        expect(await cycles()).toBe(hidden);
        await setVisibility("visible");
        await expect.poll(cycles).toBeGreaterThan(hidden);
    });
