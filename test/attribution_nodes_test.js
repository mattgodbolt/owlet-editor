import {describe, expect, it} from "vitest";
import {attributionNodes} from "../src/attribution-nodes";

function render(json, v) {
    const container = document.createElement("div");
    container.append(attributionNodes(json, v));
    return container;
}

describe("Attribution", () => {
    it("shows a Twitter author as before", () => {
        const c = render({author: "@someone"}, 1);
        expect(c.textContent).toBe("♥code originally posted by @someone on Twitter");
        expect(c.querySelector("span.heart").textContent).toBe("♥");
    });
    it("shows a Twitter author containing markup as text", () => {
        const author = '<img src=x onerror="window.pwned=1">';
        const c = render({author}, 1);
        expect(c.querySelector("img")).toBeNull();
        expect(c.textContent).toContain(author);
        expect(c.innerHTML).not.toContain("<img");
    });
    it("links a Mastodon post", () => {
        const src = "https://mastodon.example/@someone/12345";
        const c = render({src}, 3);
        expect(c.querySelector("a").getAttribute("href")).toBe(src);
        expect(c.textContent).toBe("♥ code posted by @someone on Mastodon");
        expect(c.querySelector("span.heart")).not.toBeNull();
    });
    it.each([
        ["a javascript: url", "javascript:alert(1)//@x"],
        ["an attribute breakout", `https://x.example/@x' onmouseover='alert(1)`],
        ["no url at all", "not a url"],
    ])("does not link %s", (_name, src) => {
        const c = render({src}, 3);
        const href = c.querySelector("a")?.getAttribute("href") ?? "";
        expect(href).not.toMatch(/^javascript:/);
        expect(c.querySelector("[onmouseover]")).toBeNull();
        expect(c.textContent).toContain("code posted");
    });
    it("leaves a non-http link as plain text", () => {
        const c = render({src: "javascript:alert(1)//@x"}, 3);
        expect(c.querySelector("a")).toBeNull();
        expect(c.textContent).toBe("♥ code posted by @x on Mastodon");
    });
    it("does not print null without an @name", () => {
        const c = render({src: "https://mastodon.example/12345"}, 3);
        expect(c.textContent).toBe("♥ code posted on Mastodon");
    });
});
