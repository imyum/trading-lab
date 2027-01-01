"use strict";

const assert = require("node:assert/strict");

async function checkLauncherDrag(page, shot) {
    const el = css => page.locator(css);
    const metrics = el("#summary > [data-metric]"), tools = el("#tools > [data-tool]");
    const layer = el(".launch-drag"), search = el("#tool-search"), mouse = page.mouse;
    const cards = ["netR","drawdown","winRate","holding","wallet"];
    const shortcuts = ["home","calendar","risk","orders"];
    const rows = items => items.evaluateAll(nodes => Object.values(Object.groupBy(nodes,n=>n.offsetTop))
        .map(row=>row.sort((a,b)=>a.offsetLeft-b.offsetLeft).map(n=>n.dataset.metric || n.dataset.tool)));
    const onLauncher = async () => {
        assert.ok(await el("#launchpad").isVisible());
        assert.deepEqual(await el("#tabs [role=tab]").allInnerTexts(),["新标签页"]);
        assert.equal(await el("dialog[open]").count(),0);
    };
    const cursor = item => item.evaluate(n=>getComputedStyle(n).cursor);
    const border = item => item.evaluate(async n=>{
        await Promise.allSettled(n.getAnimations().map(a=>a.finished));
        return getComputedStyle(n).borderColor;
    });
    await el("#launchpad h1").hover();
    const normal = await border(metrics.first());
    await metrics.first().hover();
    assert.notEqual(await border(metrics.first()),normal);
    for (const card of await metrics.all()) {
        assert.equal(await cursor(card),"pointer");
        await card.click();
        await onLauncher();
    }

    const center = async item => {
        const {x,y,width,height} = await item.boundingBox();
        return [Math.round(x+width/2),Math.round(y+height/2)];
    };
    const start = async item => {
        await item.scrollIntoViewIfNeeded();
        const [x,y] = await center(item);
        await mouse.move(x,y);
        await mouse.down();
        assert.equal(await cursor(item),"grabbing");
        await mouse.move(x+5,y);
        assert.ok(await layer.isHidden());
        await mouse.move(x+6,y);
        await layer.waitFor();
    };
    const release = async () => {
        await mouse.up();
        await layer.waitFor({state:"hidden"});
        await onLauncher();
    };
    const checkActions = async edge => {
        const actions = el(".drag-actions [data-drop]");
        assert.deepEqual(await actions.allTextContents(),["Delete","Cancel"]);
        assert.equal(await actions.locator("svg").count(),0);
        const zones = await actions.evaluateAll(nodes=>nodes.map(n=>{
            const r = n.getBoundingClientRect(), s = getComputedStyle(n);
            return {left:r.left, right:r.right, top:r.top, bottom:r.bottom,
                width:document.documentElement.clientWidth, height:innerHeight,
                glow:s.getPropertyValue("--glow").trim(),
                expected:s.getPropertyValue(n.dataset.drop==="delete"?"--fall":"--rise").trim(),
                gradient:getComputedStyle(n,"::before").backgroundImage,
                opacity:getComputedStyle(n,"::before").opacity};
        }));
        for (const [i,zone] of zones.entries()) {
            assert.ok(Math.abs(zone.left-i*zone.width/2)<1 && Math.abs(zone.right-(i+1)*zone.width/2)<1);
            assert.ok(edge==="top" ? zone.top===40 : zone.bottom===zone.height);
            assert.ok(zone.glow);
            assert.equal(zone.glow,zone.expected);
            assert.match(zone.gradient,/linear-gradient/);
            assert.equal(zone.opacity,"0.5");
        }
    };
    const overAction = async name => {
        // The far ends of both halves must work, well away from the labels.
        const target = el('.drag-actions [data-drop="'+name+'"]');
        const {x,y,width,height} = await target.boundingBox();
        await mouse.move(name==="delete" ? x+7 : x+width-7,y+height/2);
        await el('.drag-actions [data-drop="'+name+'"].is-target').waitFor();
    };
    const frame = el(".row-drop"), preview = el(".drag-source");
    const previewAt = async (x,y) => {
        await mouse.move(x,y);
        const copy = await el(".drag-copy").boundingBox();
        const near = (pointer,start,size)=>Math.min(Math.abs(pointer-start),Math.abs(pointer-start-size))<15;
        assert.ok(near(x,copy.x,copy.width) && near(y,copy.y,copy.height),"浮动副本跟随鼠标");
        const opacity = await preview.evaluate(n=>Number(getComputedStyle(n).opacity));
        assert.ok(opacity>0 && opacity<1,"目标位置有淡色卡片预览");
    };
    const previewSecond = async (items,expected) => {
        const target = await items.nth(1).boundingBox();
        await previewAt(target.x+target.width/4,target.y+target.height/2);
        assert.ok(await frame.isHidden());
        // Check the live grid positions before mouseup, independent of DOM order.
        assert.deepEqual(await rows(items),expected);
    };

    await start(metrics.last());
    assert.ok(await frame.isHidden());
    await checkActions("top");
    const reordered = [["netR","wallet","drawdown","winRate","holding"]];
    await previewSecond(metrics,reordered);
    await el("#summary").evaluate(n=>Promise.allSettled(n.getAnimations({subtree:true}).map(a=>a.finished)));
    await shot("drag-top");
    await release();
    assert.deepEqual(await rows(metrics),reordered);
    await start(metrics.first());
    await overAction("delete");
    await overAction("cancel");
    await release();
    assert.deepEqual(await rows(metrics),reordered);

    // Pick the new row relative to the original grid, before the preview expands it.
    const grid = el("#tools"), before = await grid.boundingBox();
    await start(tools.last());
    await checkActions("bottom");
    assert.ok(await frame.isHidden());
    await previewAt(before.x+before.width*.6,before.y+before.height+12);
    await frame.waitFor();
    assert.deepEqual(await frame.evaluate(n=>{
        const s = getComputedStyle(n);
        return [s.borderStyle,s.borderWidth];
    }),["dashed","2px"]);
    const outline = await frame.boundingBox(), area = await grid.boundingBox(), card = await preview.boundingBox();
    assert.ok(Math.abs(outline.x-area.x)<1 && Math.abs(outline.width-area.width)<1,"新行框覆盖整栏");
    assert.ok(outline.y>=before.y+before.height && area.height>before.height,"末行下方撑开新行");
    assert.ok(card.x>=outline.x-1 && card.x+card.width<outline.x+outline.width/3 &&
        card.y>=outline.y-1 && card.y+card.height<=outline.y+outline.height+1,"预览位于新行框左侧");
    const split = [shortcuts.slice(0,3),["orders"]];
    assert.deepEqual(await rows(tools),split);
    await shot("drag-row");
    await release();
    assert.deepEqual(await rows(tools),split);

    await start(tools.nth(2));
    const ordered = [["home","risk","calendar"],["orders"]];
    await previewSecond(tools,ordered);
    await release();
    assert.deepEqual(await rows(tools),ordered);

    for (const action of ["escape","cancel","outside"]) {
        await start(tools.first());
        if (action==="outside") await mouse.move(5,100);
        else if (action==="cancel") await overAction("cancel");
        else {
            await overAction("delete");
            await page.keyboard.press("Escape");
            await layer.waitFor({state:"hidden"});
        }
        await release();
        assert.deepEqual(await rows(tools),ordered,action);
    }
    await start(tools.nth(1));
    await overAction("delete");
    await release();
    const removed = [["home","calendar"],["orders"]];
    assert.deepEqual(await rows(tools),removed);
    assert.deepEqual(await rows(metrics),reordered);

    // Even an unpinned tool remains searchable. Search results cannot be rearranged.
    await search.fill("分析");
    await el('#tools [data-tool="risk"]').waitFor();
    await mouse.move(...await center(tools.first()));
    await mouse.down();
    await mouse.move(...await center(tools.nth(1)),{steps:4});
    assert.ok(await layer.isHidden());
    await release();
    await search.clear();
    assert.deepEqual(await rows(tools),removed);

    const settings = el("#layout-dialog");
    const click = name => settings.getByRole("button",{name,exact:true}).click();
    await el("#layout-settings").click();
    assert.equal(await settings.locator(".row-marker").count(),1);
    await click("菜单导航");
    assert.equal(await settings.locator(".row-marker").count(),2);
    const risk = settings.locator('[data-option="risk"]');
    assert.equal(await risk.getAttribute("aria-pressed"),"false");
    await risk.click();
    await click("保存");
    assert.deepEqual(await rows(tools),[["home","calendar"],["orders","risk"]]);
    await el("#layout-settings").click();
    await click("恢复本栏默认");
    await click("菜单导航");
    await click("恢复本栏默认");
    await click("保存");
    assert.deepEqual(await rows(metrics),[cards]);
    assert.deepEqual(await rows(tools),[shortcuts]);
    assert.equal(await search.inputValue(),"");
    await onLauncher();
}

module.exports = {checkLauncherDrag};
