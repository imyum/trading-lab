export default function ({parentElement, data, setTriggerValue}) {
    const table = parentElement.querySelector("table");
    const header = document.createElement("tr");
    const hidden = new Set(data.hidden);
    for (const [index, title] of data.headers.entries()) {
        const cell = document.createElement("th");
        cell.hidden = hidden.has(index);
        cell.scope = "col";
        if (title === "操作") {
            cell.textContent = title;
        } else {
            const button = document.createElement("button");
            const active = title === data.sort;
            button.type = "button";
            button.dataset.field = title;
            button.title = "按" + title + (active && !data.descending ? "降序" : "升序") + "排列";
            button.textContent = title + (active ? (data.descending ? " ↓" : " ↑") : "");
            if (active) cell.setAttribute("aria-sort", data.descending ? "descending" : "ascending");
            cell.append(button);
        }
        header.append(cell);
    }
    table.tHead.replaceChildren(header);

    const rows = document.createDocumentFragment();
    const actions = [
        ["detail", "查看详情", "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z"],
        ["edit", "编辑", "M4 16.5 15.8 4.7a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L7.5 20 3 21Z M14 6.5l3.5 3.5"],
        ["delete", "删除", "M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7"],
        ["images", "查看截图", "M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M3 17l5-5 4 4 4-6 5 6 M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z"],
    ];
    for (const {id, cells, hasImages} of data.rows) {
        const row = document.createElement("tr");
        row.dataset.id = id;
        row.dataset.status = cells[1];
        for (const [index, value] of cells.entries()) {
            const cell = row.insertCell();
            cell.hidden = hidden.has(index);
            if (data.headers[index] === "失误类型" && value) {
                const preview = document.createElement("span");
                preview.className = "mistake-preview";
                preview.textContent = value;
                cell.title = value;
                cell.append(preview);
            } else if (data.headers[index] === "标签" && value.length) {
                for (const tag of value) {
                    const chip = document.createElement("span");
                    chip.className = "tag";
                    chip.textContent = tag;
                    cell.append(chip);
                }
            } else {
                cell.textContent = value.length ? value : "—";
            }
        }
        const actionCell = row.insertCell();
        actionCell.hidden = hidden.has(cells.length);
        for (const [kind, label, pathData] of actions) {
            if (kind === "images" && !hasImages) continue;
            const button = document.createElement("button");
            button.type = "button";
            button.title = label;
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("viewBox", "0 0 24 24");
            svg.setAttribute("aria-hidden", "true");
            const path = document.createElementNS(svg.namespaceURI, "path");
            path.setAttribute("d", pathData);
            svg.append(path);
            button.append(svg);
            button.dataset.action = kind;
            button.setAttribute("aria-label", label + " · " + id.slice(0, 8));
            actionCell.append(button);
        }
        rows.append(row);
    }
    table.tBodies[0].replaceChildren(rows);

    function handleClick(event) {
        const sort = event.target.closest("button[data-field]");
        if (sort) {
            setTriggerValue("action", {kind: "sort", field: sort.dataset.field});
            return;
        }
        const button = event.target.closest("button[data-action]");
        if (button) {
            setTriggerValue("action", {kind: button.dataset.action, id: button.closest("tr").dataset.id});
        }
    }
    table.addEventListener("click", handleClick);
    return () => table.removeEventListener("click", handleClick);
}
