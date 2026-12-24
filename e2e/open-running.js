import {expect} from "@playwright/test";

const ResidentB = 0x0408;
const Started = 90;

const peek = (page, address) =>
    page.evaluate(address => window.theEmulator?.beeb?.memory.peek(address), address);

/** Opens `program`, and waits until it is running: the page builds a machine before the one it runs it on. */
export const openRunning = async (page, baseURL, program, state = {}) => {
    await page.route(
        url => url.origin !== new URL(baseURL).origin,
        route => route.abort(),
    );
    await page.goto(
        `/#${encodeURIComponent(JSON.stringify({v: 1, program: `B%=${Started}\n${program}`, ...state}))}`,
    );
    await expect.poll(() => peek(page, ResidentB)).toBe(Started);
};
