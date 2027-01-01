/** Puts `text` on the clipboard, by the older way where the page may not use the newer. */
export async function toClipboard(text) {
    if (navigator.clipboard) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch {
            // Permission refused or not a secure context; the older way may still be let through.
        }
    }
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) throw new Error("the browser did not allow it");
}
