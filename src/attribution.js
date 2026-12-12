/** The text for the "like" link under the editor, saying where a program came from; empty for an unknown source. */
export function attributionHtml(json, v) {
    if (v === 1)
        return `<span class="heart">♥</span>code originally posted by ${json.author} on Twitter`;
    if (v === 3) {
        const author = /@\w+/g.exec(json.src);
        return `<a href="${json.src}"><span class="heart">♥</span> code posted by ${author} on Mastodon</a>`;
    }
    return "";
}
