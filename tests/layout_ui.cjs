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
    const rows = (items="#tools [data-tool]")=>el(items).evaluateAll(a=>Object.values(Object.groupBy(a,x=>x.offsetTop)).map(a=>a.length));
    const drag = async (item, point) => {
        const box = await el(item).boundingBox();
        await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
        await page.mouse.down();
        await page.mouse.move(box.x+box.width/2+12,box.y+box.height/2);
        const [x,y] = await point();
        await page.mouse.move(x,y);
        await page.mouse.up();
        assert.equal(await el(".launch-drag").count(),0);
    };
    const verify = async (counts=[3,3,1]) => {
        assert.deepEqual(await metrics(),cards);
        assert.deepEqual(await tools(),shortcuts);
        assert.deepEqual(await rows(),counts);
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
        assert.equal((await values("data-option")).length,36);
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
        for(const key of ["homepage","entry","ladder"])assert.ok((await values("data-option")).includes(key));
        await click("3 个");
        for (const key of ["diary","wallet","market"]) await toggle(key);
        await picked("risk").dragTo(picked("home"));
        assert.deepEqual(await values("data-picked"),shortcuts);
        assert.equal(await settings.locator(".row-marker").count(),3);
        await shot("layout-tools");
        await click("保存");
        await verify();
        // Move into a full three-column row and then put the displaced card back.
        await el("#tools").evaluate(n=>n.scrollIntoView({block:"center"}));
        const after = key=>async()=>{
            const b = await el('#tools [data-tool="'+key+'"]').boundingBox();
            return [b.x+b.width+3,b.y+b.height/2];
        };
        const orders = '#tools [data-tool="orders"]';
        await drag(orders,after("risk"));
        assert.deepEqual(await tools(),["risk","orders","home","calendar","diary","wallet","market"]);
        await drag(orders,after("calendar"));
        await verify();
        // The last cell of a full row must be reachable from an earlier row.
        const center = key=>async()=>{
            const b = await el('#tools [data-tool="'+key+'"]').boundingBox();
            return [b.x+b.width/2,b.y+b.height/2];
        };
        const risk = '#tools [data-tool="risk"]';
        await drag(risk,center("wallet"));
        assert.deepEqual(await tools(),["home","calendar","orders","diary","wallet","risk","market"]);
        await drag(risk,center("home"));
        await verify();
        // Keep the order but put the third shortcut on its own row.
        await el("#tools").evaluate(n=>n.scrollIntoView({block:"start"}));
        const first = await el('#tools [data-tool="risk"]').boundingBox();
        const second = await el(orders).boundingBox();
        const gap = async()=>{
            await page.mouse.move(first.x+first.width*1.55,(first.y+first.height+second.y)/2);
            await el("#tools .row-drop").waitFor();
            await el(orders).evaluate(n=>Promise.allSettled(n.getAnimations().map(a=>a.finished)));
        };
        const calendar = '#tools [data-tool="calendar"]';
        await drag(calendar,async()=>{
            await gap();
            const lower = await el(orders).boundingBox();
            assert.ok(lower.y+30<(await el(".drag-actions").boundingBox()).y);
            await page.mouse.move(lower.x+30,lower.y+30);
            assert.equal(await el("#tools .row-drop").count(),0);
            assert.equal(await el(calendar).evaluate(n=>n.style.gridRowStart),"2");
            await page.keyboard.press("Escape");
            return [lower.x+30,lower.y+30];
        });
        await verify();
        await drag(calendar,async()=>{
            await gap();
            const b = await el("#tools .row-drop").boundingBox();
            await page.mouse.move(b.x+b.width*.5,b.y+b.height*.3);
            assert.ok((await el(orders).boundingBox()).y>second.y+first.height*.8);
            await shot("drag-light");
            return [b.x+b.width*.5,b.y+b.height*.3];
        });
        await verify([2,1,3,1]);
        await el("#mask-amounts").click();
        assert.equal(await el('#summary .stat[aria-label$="数据已隐藏"]').count(),6);
        assert.equal(await el("#summary small svg").count(),4);
        await el("#summary").evaluate(n=>n.scrollIntoView({block:"center"}));
        await drag('#summary [data-metric="net"]',async()=>{
            assert.equal(await el("#summary .row-drop").count(),0);
            assert.equal(await el(".drag-copy b").textContent(),"••••");
            const b = await el('[data-drop="cancel"]').boundingBox();
            return [b.x+b.width-10,b.y+20];
        });
        await el("#mask-amounts").click();
        assert.deepEqual(await rows("#summary [data-metric]"),[5,1]);
        return;
    }
    await verify([2,1,3,1]);
    assert.deepEqual(await rows("#summary [data-metric]"),[5,1]);
    await open();
    await click("菜单导航");
    assert.equal(await settings.locator(".row-marker").count(),4);
    await click("5 个");
    await shot("layout-wide");
    await click("保存");
    assert.deepEqual(await rows(),[2,1,4]);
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
