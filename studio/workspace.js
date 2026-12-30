"use strict";

// The workbench owns event lifetimes (page, comparison, panel, zoom).
// Slots contain rendered HTML. Plain, user-supplied labels go through esc.
function createWorkspace({act, esc}) {
    const grid = (layout, ...children) => `<div class="${layout}">${children.join("")}</div>`;
    const row = (left, right) => grid("between", left, right);
    const kpis = (...items) => grid("kpis", ...items);
    const empty = (message = "此范围暂无符合条件的交易") => grid("empty", message);
    const pill = (text, tone = "") => `<span class="pill ${tone}">${esc(text)}</span>`;

    function card(title, body, actions = "") {
        const heading = title ? grid("between card-heading", `<h2>${title}</h2>`, actions) : "";
        return `<section class="card">${heading}${body}</section>`;
    }

    // Use a native button only for a component with an action. Keyboard
    // activation and focus then cover the same area as the pointer target.
    function item(classes, content, onOpen) {
        return onOpen
            ? `<button type="button" class="${classes}" ${act(onOpen)}>${content}</button>`
            : grid(classes, content);
    }

    function tile(label, value, detail, onOpen, spark = "") {
        return item("kpi", `<small>${label}</small><b>${value}</b><small>${detail}</small>${spark}`, onOpen);
    }

    function line(label, value, onOpen) {
        return item("line between", `<span>${label}</span><span>${value}</span>`, onOpen);
    }

    function story(title, detail, value, onOpen) {
        return item("story", `<span class="between"><strong>${title}</strong>${value}</span>
            <span class="story-detail">${detail}</span>`, onOpen);
    }

    function table(headers, contents) {
        const head = headers.map(label => `<th scope="col">${label}</th>`).join("");
        return grid("scroll", `<table><thead><tr>${head}</tr></thead><tbody>${contents}</tbody></table>`);
    }

    function tr(values, onOpen) {
        const cells = values.map(value => `<td>${value}</td>`).join("");
        return `<tr${onOpen ? " " + act(onOpen) : ""}>${cells}</tr>`;
    }

    return {row, card, empty, pill, tile, kpis, grid, line, story, table, tr};
}
