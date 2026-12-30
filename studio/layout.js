"use strict";

// Persist only known IDs. An intentionally empty list differs from corrupt data.
function normalizeLayout(saved, metrics=overviewMetrics, pages=nav) {
    function chosen(ids, catalog, defaults) {
        if (!Array.isArray(ids)) return defaults;
        const known = Array.from(new Set(ids.filter(id => typeof id==="string" && Object.hasOwn(catalog,id))));
        return known.length || !ids.length ? known : defaults;
    }
    return {
        metrics:chosen(saved?.metrics, metrics, ["netR","drawdown","winRate","holding","wallet"]),
        tools:chosen(saved?.tools, pages, ["home","calendar","risk","orders"]),
        columns:[3,4,5].includes(saved?.columns) ? saved.columns : 4
    };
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
    function toggle(key) {
        const items = selected(), at = items.indexOf(key);
        if (at<0) { items.push(key); reveal(key); }
        else items.splice(at,1);
    }
    function move(key, to) {
        const items = selected(), from = items.indexOf(key);
        if (from<0 || from===to || to<0 || to>=items.length) return;
        items.splice(from,1);
        items.splice(to,0,key);
        reveal(key);
    }
    function reset() {
        const defaults = normalizeLayout();
        draft[section.value] = defaults[section.value];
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
    function selectedRow(key,index) {
        const items = selected();
        const columns = section.value==="tools" ? draft.columns : 5;
        const direction = items.indexOf(dragging.value)<index ? "after" : "before";
        const mark = target.value===key && dragging.value!==key;
        const action = (title, name, fn, disabled=false) => h("button",{
            title, "aria-label":title+label(key), disabled, onClick:fn, innerHTML:icon(name)
        });
        return [
            index%columns===0 ? h("div",{class:"row-marker",key:"row-"+index},"第 "+(index/columns+1)+" 行") : null,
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
                        selected().map(selectedRow) : h("p","从左侧选择要显示的"+(menuMode?"工具":"卡片")))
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

if (typeof module!=="undefined") module.exports = {normalizeLayout};
