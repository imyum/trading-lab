"use strict";

// Tabs and the launcher share one ordered list of destinations.
const menu = {
    "复盘": {home:"复盘总览", market:"行情回放", calendar:"交易日历", gallery:"截图复盘", diary:"心得日记"},
    "训练": {training:"决策训练", portrait:"个人画像", strategies:"策略研究"},
    "分析": {risk:"回撤&成本", compare:"分组对照", behavior:"交易习惯", lab:"规则实验", entry:"入场研究"},
    "交易管理": {orders:"订单管理", contracts:"合约管理", wallet:"钱包记录", ladder:"阶梯履历"},
    "工作台": {homepage:"Trading Lab 主页"}
};
const nav = Object.assign({}, ...Object.values(menu));
const navGroups = Object.entries(menu).map(([group, pages]) => [group, Object.keys(pages)]);

function createLauncher(current, open, saved, saveLayout) {
    const metrics = $("#summary"), tools = $("#tools"), search = $("#tool-search"), drawer = $("#tool-drawer");
    const aliases = {diary:"心得日志", gallery:"复盘截图", market:"K线 回放", lab:"实验室", wallet:"余额 充值 出金",
        risk:"回撤与成本 回测与成本 回测&成本", entry:"策略拟合 入场样本 先触止盈 主动止损 B1 B2 B3 续持 离场分析",
        ladder:"风险阶梯 升档 晋级 降档 回退 档位 时间轴"};
    const catalog = navGroups.flatMap(([group, keys]) => keys.map(key => ({
        key, words:[group, key, nav[key], aliases[key]].join(" ").toLowerCase()
    })));
    let layout = normalizeLayout(saved);
    let masked = false;

    function drop(section, key, target) {
        const next = target==="delete" ? removeLayoutCard(layout,section,key)
            : moveLayoutCard(layout,section,key,target);
        if (next===layout) return;
        layout = next;
        if (section==="metrics") summary();
        else filterTools();
        saveLayout(layout);
    }
    const cancelMetric = bindLauncherDrag(metrics,"metrics",()=>layout,drop);
    const cancelTool = bindLauncherDrag(tools,"tools",()=>search.value.trim() ? null : layout,drop);

    // Search the entire catalog, even when no shortcuts are pinned.
    const tiles = new Map();
    function tileFor(key) {
        if (!tiles.has(key)) {
            const tile = document.createElement("button");
            tile.className = "tool";
            tile.dataset.tool = key;
            tile.title = nav[key]+" · Ctrl + 单击保留导航页";
            tile.innerHTML = '<span class="miniature">'+menuPreview(key)+'</span>'+
                '<span class="tool-icon" aria-hidden="true">'+toolSymbol(key)+'</span>'+
                '<span class="tool-name">'+nav[key]+'</span>';
            tiles.set(key, tile);
        }
        return tiles.get(key);
    }
    function filterTools() {
        cancelTool();
        const term = search.value.trim().toLowerCase();
        const keys = term ? catalog.filter(item => item.words.includes(term)).map(item => item.key) : layout.tools;
        tools.style.setProperty("--columns",layout.columns);
        tools.replaceChildren(...keys.map(key=>{
            const tile = tileFor(key);
            // Search reuses the same nodes, but never the shortcut row breaks.
            tile.style.gridColumnStart = !term && layout.toolBreaks?.includes(key) ? "1" : "";
            return tile;
        }));
        $("#no-results").hidden = !term || keys.length>0;
        $("#empty-tools").hidden = !!term || keys.length>0;
    }
    function onSearch() { current().query = search.value; filterTools(); }
    search.oninput = onSearch;
    search.onkeydown = event => {
        if (event.key==="Enter" && !event.isComposing) tools.firstElementChild?.click();
    };
    $("#no-results button").onclick = () => {
        search.value = "";
        onSearch();
        search.focus();
    };

    drawer.innerHTML = '<div class="drawer-top"><h2 id="drawer-title" tabindex="-1" autofocus>全部工具</h2>'+
        '<button class="drawer-close" aria-label="关闭" title="关闭 (Esc)">'+icon("close")+'</button></div>'+
        '<div class="drawer-list">'+navGroups.map(([group,keys]) =>
            '<section><h3>'+group+'</h3>'+keys.map(key =>
                '<button data-tool="'+key+'" title="Ctrl + 单击保留导航页">'+icon(key)+nav[key]+'</button>'
            ).join("")+'</section>'
        ).join("")+'</div>';
    $("#show-tools").onclick = () => {
        drawer.showModal();
        drawer.querySelector(".drawer-list").scrollTop = 0;
    };
    drawer.querySelector(".drawer-close").onclick = () => drawer.close();
    function navigate(event) {
        const button = event.target.closest("[data-tool]");
        if (!button || event.button>1) return;
        event.preventDefault();
        if (drawer.open) drawer.close();
        open(button.dataset.tool, !event.ctrlKey && event.button!==1);
    }
    for (const list of [tools,drawer]) {
        list.onmousedown = event => {
            if (event.button===1 && event.target.closest("[data-tool]")) event.preventDefault();
        };
        list.onclick = list.onauxclick = navigate;
    }

    const mask = $("#mask-amounts");
    function summary() {
        cancelMetric();
        mask.hidden = !layout.metrics.length;
        mask.title = masked ? "显示数据" : "隐藏数据";
        mask.setAttribute("aria-label",mask.title);
        mask.innerHTML = overviewEye(masked);
        renderOverview(layout.metrics, masked);
        // Defer research to journals which actually show one of its cards.
        if(!masked && layout.metrics.some(id=>id.startsWith("entry"))){
            EntryUI.loadOverview(()=>{
                if(current().key==="new"&&!masked&&layout.metrics.length)renderOverview(layout.metrics,false);
            });
        }
        if (!layout.metrics.length) {
            metrics.innerHTML = '<button id="empty-summary">'+icon("plus")+'选择概览卡片</button>';
            $("#empty-summary").onclick = () => customize("metrics");
        }
    }
    mask.onclick = () => { masked = !masked; summary(); };
    function customize(section) {
        editLayout(layout, section, next => {
            layout = next;
            current().query = "";
            saveLayout(layout);
            show();
        });
    }
    $("#layout-settings").innerHTML = icon("settings");
    $("#layout-settings").onclick = () => customize("metrics");
    $("#empty-tools").insertAdjacentHTML("afterbegin",icon("plus"));
    $("#empty-tools").onclick = () => customize("tools");

    function show() {
        search.value = current().query;
        filterTools();
        summary();
    }
    return show;
}
