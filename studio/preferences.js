"use strict";

const defaultSplashMarket = {provider:"OKX", symbol:"BTC-USDT-SWAP"};

// Keep all panes mounted. Edits belong to this dialog until Save.
async function settings() {
    const bridge = window.tradingLab;
    const updates = await bridge?.updateState();
    const {settings:trade, preferences:prefs, contracts} = db;
    const codes = Object.keys(contracts);
    const symbols = uniq([...codes.map(code=>code+"USDT.P"), trade.default_symbol]);
    const colors = {riseColor:"#00bcd4", fallColor:"#f23645"};
    const source = {
        provider:defaultSplashMarket.provider, defaultSymbol:defaultSplashMarket.symbol,
        choices:codes.map(code=>code+"-USDT-SWAP")
    };
    const symbol = prefs.splashMarket?.provider===source.provider ? prefs.splashMarket.symbol : source.defaultSymbol;
    const fees = {
        maker_fee:"Maker 手续费", taker_fee:"Taker 手续费",
        maker_slippage:"Maker 滑点", taker_slippage:"Taker 滑点"
    };
    const tabs = ["外观与开屏","交易与回放","手续费与滑点","软件更新"];
    const find = selector => panel.querySelector(selector);
    const hex = value => typeof value==="string" && /^#?[a-f0-9]{6}$/i.test(value) ? "#"+value.slice(-6).toLowerCase() : "";
    let saving = false;

    function select(name) {
        const index = tabs.indexOf(name);
        panel.querySelectorAll(".segments button").forEach((button,i) => {
            button.classList.toggle("active",i===index);
            button.setAttribute("aria-pressed",String(i===index));
        });
        panel.querySelectorAll(".preference-panes > section").forEach((pane,i) => pane.inert=i!==index);
    }

    function colorField(id,label) {
        const value = hex(prefs[id]) || colors[id];
        return '<div class="tl-field"><label for="'+id+'">'+label+'</label>'+
            grid("color-field",inp(id,value,"color"),
                inp(id+"Hex",value,"text",'aria-label="'+label+'色值" autocomplete="off" spellcheck="false" maxlength="7"'))+
            '</div>';
    }
    function setColor(id,value) {
        find("#"+id).value = find("#"+id+"Hex").value = value;
    }
    function swap() {
        const rise = val("riseColor");
        setColor("riseColor",val("fallColor"));
        setColor("fallColor",rise);
    }
    function resetColors() {
        for (const id in colors) setColor(id,colors[id]);
    }
    function appearancePane() {
        return grid("dialog-label","<h3>涨跌配色</h3>",
            grid("color-tools",btn("交换颜色",swap,"flat"),btn("恢复默认",resetColors,"flat")))+
            grid("form",colorField("riseColor","上涨"),colorField("fallColor","下跌"))+
            LabDialogs.section("开屏标的",
                suggest("splashSymbol",source.choices,symbol,"开屏标的","选择合约或输入 "+source.provider+" 代码")+
                "<small>可输入 BTC-USDT 等代码。保存后在后台获取行情，12 小时内复用缓存。离线时优先显示上次行情。</small>",
                source.provider+" · 1 小时 · 60 根 · EMA20");
    }
    function tradingPane() {
        return field("默认标的",sel("default_symbol",symbols,trade.default_symbol))+
            "<small>修改后，下一笔订单使用新默认值，之后沿用上一笔标的。</small>"+
            grid("form",field("时区",inp("time_zone",trade.time_zone)),field("计价单位",inp("currency",trade.currency)))+
            "<small>时区用于订单录入和按日统计，可填写 UTC 或 UTC+8 等偏移值。</small>";
    }
    function feesPane() {
        return grid("form",...Object.entries(fees).map(([key,label])=>
            field(label,inp(key,trade.rates[key],"text",'inputmode="decimal"'))))+
            "<small>按小数填写，0.001 即 0.1%。新费率仅用于新订单及新冻结的规则。</small>";
    }
    function updatesPane() {
        return grid("dialog-label","<h3>Trading Lab "+esc(db.version)+"</h3>",
            '<button type="button" id="check-update">检查更新</button>')+
            '<small id="update-status" role="status"></small>'+
            LabDialogs.section("自动更新",
                '<label class="update-switch">启动时自动检查更新<input type="checkbox" role="switch" id="automatic"'+
                (updates?.automatic?' checked':'')+(updates?'':' disabled')+'></label>'+
                '<small>每次启动时检查一次 GitHub 正式版。新版会在后台下载，点击「重启更新」后才安装。关闭后仍可手动检查。</small>',
                "仅对此 Windows 用户生效");
    }
    function showStatus(state) {
        const {status="unavailable",version=""} = state || {};
        const messages = {
            unavailable:"请使用 Windows 安装版检查更新。",
            idle:"可随时手动检查新版本。",
            checking:"正在检查更新…",
            current:"已是最新版本。",
            downloading:"正在后台下载 "+version+"…",
            ready:"版本 "+version+" 已下载。关闭偏好设置后，点击标题栏的「重启更新」。",
            error:"检查或下载失败。请确认网络连接后重试。"
        };
        find("#update-status").textContent = messages[status];
        find("#check-update").disabled = !["idle","current","error"].includes(status);
    }

    function appearance() {
        return {
            riseColor:val("riseColor"),fallColor:val("fallColor"),
            splashMarket:{provider:source.provider,symbol:val("splashSymbol").trim()}
        };
    }
    function trading() {
        return {
            default_symbol:val("default_symbol"),time_zone:val("time_zone"),currency:val("currency"),
            rates:Object.fromEntries(Object.keys(fees).map(key=>[key,val(key)]))
        };
    }
    function invalid(tab,selector,message) {
        select(tabs[tab]);
        find(selector).focus();
        find("[role=alert]").textContent = message;
    }
    async function save() {
        if (saving) return;
        for (const id in colors) {
            const value = hex(val(id+"Hex"));
            if (!value) return invalid(0,"#"+id+"Hex","请输入六位十六进制色值，例如 #00BCD4。");
            setColor(id,value);
        }
        const look = appearance(), data = trading();
        if (!look.splashMarket.symbol) return invalid(0,"#splashSymbol input","请选择或输入开屏标的。");
        for (const key in fees) {
            const value = data.rates[key].trim();
            if (!value || !Number.isFinite(Number(value)) || Number(value)<0 || Number(value)>1)
                return invalid(2,"#"+key,fees[key]+"请填写 0 到 1 之间的小数。");
        }
        const changedLook = JSON.stringify(look)!==initialLook;
        const changedTrade = JSON.stringify(data)!==initialTrade;
        const automatic = find("#automatic").checked;
        const changedUpdates = updates && automatic!==updates.automatic;
        if (!changedLook && !changedTrade && !changedUpdates) return panel.close();

        const error = find("[role=alert]");
        error.textContent = "";
        saving = panel.inert = true;
        try {
            if (changedUpdates && !await bridge.setAutomatic(automatic))
                throw new Error("无法保存更新偏好，请检查本机的写入权限。");
            if (changedTrade) {
                if (changedLook) data.appearance = look;
                await api("settings",data);
            } else if (changedLook) {
                // A visual change only needs the shared CSS variables. Leave open drafts intact.
                const saved = await api("preferences",look);
                for (const key of Object.keys(look)) db.preferences[key] = saved[key];
                applyAppearance(db.preferences);
            }
        } catch (e) {
            if (changedUpdates) await bridge.setAutomatic(updates.automatic).catch(()=>{});
            error.textContent = e.message;
            return;
        } finally {
            saving = panel.inert = false;
        }
        panel.close();
        // Remounting a research page would discard its in-progress draft.
        if (changedTrade) await load(!ResearchUI.handles(view));
        // Read back the normalized symbol before the shared chart notifies subscribers.
        if (changedLook && db.preferences.splashMarket?.symbol!==symbol)
            document.dispatchEvent(new Event("splash-market-changed"));
        toast("已保存设置");
    }

    modal("偏好设置",() => grid("layout-toolbar",segments(tabs,tabs[0],select))+
        grid("preference-panes",...[appearancePane,tradingPane,feesPane,updatesPane].map((render,i)=>
            '<section aria-label="'+tabs[i]+'"'+(i?" inert":"")+'>'+render()+'</section>')),{
        className:"settings-dialog",
        canClose:()=>!saving,
        footer:()=>'<small role="alert"></small>'+cancelDialog()+btn("保存设置",save,"primary")
    });
    const initialLook = JSON.stringify(appearance()), initialTrade = JSON.stringify(trading());
    showStatus(updates);
    const report = event=>showStatus(event.detail);
    document.addEventListener("update-status",report);
    panel.addEventListener("close",()=>document.removeEventListener("update-status",report),{once:true});
    find("#check-update").onclick = async () => {
        try { await bridge.checkUpdate(); }
        catch { showStatus({status:"error"}); }
    };
    find(".segments").setAttribute("aria-label","偏好设置分类");
    find(".dialog-body").oninput = () => find("[role=alert]").textContent = "";
    for (const id in colors) {
        const picker = find("#"+id), code = find("#"+id+"Hex");
        picker.oninput = () => code.value = picker.value;
        code.oninput = () => { if (hex(code.value)) picker.value = hex(code.value); };
        code.onblur = () => { if (hex(code.value)) code.value = picker.value; };
    }
}
