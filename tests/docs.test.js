"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(file, "utf8");
const markdown = folder => fs.readdirSync(path.join(root, folder))
    .filter(file => file.endsWith(".md")).map(file => path.join(folder, file));

// GitHub strips punctuation from the simple, unique headings in these guides.
function anchors(file) {
    return [...read(file).matchAll(/^#{1,6} +(.+)$/gm)]
        .map(([, title]) => title.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-"));
}

test("public documentation links, images and section anchors resolve locally", () => {
    const docs = ["README.md", "CONTRIBUTING.md", "CHANGELOG.md", "THIRD_PARTY.md",
        ...markdown("docs"), ...markdown(".github"), ...markdown(".github/ISSUE_TEMPLATE")];
    for (const source of docs) {
        const file = path.join(root, source);
        const body = read(file).replace(/^`{3}[\s\S]*?^`{3}/gm, "");
        for (const match of body.matchAll(/\]\(([^)]+)\)|(?:src|href)="([^"]+)"/g)) {
            const link = match[1] || match[2];
            if (/^(?:https?:|mailto:)/i.test(link)) continue;
            const [relative, id] = decodeURIComponent(link).split("#");
            const target = relative ? path.resolve(path.dirname(file), relative) : file;
            const context = source + " → " + link;
            assert.ok(target.startsWith(root + path.sep), context);
            // GitHub paths are case-sensitive, including on Windows checkouts.
            assert.ok(fs.existsSync(target) && fs.readdirSync(path.dirname(target)).includes(path.basename(target)), context);
            if (id) assert.ok(anchors(target).includes(id), context);
        }
    }
});
