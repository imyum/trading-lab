"use strict";

const assert = require("node:assert/strict");
const cards = ["drawdown","netR","winRate","holding","net","profitFactor"];
const shortcuts = ["risk","home","calendar","orders","diary","wallet","market"];

async function checkLayout(page, shot, restart) {
    const el = css=>page.locator(css);
    const settings = el("#layout-dialog");
    const click = name=>settings.getByRole("button",{name,exact:true}).click();
    const open = async () => {
        await el("#layout-settings").click();
        await settings.locator(".layout-choices").first().waitFor();
        await settings.evaluate(d=>Promise.all(d.getAnimations().map(a=>a.finished)));
    };
    const picked = key=>settings.locator('[data-picked="'+key+'"]');
    const toggle = key=>settings.locator('[data-option="'+key+'"]').click();
    const values = attr=>settings.locator("["+attr+"]").evaluateAll((a,k)=>a.map(x=>x.getAttribute(k)),attr);
    const metrics = ()=>el("#summary [data-metric]").evaluateAll(a=>a.map(x=>x.dataset.metric));
    const tools = ()=>el("#tools [data-tool]").evaluateAll(a=>a.map(x=>x.dataset.tool));
    const rows = ()=>el("#tools [data-tool]").evaluateAll(a=>Object.values(Object.groupBy(a,x=>x.offsetTop)).map(a=>a.length));
    const verify = async () => {
        assert.deepEqual(await metrics(),cards);
        assert.deepEqual(await tools(),shortcuts);
        assert.deepEqual(await rows(),[3,3,1]);
    };
    if (!restart) {
        const button = el("#layout-settings"), mask = el("#mask-amounts");
        const background = () => button.evaluate(async b=>{
            await Promise.allSettled(b.getAnimations().map(a=>a.finished));
            return getComputedStyle(b).backgroundColor;
        });
        await mask.hover();
        assert.equal(await background(),"rgba(0, 0, 0, 0)");
        assert.ok(await button.evaluate(b=>{
            const css=getComputedStyle(b);
            return b.offsetWidth===b.offsetHeight && css.borderWidth==="0px" && parseFloat(css.borderRadius)<b.offsetWidth/4;
        }));
        await mask.focus();
        await page.keyboard.press("Tab");
        assert.ok(await button.evaluate(b=>b.matches(":focus-visible") && getComputedStyle(b).outlineStyle!=="none"));
        await button.hover();
        assert.notEqual(await background(),"rgba(0, 0, 0, 0)");
        const unmasked = await el("#summary").innerHTML();
        await mask.click();
        assert.deepEqual(await el("#summary small").allTextContents(),["净收益","区间净额","","中位","当前风险"]);
        assert.equal(await el("#summary small svg").count(),5);
        assert.equal(await el("#summary .spark, #summary .ratio-ring, #summary b[class]").count(),0);
        await shot("masked");
        await mask.click();
        assert.equal(await el("#summary").innerHTML(),unmasked);
        await open();
        assert.equal((await values("data-option")).length,28);
        await toggle("wallet");
        await click("取消");
        assert.equal((await metrics()).length,5);
        await open();
        await click("移除钱包余额");
        await toggle("net");
        await toggle("profitFactor");
        await click("上移最大回撤");
        assert.deepEqual(await values("data-picked"),cards);
        await shot("layout-metrics");
        await click("菜单导航");
        await click("3 个");
        for (const key of ["diary","wallet","market"]) await toggle(key);
        await picked("risk").dragTo(picked("home"));
        assert.deepEqual(await values("data-picked"),shortcuts);
        assert.equal(await settings.locator(".row-marker").count(),3);
        await shot("layout-tools");
        await click("保存");
        await verify();
        await el("#mask-amounts").click();
        assert.equal(await el('#summary .stat[aria-label$="数据已隐藏"]').count(),6);
        assert.equal(await el("#summary small svg").count(),4);
        await el("#mask-amounts").click();
        return;
    }
    await verify();
    await open();
    await click("菜单导航");
    await click("5 个");
    await shot("layout-wide");
    await click("保存");
    assert.deepEqual(await rows(),[5,2]);
    await open();
    for (const key of await values("data-picked")) await toggle(key);
    await click("菜单导航");
    for (const key of await values("data-picked")) await toggle(key);
    await click("保存");
    assert.deepEqual(await metrics(),[]);
    assert.deepEqual(await tools(),[]);
    await el("#tool-search").fill("钱包");
    assert.deepEqual(await tools(),["wallet"]);
    await el("#tool-search").clear();
    await el("#empty-tools").click();
    await click("恢复本栏默认");
    await click("交易概览");
    await click("恢复本栏默认");
    await click("保存");
    assert.equal((await metrics()).length,5);
    assert.deepEqual(await tools(),["home","calendar","risk","orders"]);
    assert.deepEqual(await rows(),[4]);
}

module.exports = {checkLayout};
