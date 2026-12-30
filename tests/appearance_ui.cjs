"use strict";
const assert = require("node:assert/strict");

async function checkPreferences(page, shot) {
    const el = s=>page.locator(s);
    const panel = el("#panel");
    const click = name=>panel.getByRole("button",{name,exact:true}).click();
    const open = async () => {
        await el("#more-menu").click();
        assert.deepEqual(await el("#options button").evaluateAll(nodes=>nodes.map(n=>n.id)),["preferences","theme-toggle"]);
        await el("#preferences").click();
        await panel.locator("#riseColorHex").waitFor();
        await panel.evaluate(p=>Promise.allSettled(p.getAnimations().map(a=>a.finished)));
    };
    const current = () => page.evaluate(()=>db.settings);
    const before = await current();
    await open();
    assert.doesNotMatch(await panel.textContent(), /风险阶梯|期初余额|回放起点|模拟钱包|已锁定/);
    assert.deepEqual(await panel.locator(".segments button").allInnerTexts(),["外观与开屏","交易与回放","手续费与滑点","软件更新"]);
    await shot("settings-dark");
    await click("软件更新");
    const automatic = el("#automatic");
    assert.equal(await automatic.isChecked(),true);
    await shot("updates");
    await automatic.uncheck();
    await click("取消");
    await open();
    await click("软件更新");
    assert.equal(await automatic.isChecked(),true);
    await automatic.uncheck();
    await click("保存设置");
    await panel.waitFor({state:"hidden"});
    assert.equal(await page.evaluate(async ()=>(await window.tradingLab.updateState()).automatic),false);
    await open();
    await click("交换颜色");
    assert.equal(await el("#riseColor").inputValue(),"#f23645");
    await click("恢复默认");
    assert.equal(await el("#riseColor").inputValue(),"#00bcd4");
    await el("#riseColorHex").fill("#abc");
    await click("保存设置");
    await panel.locator("[role=alert]").filter({hasText:"色值"}).waitFor();
    await click("取消");
    await open();
    assert.equal(await el("#riseColorHex").inputValue(),"#00bcd4");
    assert.equal(await el("#splashSymbol input").inputValue(),"BTC-USDT-SWAP");
    await el("#splashSymbol input").click();
    await el("#splashSymbol [role=option]").filter({hasText:"SOL-USDT-SWAP"}).click();
    await el("#riseColorHex").fill("#169a70");
    await el("#fallColorHex").fill("dd455b");
    await click("交易与回放");
    await el("#currency").waitFor();
    assert.equal(await el("#default_symbol").evaluate(n=>n.value),before.default_symbol);
    await shot("settings-trading");
    await click("手续费与滑点");
    await el("#maker_fee").waitFor();
    await shot("settings-costs");
    await click("外观与开屏");
    assert.equal(await el("#splashSymbol input").inputValue(),"SOL-USDT-SWAP");
    const saved = page.waitForResponse(r=>r.url().endsWith("/preferences"));
    const warmed = page.waitForRequest(r=>r.url().endsWith("/splash-market"));
    await click("保存设置");
    await warmed;
    const prefs = await (await saved).json();
    assert.deepEqual(prefs.splashMarket,{provider:"OKX",symbol:"SOL-USDT-SWAP"});
    await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue("--rise").trim()==="#169a70");
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--fall").trim()),"#dd455b");
    assert.deepEqual(await current(),before);

    // Hold a falling series until the sample chart has unfolded. Both the candles
    // and the EMA must then move without replacing the SVG or delaying entry.
    let release;
    const wait = new Promise(resolve=>release=resolve);
    const bars = Array.from({length:160},(_,i)=>[3600000*(i+1),260-i,261-i,258-i,259-i]);
    await page.route("**/splash-cache",route=>route.fulfill({json:{bars:[],source:"sample",stale:true}}),{times:1});
    await page.route("**/splash-market",async route=>{
        await wait;
        await route.fulfill({json:{bars,source:"live",stale:false}});
    },{times:1});
    await page.reload();
    const chart = el("#splash .market");
    const shape = ()=>chart.evaluate(svg=>[
        svg.querySelector(".candle").getAttribute("transform"),svg.querySelector(".average").getAttribute("d")
    ]);
    await el('#splash [data-market="sample"]').waitFor();
    await el("#splash .enter").waitFor();
    assert.equal(await el("#splash .rise rect").first().evaluate(n=>getComputedStyle(n).fill),"rgb(22, 154, 112)");
    const sample = await shape();
    release();
    await el('#splash [data-market="transition"]').waitFor();
    await page.waitForTimeout(300);
    const middle = await shape();
    await el('#splash [data-market="live"]').waitFor();
    const live = await shape();
    for (let k=0;k<2;k++) assert.equal(new Set([sample[k],middle[k],live[k]]).size,3);
    assert.equal(await chart.locator(".fall").count(),60);
    await shot("splash-falling");
    await el("#splash .enter").click();
    await el("#splash").waitFor({state:"detached"});
    await open();
    assert.equal(await el("#splashSymbol input").inputValue(),"SOL-USDT-SWAP");
    await click("恢复默认");
    await el("#splashSymbol input").fill("OKX:BTCUSDT.P");
    await el("#splashSymbol input").press("Enter");
    await click("保存设置");
    await panel.waitFor({state:"hidden"});
    await page.waitForFunction(()=>db.preferences.splashMarket?.symbol==="BTC-USDT-SWAP"&&db.preferences.riseColor==="#00bcd4");
    assert.deepEqual(await current(),before);
}

module.exports = {checkPreferences};
