/** The controls in `root` that Tab stops at, in document order. Self-contained so that a test can run it in the page. */
export function tabStops(root) {
    const controls = root.querySelectorAll(
        'button, input:not([type="hidden"]), select, textarea, a[href], summary, [tabindex], [contenteditable]',
    );
    return [...controls].filter(
        control =>
            !control.matches(":disabled") &&
            control.tabIndex >= 0 &&
            control.getClientRects().length > 0 &&
            getComputedStyle(control).visibility !== "hidden",
    );
}

/** Keeps Tab and Shift+Tab going round a modal dialog's controls, where the browser would take them out to its own. */
export function wrapTab(dialog) {
    // On the document, as with focus on the page itself (after a click on the dialog's text) keys go to the body.
    document.addEventListener("keydown", event => {
        if (event.key !== "Tab" || !dialog.open) return;
        const stops = tabStops(dialog);
        if (!stops.length) return;
        const active = document.activeElement;
        const onStop = active !== dialog && dialog.contains(active);
        const [first, last] = [stops[0], stops.at(-1)];
        let to;
        if (!onStop) to = event.shiftKey ? last : first;
        else if (event.shiftKey && !stops.some(stop => stop !== active && precedes(stop, active)))
            to = last;
        else if (!event.shiftKey && !stops.some(stop => stop !== active && precedes(active, stop)))
            to = first;
        if (!to) return;
        event.preventDefault();
        to.focus();
    });
}

const precedes = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
