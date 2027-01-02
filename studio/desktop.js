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
        hourStep:choice(saved?.hourStep,[4,2,6]),
        ladderReverse:saved?.ladderReverse===true,
        entryHours:choice(saved?.entryHours,[24,4,72,168]),
        entrySection:choice(saved?.entrySection,["入场样本","特征对照","离场分析","策略拟合"])
    };
}

// Keep the selected copy at its own position when migrating an older session.
function restoreTabs(saved, makeTab) {
    const source = Array.isArray(saved?.tabs) && saved.tabs.length ? saved.tabs : [{}];
    const index = Number.isInteger(saved?.active) && saved.active>=0 && saved.active<source.length ? saved.active : 0;
    const active = makeTab(source[index]);
    const seen = new Set([active.key]), tabs = [];
    source.forEach((state,i) => {
        if (i===index) return tabs.push(active);
        const tab = makeTab(state);
        if (seen.has(tab.key)) return;
        seen.add(tab.key);
        tabs.push(tab);
    });
    return {tabs,active};
}

// Keep the Vue nodes and saved session in their original order until drop.
// Tabs share one width, so the untransformed distance between two titles
// gives us a stable slot size even while neighbors slide out of the way.
function bindTabDrag(list, drop) {
    let cancel, suppressClick = false;
    list.addEventListener("click",event=>{
        if (!suppressClick || !event.detail) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    },true);
    list.addEventListener("pointerdown",start=>{
        if (cancel || !start.isPrimary || start.button!==0) return;
        suppressClick = false;
        const button = start.target.closest("[role=tab]");
        if (!button || list.children.length<2) return;
        const nodes = [...list.children], source = button.parentElement;
        const from = nodes.indexOf(source), id = start.pointerId;
        const pitch = nodes[1].getBoundingClientRect().left - nodes[0].getBoundingClientRect().left;
        const initialScroll = list.scrollLeft;
        const controller = new AbortController(), opts = {signal:controller.signal};
        let x = start.clientX, to = from, frame, dragging = false;
        button.setPointerCapture(id);

        function preview() {
            const dx = Math.max(-from*pitch, Math.min((nodes.length-1-from)*pitch,
                x-start.clientX+list.scrollLeft-initialScroll));
            source.style.transform = "translateX("+dx+"px)";
            const next = from+Math.round(dx/pitch);
            if (next===to) return;
            to = next;
            nodes.forEach((node,i)=>{
                if (i===from) return;
                const shift = i>from && i<=to ? -pitch : i<from && i>=to ? pitch : 0;
                node.style.transform = shift ? "translateX("+shift+"px)" : "";
            });
        }
        function track() {
            frame = null;
            const {left,right} = list.getBoundingClientRect();
            const scroll = list.scrollLeft;
            if (x<left+28) list.scrollLeft -= 12;
            else if (x>right-28) list.scrollLeft += 12;
            preview();
            if (list.scrollLeft!==scroll) frame = requestAnimationFrame(track);
        }
        function move(event) {
            if (event.pointerId!==id) return;
            if (!(event.buttons & 1)) return finish(event);
            x = event.clientX;
            if (!dragging) {
                if (Math.abs(x-start.clientX)<6) return;
                dragging = true;
                list.classList.add("sorting");
                source.classList.add("moving-tab");
            }
            if (!frame) track();
        }
        function finish(event) {
            if (event?.pointerId!=null && event.pointerId!==id) return;
            const released = event?.type==="pointerup";
            suppressClick = dragging || !released;
            // Capture also sends a vertical release outside the tab back to
            // its button. Only a release on the title counts as a click.
            if (!suppressClick) {
                const hit = document.elementFromPoint(event.clientX,event.clientY);
                suppressClick = !button.contains(hit);
            }
            cancel = null;
            controller.abort();
            cancelAnimationFrame(frame);
            if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
            if (!dragging) return;
            if (released) {
                x = event.clientX;
                preview();
            }
            list.classList.remove("sorting");
            source.classList.remove("moving-tab");
            for (const node of nodes) node.style.transform = "";
            if (released) drop(from,to);
            else list.scrollLeft = initialScroll;
        }
        cancel = finish;
        button.addEventListener("pointermove",move,opts);
        button.addEventListener("pointerup",finish,opts);
        button.addEventListener("pointercancel",finish,opts);
        button.addEventListener("lostpointercapture",finish,opts);
        list.addEventListener("scroll",()=>{ if (dragging) preview(); },opts);
        window.addEventListener("blur",finish,opts);
        window.addEventListener("resize",finish,opts);
        window.addEventListener("keydown",event=>{
            if (event.key==="Escape" || event.key==="Tab" || event.key.startsWith("Arrow") || event.ctrlKey)
                finish(event);
            else if (event.key==="Enter" || event.key===" ") event.preventDefault();
        },{...opts,capture:true});
    });
    return ()=>cancel?.();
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
    const makeTab = state => ({id:++nextId, context:{}, ...restoreTab(state, nav, columns)});
    let {tabs,active} = restoreTabs(saved,makeTab);
    const findTab = key => tabs.find(tab => tab.key===key);
    // Keep closed pages local to this window. Only open tabs belong in the journal.
    const closed = [];
    let switching = false, loaded = false, layout = saved?.layout;
    let previous, pending = Promise.resolve(true), timer;

    function capture() {
        Object.assign(active, {filters, ledgerPage, sortKey, descending, month, selectedStart,
            calendarPeriod, calendarAll, unit, mode, reviewMode, marketMode, costBandUnit, hourStep,
            ladderReverse, entryHours, entrySection, y:scrollY});
    }
    function activate(tab) {
        active = tab;
        view = tab.key;
        ({filters, ledgerPage, sortKey, descending, month, selectedStart, calendarPeriod,
            calendarAll, unit, mode, reviewMode, marketMode, costBandUnit, hourStep,
            ladderReverse, entryHours, entrySection} = tab);
    }
    activate(active);

    function flush() {
        if (!bridge || !loaded) return pending;
        clearTimeout(timer);
        capture();
        const json = JSON.stringify({version:1, active:tabs.indexOf(active), layout,
            tabs:tabs.map(({id,context,...state}) => state)});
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
        if (saved?.tabs?.length!==tabs.length) later();
        window.addEventListener("scroll", later, {passive:true});
        $("#tool-search").addEventListener("input", later);
    }
    function later() {
        if (!loaded || !bridge) return;
        clearTimeout(timer);
        timer = setTimeout(flush, 220);
    }
    const tablist = $("#tabs");
    // On Windows, middle-button autoscroll consumes auxclick on long pages.
    tablist.addEventListener("mousedown",event=>{
        if (event.button===1 && event.target.closest(".desk-tab")) event.preventDefault();
    });
    // Page identity is the catalog key. Explicit research tasks may change
    // the content of a tab, but a normal visit never changes its state.
    async function openPage(key, context, {replaceBlank=false, prepare}={}) {
        if (switching || !db || (key!=="new" && !Object.hasOwn(nav,key))) return;
        const existing = findTab(key);
        if (context && existing && !ResearchUI.acceptTask(key,existing.context,context)) return;
        if (prepare) {
            const source = active;
            if (!await prepare(context) || source!==active || findTab(key)!==existing) return;
        }
        const next = existing || makeTab({key});
        if (!existing && view!=="new" && key!=="new" && key!=="homepage")
            next.filters = structuredClone(filters);
        const replace = !existing && replaceBlank && view==="new";
        if (!context && !replace) return select(next);
        return select(next, () => {
            if (replace) tabs.splice(tabs.indexOf(active),1,next);
            if (context) {
                next.context = context;
                next.y = 0;
            }
        }, !!context);
    }
    const home = createLauncher(() => active, (key,replaceBlank) => openPage(key,undefined,{replaceBlank}),
        layout, next => { layout = next; flush(); });
    const cancelTabDrag = bindTabDrag(tablist, async (from,to) => {
        const tab = tabs[from];
        await select(tab, () => {
            tabs.splice(from,1);
            tabs.splice(to,0,tab);
        });
        if (active===tab) tablist.querySelector('[aria-selected=true]').focus({preventScroll:true});
    });
    const caption = tab => tab.key==="homepage" ? "主页" : nav[tab.key] || "新标签页";

    const menu = $("#tab-menu");
    let menuTab, menuButton;
    function dismissMenu() {
        if (menuTab) menu.hidePopover();
    }
    function showMenu(event,tab) {
        event.preventDefault();
        if (switching || !db || tablist.classList.contains("sorting")) return;
        dismissMenu();
        menuTab = tab;
        menuButton = event.currentTarget.querySelector("[role=tab]");
        menuButton.setAttribute("aria-expanded","true");
        menu.querySelector('[data-close="others"]').disabled = tabs.length===1;
        menu.querySelector('[data-close="right"]').disabled = tab===tabs.at(-1);
        menu.style.setProperty("--menu-x",(event.clientX || menuButton.getBoundingClientRect().left)+"px");
        menu.showPopover();
        menu.firstElementChild.focus({preventScroll:true});
    }
    menu.onbeforetoggle = event => {
        if (event.newState==="closed") {
            menuButton.removeAttribute("aria-expanded");
            menuTab = menuButton = null;
        }
    };
    menu.onclick = event => {
        const item = event.target.closest("button:enabled");
        if (!item || !menuTab) return;
        const tab = menuTab;
        dismissMenu();
        close(tab,item.dataset.close);
    };
    menu.onkeydown = event => {
        // Enter must activate the menu item without submitting a training answer.
        event.stopPropagation();
        if (event.key==="Tab") return dismissMenu();
        if (!["ArrowDown","ArrowUp","Home","End"].includes(event.key)) return;
        event.preventDefault();
        const items = [...menu.querySelectorAll("button:enabled")];
        const i = items.indexOf(document.activeElement);
        const next = event.key==="Home" ? 0 : event.key==="End" ? items.length-1
            : (i + (event.key==="ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next].focus();
    };
    window.addEventListener("blur",dismissMenu);
    window.addEventListener("resize",dismissMenu);
    tablist.addEventListener("scroll",dismissMenu);

    // A keyed Vue component keeps the button and its keyboard focus on redraw.
    const {h, render:mount} = Vue;
    const Tab = ({tab, selected, title}) => h("div", {
        class:"desk-tab", "data-selected":String(selected),
        onContextmenu:event => showMenu(event,tab),
        onAuxclick(event) { if (event.button===1) close(tab); }
    }, [
        h("button", {
            role:"tab", title, "aria-selected":String(selected), "aria-haspopup":"menu", tabindex:selected?0:-1,
            "aria-controls":tab.key==="new"?"launchpad":"page",
            onClick:() => select(tab)
        }, [
            tab.key==="new" || tab.key==="homepage" ? null : h("i", {"aria-hidden":"true", innerHTML:icon(tab.key)}),
            h("span", title)
        ]),
        h("button", {
            class:"close-tab", title:"关闭标签页 (Ctrl+W)", "aria-label":"关闭"+title,
            onClick:() => close(tab), innerHTML:icon("close")
        })
    ]);
    function paintTabs() {
        dismissMenu();
        cancelTabDrag();
        mount(h(Vue.Fragment, tabs.map(tab => h(Tab, {
            key:tab.id, tab, selected:tab===active, title:caption(tab)
        }))), tablist);
        tablist.querySelector('[aria-selected=true]').scrollIntoView({inline:"nearest", block:"nearest"});
        document.title = caption(active)+" · Trading Lab";
    }


    function render() {
        // In-page redraws can change pagination or filters, never tab titles.
        if (switching) paintTabs();
        else later();
        const landing = active.key==="new";
        $("#launchpad").hidden = !landing;
        root.classList.toggle("landing", landing);
        if (landing) {
            $("header").replaceChildren();
            page.replaceChildren();
        }
        return landing;
    }

    // Commit any tab change only after the active page can leave.
    // A background-only change must never remount an editor or ask to discard it.
    async function select(next, change, reload=false) {
        if (switching || !db || document.querySelector("dialog[open]")) return;
        if (active===next && !reload) {
            if (change) {
                change();
                paintTabs();
                later();
            }
            return;
        }
        switching = true;
        try {
            options.hidePopover();
            if (view==="diary" && !await DiaryUI.leave()) return;
            if (!ResearchUI.leave()) return;
            capture();
            change?.();
            if (!tabs.includes(next)) tabs.push(next);
            activate(next);
            draw();
            window.scrollTo(0, next.y);
            if (view==="market") autoSyncMarket(all);
            flush();
        } finally { switching = false; }
    }
    function close(tab, mode="current") {
        const i = tabs.indexOf(tab);
        if (i<0 || switching) return;
        const remove = new Set(mode==="right" ? tabs.slice(i+1)
            : mode==="others" ? tabs.filter(item=>item!==tab) : [tab]);
        if (!remove.size) return;
        const placeholder = remove.size===tabs.length ? makeTab() : null;
        const next = !remove.has(active) ? active : mode==="current" ? tabs[i+1] || tabs[i-1] || placeholder : tab;
        return select(next, () => {
            // Descending removal preserves the original indices for successive undos.
            for (let index=tabs.length-1; index>=0; index--) {
                if (!remove.has(tabs[index])) continue;
                closed.push({tab:tabs[index],index,placeholder});
                tabs.splice(index,1);
            }
        });
    }
    function reopen() {
        const entry = closed.at(-1);
        if (!entry) return;
        const replace = tabs.length===1 && active===entry.placeholder && !active.query;
        const existing = !replace && findTab(entry.tab.key);
        return select(existing || entry.tab, () => {
            closed.pop();
            if (existing) return;
            if (replace) tabs.pop();
            tabs.splice(entry.index,0,entry.tab);
        });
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
    const launch = () => openPage("new");
    $("#new-tab").onclick = launch;
    $("#brand-home").onclick = () => openPage("homepage");
    document.addEventListener("keydown", async event => {
        if (!event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
        const key = event.key.toLowerCase();
        if (!["t","w","tab","k","r"].includes(key)) return;
        event.preventDefault();
        if (event.repeat && key!=="tab") return;
        if (!db || document.querySelector("dialog[open]")) return;
        const target = menuTab || active;
        dismissMenu();
        if (key==="t") return event.shiftKey ? reopen() : launch();
        if (key==="w") close(target);
        if (key==="tab") await cycle(event.shiftKey ? -1 : 1);
        if (key==="k") {
            if (view!=="new") await launch();
            if (view==="new") $("#tool-search").select();
        }
    }, true);
    paintTabs();
    return {render, showHome:home, openPage, enterLab:launch, ready, flush,
        get context() { return active.context; },
        get scrollTop() { return active.y; }};
}

if (typeof module!=="undefined") module.exports = {restoreTab,restoreTabs};
