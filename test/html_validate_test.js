import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {HtmlValidate} from "html-validate";
import {attributionNodes} from "../src/attribution-nodes.js";

// Pages we author. index.html is a Vite/EJS template, so its template tags are removed before checking.
const AuthoredPages = ["index.html", "src/root.html", "src/analytics.html"];

const validator = new HtmlValidate({
    extends: ["html-validate:recommended"],
    rules: {
        // Style preferences that the existing markup does not follow; none of them is a mistake.
        "void-style": "off",
        "no-trailing-whitespace": "off",
        "no-inline-style": "off",
        // Our buttons are never inside a form, so the default type of "submit" does nothing.
        "no-implicit-button-type": "off",
        // role="region" on a div is valid ARIA; <section> would also change the layout.
        "prefer-native-element": "off",
    },
});

const problemsIn = async (markup, name = "test.html") => {
    const {results} = await validator.validateString(markup, name);
    return results.flatMap(result =>
        result.messages.map(m => `${name}:${m.line}:${m.column} ${m.ruleId} ${m.message}`),
    );
};

describe("HTML validation", () => {
    it.each(AuthoredPages)("%s is valid HTML", async page => {
        const markup = readFileSync(page, "utf8").replace(/<%[\s\S]*?%>/g, "");
        expect(await problemsIn(markup, page)).toEqual([]);
    });

    // The markup that JS puts into the page is checked inside the element it is put into.
    it.each([
        ["Twitter", 1, {author: "someone"}],
        ["Mastodon", 3, {src: "https://example.social/@someone/123"}],
    ])("the %s attribution is valid HTML", async (_name, version, json) => {
        const like = document.createElement("span");
        like.id = "like";
        like.append(attributionNodes(json, version));
        const kudos = document.createElement("div");
        kudos.className = "kudos";
        kudos.append(like);
        expect(like.childNodes.length).toBeGreaterThan(0);
        expect(await problemsIn(kudos.outerHTML)).toEqual([]);
    });

    // Guards the check itself: this is the mistake that went unnoticed in root.html for nearly three years.
    it("rejects a link that is never closed", async () => {
        const problems = await problemsIn(
            "<p>inspired by <a href='https://example.com'>a site</p>",
        );
        expect(problems.join("\n")).toMatch(/close-order/);
    });
});
