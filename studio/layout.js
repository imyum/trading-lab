"use strict";

// Persist only known IDs. An intentionally empty list differs from corrupt data.
function normalizeLayout(saved, metrics=overviewMetrics, pages=nav) {
    function chosen(ids, catalog, defaults) {
        if (!Array.isArray(ids)) return defaults;
        const known = Array.from(new Set(ids.filter(id => typeof id==="string" && Object.hasOwn(catalog,id))));
        return known.length || !ids.length ? known : defaults;
    }
    const layout = {
        metrics:chosen(saved?.metrics, metrics, ["netR","drawdown","winRate","holding","wallet"]),
        tools:chosen(saved?.tools, pages, ["home","calendar","risk","orders"]),
        columns:[3,4,5].includes(saved?.columns) ? saved.columns : 4
    };
    if (Array.isArray(saved?.toolBreaks) && Array.isArray(saved.tools)) {
        const starts = new Set(saved.toolBreaks);
        const breaks = layout.tools.slice(1).filter(id => starts.has(id) && saved.tools.includes(id));
        if (breaks.length) layout.toolBreaks = breaks;
    }
    return layout;
}

function layoutRows(layout,section) {
    const starts = new Set(section==="tools" ? layout.toolBreaks : []);
    const width = section==="tools" ? layout.columns : 5, rows = [];
    for (const id of layout[section]) {
        if (!rows.length || rows.at(-1).length===width || starts.has(id)) rows.push([]);
        rows.at(-1).push(id);
    }
    return rows;
}

function removeLayoutCard(layout,section,key) {
    return moveLayoutCard(layout,section,key,{remove:true});
}

// All drop slots refer to the rows before the source card was lifted.
function moveLayoutCard(layout,section,key,target) {
    if (!target || !["metrics","tools"].includes(section)) return layout;
    if (target.newRow && section!=="tools") return layout;
    const rows = layoutRows(layout,section);
    const from = rows.findIndex(row => row.includes(key));
    if (from<0) return layout;
    const source = rows[from], at = source.indexOf(key);
    // Track the row itself while its first card may be removed or replaced.
    const manual = new Set(section==="tools" ? rows.filter(row => layout.toolBreaks?.includes(row[0])) : []);
    const {row,index} = target, dest = rows[row];
    if (target.remove) {
        source.splice(at,1);
    } else if (target.newRow) {
        if (!Number.isInteger(row) || row<0 || row>rows.length) return layout;
        if (source.length===1 && (row===from || row===from+1)) return layout;
        source.splice(at,1);
        const inserted = [key];
        rows.splice(row,0,inserted);
        manual.add(inserted);
        if (dest) manual.add(dest);
    } else {
        if (!Number.isInteger(row) || !dest || !Number.isInteger(index) || index<0 || index>dest.length) return layout;
        const slot = source===dest && at<index ? index-1 : index;
        if (source===dest && at===slot) return layout;
        source.splice(at,1);
        dest.splice(slot,0,key);
    }

    if (section==="metrics") return {...layout,metrics:rows.flat()};

    // One move creates at most one hole and one overflow. A forced row can
    // receive overflow, but never gives up its first card to fill a hole.
    const width = layout.columns;
    for (const [i,current] of rows.entries()) {
        if (current.length>width) {
            if (!rows[i+1]) rows.push([]);
            rows[i+1].unshift(current.pop());
        } else if (current.length<width && rows[i+1]?.length && !manual.has(rows[i+1])) {
            current.push(rows[i+1].shift());
        }
    }
    const kept = rows.filter(cards => cards.length);
    const next = {...layout,tools:kept.flat()};
    const breaks = kept.slice(1).filter(cards => manual.has(cards)).map(cards => cards[0]);
    if (breaks.length) next.toolBreaks = breaks;
    else delete next.toolBreaks;
    return next;
}

function editLayout(layout, initial, onSave) {
    const dialog = $("#layout-dialog");
    const {h, ref, reactive, nextTick, createApp} = Vue;
    const draft = reactive(normalizeLayout(layout));
    const section = ref(initial);
    const metricGroups = Object.entries(Object.groupBy(Object.keys(overviewMetrics), key=>overviewMetrics[key].group));
    const selected = () => draft[section.value];
    const label = key => section.value==="tools" ? nav[key] : overviewMetrics[key].label;
    const listBox = ref(null);
    const dragging = ref(""), target = ref("");

    function reveal(key) {
        nextTick(() => listBox.value?.querySelector('[data-picked="'+key+'"]')?.scrollIntoView({block:"nearest"}));
    }
    function applySection(next) {
        draft[section.value] = next[section.value];
        if (section.value!=="tools") return;
        if (next.toolBreaks) draft.toolBreaks = next.toolBreaks;
        else delete draft.toolBreaks;
    }
    function toggle(key) {
        const items = selected(), at = items.indexOf(key);
        if (at<0) { items.push(key); reveal(key); }
        else applySection(removeLayoutCard(draft,section.value,key));
    }
    function move(key, to) {
        const items = selected(), from = items.indexOf(key);
        if (from<0 || from===to || to<0 || to>=items.length) return;
        const rows = layoutRows(draft,section.value);
        const row = rows.findIndex(cards => cards.includes(items[to]));
        const index = rows[row].indexOf(items[to])+Number(from<to);
        applySection(moveLayoutCard(draft,section.value,key,{row,index}));
        reveal(key);
    }
    function reset() {
        const defaults = normalizeLayout();
        applySection(defaults);
        if (section.value==="tools") draft.columns = defaults.columns;
        listBox.value.scrollTop = 0;
    }
    function endDrag() { dragging.value = target.value = ""; }
    function dragHandlers(key, index) {
        return {
            draggable:true,
            onDragstart(event) {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain",key);
                dragging.value = key;
            },
            onDragover(event) {
                if (!dragging.value) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                target.value = key;
            },
            onDragleave(event) {
                if (target.value===key && !event.currentTarget.contains(event.relatedTarget)) target.value = "";
            },
            onDrop(event) {
                event.preventDefault();
                move(dragging.value,index);
                endDrag();
            },
            onDragend:endDrag
        };
    }
    const glyph = name => h("span",{"aria-hidden":"true", innerHTML:icon(name)});
    const selectBar = (title, items, value, apply) => h("div",{class:"segments",role:"group","aria-label":title},
        items.map(([id,name]) => h("button",{
            key:id, class:id===value?"active":"", "aria-pressed":id===value, onClick:()=>apply(id)
        },name)));
    function choices([group, keys]) {
        return h("section",{key:group},[
            h("h3",group),
            h("div",{class:"layout-choices"},keys.map(key => {
                const active = selected().includes(key);
                return h("button",{
                    key, "data-option":key,"aria-pressed":active, onClick:()=>toggle(key)
                },[section.value==="tools" ? glyph(key) : null, label(key), glyph(active?"check":"plus")]);
            }))
        ]);
    }
    function selectedRow(key,index,rowNumber) {
        const items = selected();
        const direction = items.indexOf(dragging.value)<index ? "after" : "before";
        const mark = target.value===key && dragging.value!==key;
        const action = (title, name, fn, disabled=false) => h("button",{
            title, "aria-label":title+label(key), disabled, onClick:fn, innerHTML:icon(name)
        });
        return [
            rowNumber ? h("div",{class:"row-marker",key:"row-"+index},"第 "+rowNumber+" 行") : null,
            h("div",{
                key, "data-picked":key, class:["layout-picked",{"is-dragging":dragging.value===key}],
                "data-insert":mark ? direction : null, ...dragHandlers(key,index)
            },[
                glyph("grip"), h("span",{class:"picked-name"},label(key)),
                action("上移","up",()=>move(key,index-1), index===0),
                action("下移","down",()=>move(key,index+1), index===items.length-1),
                action("移除","close",()=>toggle(key))
            ])
        ];
    }
    function editor() {
        const menuMode = section.value==="tools";
        const rowNumbers = new Map(layoutRows(draft,section.value).map((row,i) => [row[0],i+1]));
        return [
            h("div",{class:"layout-toolbar"},[
                selectBar("编辑区域",[["metrics","交易概览"],["tools","菜单导航"]],section.value,v=>section.value=v),
                menuMode ? h("div",{class:"layout-width"},["每行显示",
                    selectBar("每行显示", [3,4,5].map(n=>[n,n+" 个"]),draft.columns,n=>draft.columns=n)
                ]) : null
            ]),
            h("div",{key:section.value,class:"layout-panes"},[
                h("div",{class:["layout-catalog",{"metric-catalog":!menuMode}]}, (menuMode?navGroups:metricGroups).map(choices)),
                h("div",{class:"layout-order"},[
                    h("div",{class:"order-heading"},[
                        h("h3",{"aria-live":"polite"},"已选 "+selected().length+" 项"), h("small","拖动或点击箭头排序")
                    ]),
                    h("div",{class:"ordered-list",ref:listBox}, selected().length ?
                        selected().map((key,i) => selectedRow(key,i,rowNumbers.get(key))) :
                        h("p","从左侧选择要显示的"+(menuMode?"工具":"卡片")))
                ])
            ])
        ];
    }
    LabDialogs.open(dialog,"新标签页设置",()=>"",{
        footer:()=>'<button class="flat layout-reset">恢复本栏默认</button>'+
            '<button class="flat layout-cancel">取消</button><button class="primary layout-save">保存</button>'
    });
    const app = createApp({render:editor});
    app.mount(dialog.querySelector(".dialog-body"));
    dialog.querySelector(".layout-reset").onclick = reset;
    dialog.querySelector(".layout-cancel").onclick = () => dialog.close();
    dialog.querySelector(".layout-save").onclick = () => {
        dialog.close();
        onSave(normalizeLayout(draft));
    };
    dialog.addEventListener("close",() => app.unmount(),{once:true});
}

if (typeof module!=="undefined") module.exports = {normalizeLayout,layoutRows,moveLayoutCard,removeLayoutCard};
