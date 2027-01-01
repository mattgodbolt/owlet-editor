/** Has the browser save `blob` as a file called `name`. */
export function downloadBlob(blob, name) {
    const blobUrl = window.URL.createObjectURL(blob);
    // Never added to the page, so nothing else there sees the click.
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = name;
    link.click();
    window.URL.revokeObjectURL(blobUrl);
}
