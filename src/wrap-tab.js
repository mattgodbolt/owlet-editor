const Controls = 'button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab going round a modal dialog's controls, where the browser would take them out to its own. */
export function wrapTab(dialog) {
    dialog.addEventListener("keydown", event => {
        if (event.key !== "Tab") return;
        const stops = [...dialog.querySelectorAll(Controls)].filter(
            control => !control.disabled && control.offsetParent !== null,
        );
        const [from, to] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
        if (!from || document.activeElement !== from) return;
        event.preventDefault();
        to.focus();
    });
}
