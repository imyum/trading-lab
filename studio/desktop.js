"use strict";

// Rebuild tabs from known display fields. Never restore DOM, forms, orders,
// generated IDs, or arbitrary properties from a previous app version.
function restoreTab(saved, destinations, sortable) {
    const text = value => typeof value==="string" ? value : "";
    const date = value => /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? value : "";
    const choice = (value, options) => options.includes(value) ? value : options[0];
    const f = saved?.filters || {};
    const filters = {};
    for (const k of ["symbol","entry_method","direction","exit_reason","status","tag","q"]) {
        if (text(f[k])) filters[k] = f[k];
    }
    for (const k of ["from","to"]) if (date(f[k])) filters[k] = f[k];
    for (const k of ["grade","mistake"]) {
        const values = Array.isArray(f[k]) ? f[k].filter(v => typeof v==="string") : [];
        if (values.length) filters[k] = values;
    }
    if (f.untagged===true) filters.untagged = true;
    if (f.basis==="平仓") filters.basis = "平仓";
    return {
        key:Object.hasOwn(destinations,text(saved?.key)) ? saved.key : "new",
        query:text(saved?.query),
        y:Number.isFinite(saved?.y) ? Math.max(0,saved.y) : 0,
        filters,
        ledgerPage:Number.isSafeInteger(saved?.ledgerPage) && saved.ledgerPage>0 ? saved.ledgerPage : 1,
        sortKey:Object.hasOwn(sortable,text(saved?.sortKey)) ? saved.sortKey : "start",
        descending:saved?.descending!==false,
        month:/^\d{4}-\d{2}$/.test(text(saved?.month)) ? saved.month : "",
        selectedStart:date(saved?.selectedStart),
        calendarPeriod:choice(saved?.calendarPeriod,["日","周","月"]),
        calendarAll:saved?.calendarAll===true,
        unit:choice(saved?.unit,["净 R","金额"]),
        mode:choice(saved?.mode,["累计收益","回撤","逐笔","滚动 20 笔"]),
        reviewMode:choice(saved?.reviewMode,["全部","待复盘","有失误","未成交","亏损","盈利"]),
        marketMode:choice(saved?.marketMode,["全部有效","有行情","待核对","接近极值","回吐最多","撤单触价"]),
        costBandUnit:choice(saved?.costBandUnit,["USDT","R"]),
        hourStep:choice(saved?.hourStep,[4,2,6])
    };
}

function createDesktop(bridge, saved) {
    const root = document.documentElement;
    root.classList.add("desktop");
    root.classList.toggle("native-window", !!bridge);

    $("#new-tab").innerHTML = icon("plus");
    $("#preferences").innerHTML = icon("settings")+"偏好设置";
    const options = $("#options");
    const theme = $("#theme-toggle");
    function syncTheme() {
        const light = root.classList.contains("light");
        bridge?.theme(light);
        theme.innerHTML = icon("theme")+"切换主题<small>"+(light?"浅色":"深色")+"</small>";
    }
    syncTheme();
    document.addEventListener("splash-theme", syncTheme);
    theme.onclick = async () => {
        options.hidePopover();
        const light = root.classList.toggle("light");
        syncTheme();
        theme.disabled = true;
        try { await saveTheme(light); }
        catch (error) {
            root.classList.toggle("light", !light);
            syncTheme();
            toast(error.message);
        } finally { theme.disabled = false; }
    };
    $("#preferences").onclick = () => {
        options.hidePopover();
        if (db) settings();
    };
    function showUpdate(state) {
        document.dispatchEvent(new CustomEvent("update-status",{detail:state}));
        if (state.status!=="ready") return;
        const button = $("#restart");
        button.hidden = false;
        button.textContent = "重启更新";
        button.title = "安装 Trading Lab "+state.version;
        button.onclick = () => bridge.restart();
    }
    bridge?.onUpdate(showUpdate);
    bridge?.updateState().then(showUpdate);

    let nextId = 0;
    const makeTab = state => ({id:++nextId, ...restoreTab(state, nav, columns)});
    const blank = () => makeTab();
    const tabs = Array.isArray(saved?.tabs) && saved.tabs.length ? saved.tabs.map(makeTab) : [blank()];
    let active = Number.isInteger(saved?.active) && tabs[saved.active] || tabs[0];
    let switching = false, loaded = false, layout = saved?.layout;
    let previous, pending = Promise.resolve(true), timer;

    function capture() {
        Object.assign(active, {filters, ledgerPage, sortKey, descending, month, selectedStart,
            calendarPeriod, calendarAll, unit, mode, reviewMode, marketMode, costBandUnit, hourStep, y:scrollY});
    }
    function activate(tab) {
        active = tab;
        ({filters, ledgerPage, sortKey, descending, month, selectedStart, calendarPeriod,
            calendarAll, unit, mode, reviewMode, marketMode, costBandUnit, hourStep} = tab);
    }
    activate(active);
    view = active.key;

    function flush() {
        if (!bridge || !loaded) return pending;
        clearTimeout(timer);
        capture();
        const json = JSON.stringify({version:1, active:tabs.indexOf(active), layout,
            tabs:tabs.map(({id,...state}) => state)});
        if (json!==previous) {
            previous = json;
            pending = bridge.writeSession(json).catch(() => false).then(ok => {
                if (!ok && previous===json) {
                    previous = undefined;
                    toast("无法保存标签页和首页布局，下一次更改时将重试");
                }
                return ok;
            });
        }
        return pending;
    }
    function ready() {
        // Wait until the journal and the initial view have loaded successfully.
        // Closing during startup must not replace a session with a blank tab.
        const y = active.y;
        window.scrollTo(0, y);
        $("#splash")?.addEventListener("close", () => window.scrollTo(0, y), {once:true});
        loaded = true;
        if (!bridge) return;
        const later = () => { clearTimeout(timer); timer = setTimeout(flush, 220); };
        window.addEventListener("scroll", later, {passive:true});
        $("#tool-search").addEventListener("input", later);
    }
    const tablist = $("#tabs");
    const home = createLauncher(() => active, key => go(key), key => select({...blank(), key}),
        layout, next => { layout = next; flush(); });
    const caption = tab => nav[tab.key] || "新标签页";

    // A keyed Vue component keeps the button and its keyboard focus on redraw.
    const {h, render:mount} = Vue;
    const Tab = ({tab, selected, title}) => h("div", {
        class:"desk-tab", "data-selected":String(selected),
        onAuxclick(event) { if (event.button===1) close(tab); }
    }, [
        h("button", {
            role:"tab", title, "aria-selected":String(selected), tabindex:selected?0:-1,
            "aria-controls":tab.key==="new"?"launchpad":"page",
            onClick:() => select(tab)
        }, [
            tab.key==="new" ? null : h("i", {"aria-hidden":"true", innerHTML:icon(tab.key)}),
            h("span", title)
        ]),
        h("button", {
            class:"close-tab", title:"关闭标签页 (Ctrl+W)", "aria-label":"关闭"+title,
            onClick:() => close(tab), innerHTML:icon("close")
        })
    ]);
    function paintTabs() {
        mount(h(Vue.Fragment, tabs.map(tab => h(Tab, {
            key:tab.id, tab, selected:tab===active, title:caption(tab)
        }))), tablist);
        tablist.querySelector('[aria-selected=true]').scrollIntoView({inline:"nearest", block:"nearest"});
        document.title = caption(active)+" · Trading Lab";
        // A draw can adjust pagination or the selected calendar period. Capture
        // its final values, after the view has finished rendering.
        if (loaded && !switching) queueMicrotask(flush);
    }


    function render(key) {
        active.key = key;
        paintTabs();
        const landing = key==="new";
        $("#launchpad").hidden = !landing;
        root.classList.toggle("landing", landing);
        if (landing) {
            $("header").replaceChildren();
            page.replaceChildren();
        }
        return landing;
    }

    async function select(next, removed) {
        if (switching || !db || active===next || document.querySelector("dialog[open]")) return;
        switching = true;
        try {
            options.hidePopover();
            const ok = await go(next.key, () => {
                capture();
                if (removed) tabs.splice(tabs.indexOf(removed), 1);
                if (!tabs.includes(next)) tabs.push(next);
                activate(next);
            });
            if (ok) {
                window.scrollTo(0, next.y);
                flush();
            }
        } finally { switching = false; }
    }
    function close(tab) {
        if (switching) return;
        const i = tabs.indexOf(tab);
        if (active===tab) return select(tabs[i+1] || tabs[i-1] || blank(), tab);
        tabs.splice(i,1);
        paintTabs();
    }
    tablist.onwheel = event => {
        if (!event.deltaY || tablist.scrollWidth<=tablist.clientWidth) return;
        event.preventDefault();
        tablist.scrollLeft += event.deltaY;
    };

    function cycle(step) {
        return select(tabs[(tabs.indexOf(active)+step+tabs.length)%tabs.length]);
    }
    tablist.onkeydown = async event => {
        if (!["ArrowLeft","ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        await cycle(event.key==="ArrowRight"?1:-1);
        tablist.querySelector('[aria-selected=true]').focus();
    };
    $("#new-tab").onclick = () => select(blank());
    $("#brand-home").onclick = () => {
        if (db && view!=="new") go("new");
    };
    document.addEventListener("keydown", async event => {
        if (!event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
        const key = event.key.toLowerCase();
        if (!["t","w","tab","k","r"].includes(key)) return;
        event.preventDefault();
        if (event.repeat && key!=="tab") return;
        if (!db || document.querySelector("dialog[open]")) return;
        if (key==="t") await select(blank());
        if (key==="w") close(active);
        if (key==="tab") await cycle(event.shiftKey ? -1 : 1);
        if (key==="k") {
            if (view!=="new") await select(blank());
            if (view==="new") $("#tool-search").select();
        }
    }, true);
    paintTabs();
    return {render, showHome:home, ready, flush};
}

if (typeof module!=="undefined") module.exports = {restoreTab};
