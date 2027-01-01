/** Has the browser save `blob` as a file called `name`. */
export function downloadBlob(blob, name) {
    const blobUrl = window.URL.createObjectURL(blob);
    // Create a link element and click it
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = name;
    document.body.appendChild(link);
    link.dispatchEvent(
        new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            view: window,
        }),
    );
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
}
