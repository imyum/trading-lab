export default function ({parentElement, data, setTriggerValue}) {
    const grid = parentElement.querySelector(".month");
    const focused = grid.querySelector("button:focus")?.dataset.day;
    const content = document.createDocumentFragment();
    for (const name of ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]) {
        const label = document.createElement("span");
        label.className = "weekday";
        label.textContent = name;
        content.append(label);
    }
    for (const cell of data.cells) {
        const tile = document.createElement(cell.count ? "button" : "div");
        if (cell.day) {
            tile.className = "date";
            const label = document.createElement("span");
            label.textContent = cell.day;
            tile.append(label);
        }
        if (cell.count) {
            tile.type = "button";
            tile.dataset.day = cell.day;
            tile.dataset.outcome = cell.outcome;
            tile.setAttribute("aria-pressed", String(data.selected === cell.day));
            tile.setAttribute("aria-label", cell.day + " 日，" + cell.outcome + "，净 R " + cell.multiple + "，净收益 " + cell.net + "，" + cell.count + " 笔");
            const amount = document.createElement("strong");
            amount.textContent = (cell.outcome === "盈利" ? "+" : "") + cell.multiple + " R";
            amount.title = amount.textContent;
            const count = document.createElement("small");
            count.textContent = cell.net + " · " + cell.count + " 笔";
            tile.append(amount, count);
            tile.onclick = () => setTriggerValue("day", cell.day);
        }
        content.append(tile);
    }
    grid.replaceChildren(content);
    if (focused) grid.querySelector('button[data-day="' + focused + '"]')?.focus({preventScroll: true});
}
