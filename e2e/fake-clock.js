// The fake clock replaces `performance` wholesale, which breaks Monaco's input latency sampling (it reads back the
// measures it just made), so the real marks and measures are put back; they take no part in any delay.
export async function installFakeClock(page) {
    await page.addInitScript(() => {
        window.realPerformance = window.performance;
    });
    await page.clock.install();
    await page.addInitScript(() => {
        for (const method of ["mark", "measure", "getEntriesByName", "clearMarks", "clearMeasures"])
            window.performance[method] = window.realPerformance[method].bind(
                window.realPerformance,
            );
    });
}
