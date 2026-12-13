function heart() {
    const span = document.createElement("span");
    span.className = "heart";
    span.textContent = "♥";
    return span;
}

function safeLink(src) {
    try {
        const url = new URL(src);
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
    } catch {
        return null;
    }
}

// Built from nodes and textContent: author and src come from a URL hash or a fetched
// JSON, so they must never reach an HTML parser.
export function attributionNodes(json, v) {
    if (v === 1) {
        const fragment = document.createDocumentFragment();
        fragment.append(heart(), `code originally posted by ${json.author} on Twitter`);
        return fragment;
    }
    if (v === 3) {
        const name = /@\w+/.exec(json.src)?.[0];
        const text = ` code posted ${name ? `by ${name} ` : ""}on Mastodon`;
        const href = safeLink(json.src);
        if (!href) {
            const fragment = document.createDocumentFragment();
            fragment.append(heart(), text);
            return fragment;
        }
        const link = document.createElement("a");
        link.setAttribute("href", href);
        link.append(heart(), text);
        return link;
    }
    return document.createDocumentFragment();
}
