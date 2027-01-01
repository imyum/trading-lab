"use strict";

const assert = require("node:assert/strict");

// The hover and keyboard checks leave one dashboard and one active new tab.
async function checkTabs(page) {
    const tabs = page.locator("#tabs [role=tab]"), close = page.locator("#tabs .close-tab");
    const search = page.locator("#tool-search"), mouse = page.mouse;
    const home = "复盘总览", blank = "新标签页", orders = "订单管理";
    const check = async (titles,active) => {
        await page.getByRole("tab",{name:active,exact:true,selected:true}).waitFor();
        assert.deepEqual(await tabs.allInnerTexts(),titles);
    };
    const backToNew = async () => {
        await check([home,blank],home);
        await tabs.last().click();
        await search.waitFor();
    };
    const reopen = async (titles,active) => {
        await page.keyboard.press("Control+Shift+t");
        await check(titles,active);
    };
    // With no history the shortcut must not fall through to Ctrl+T.
    await reopen([home,blank],blank);
    for (const options of [{},{button:"middle"},{modifiers:["Control"]}]) {
        await page.locator('#tools [data-tool="home"]').click(options);
        await backToNew();
    }
    await search.fill(home);
    await search.press("Enter");
    await check([home,blank],home);
    await page.keyboard.press("Control+k");
    await check([home,blank],blank);
    assert.equal(await search.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),home);
    await page.locator("#show-tools").click();
    await page.locator('#tool-drawer [data-tool="orders"]').click({modifiers:["Control"]});
    await check([home,blank,orders],orders);

    const drag = async (from,to,displaced,cancel=false) => {
        await from.hover();
        const start = await from.boundingBox(), end = await to.boundingBox();
        await mouse.down();
        await mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:8});
        if (displaced) {
            // Check the visible shift before mouseup, even if DOM order changes only on drop.
            await page.waitForFunction(([name,x]) => {
                const tab = [...document.querySelectorAll("#tabs [role=tab]")].find(t=>t.title===name);
                return tab && Math.abs(tab.getBoundingClientRect().x-x)<5;
            },[displaced,start.x]);
        }
        if (cancel) await page.keyboard.press("Escape");
        await mouse.up();
    };
    // Neither starting on a close button nor dropping over one should close a tab.
    await drag(close.first(),tabs.last());
    await check([home,blank,orders],orders);
    await tabs.first().hover();
    const first = await tabs.first().boundingBox();
    await mouse.down();
    await mouse.move(first.x+first.width/2,first.y+first.height+50);
    await mouse.up();
    await check([home,blank,orders],orders);
    await drag(tabs.nth(1),close.last(),orders);
    await check([home,orders,blank],blank);
    assert.equal(await search.inputValue(),home);
    await drag(tabs.first(),tabs.last(),orders,true);
    await check([home,orders,blank],blank);
    await drag(tabs.nth(1),tabs.first(),home);
    await check([orders,home,blank],orders);
    await page.keyboard.press("ArrowRight");
    await check([orders,home,blank],home);
    await tabs.first().click({button:"middle"});
    await backToNew();
    assert.equal(await search.inputValue(),home);

    // Middle-click closed the leftmost tab. Reopen it at its old position.
    const all = [orders,home,blank];
    await reopen(all,orders);
    const menu = page.locator('#tab-menu[role="menu"]');
    const item = label => menu.getByRole("menuitem",{name:label});
    const current = item("关闭当前标签页"), others = item("关闭其他标签页"), right = item("关闭右侧的标签页");
    const show = async tab => {
        await tab.click({button:"right"});
        await menu.waitFor();
    };
    const hidden = () => menu.waitFor({state:"hidden"});
    const choose = async action => {
        await action.click();
        await hidden();
    };

    await show(tabs.last());
    await check(all,orders);
    assert.ok(await right.isDisabled());
    assert.ok(await others.isEnabled());
    await page.keyboard.press("Escape");
    await hidden();
    await check(all,orders);

    // The context menu targets the background title without switching to it.
    await show(tabs.nth(1));
    await check(all,orders);
    await choose(current);
    await check([orders,blank],orders);
    await reopen(all,home);

    await show(tabs.first());
    await check(all,home);
    await choose(right);
    await check([orders],orders);
    await show(tabs.first());
    assert.ok(await others.isDisabled());
    assert.ok(await right.isDisabled());
    await page.locator("#titlebar .drag-space").click();
    await hidden();
    await show(tabs.first());
    await choose(current);
    await check([blank],blank);
    // Reopening immediately replaces the automatically created placeholder.
    await reopen([orders],orders);
    await reopen([orders,home],home);
    await reopen(all,blank);
    assert.equal(await search.inputValue(),home);

    // Reopening an already replaced tool selects the live tab in its new
    // position. A second undo must still restore the old search.
    await show(tabs.nth(1));
    await check(all,blank);
    await choose(others);
    await check([home],home);
    await page.keyboard.press("Control+t");
    await page.locator('#tools [data-tool="orders"]').click();
    await tabs.first().click();
    await reopen([home,orders],orders);
    await reopen([home,orders,blank],blank);
    assert.equal(await search.inputValue(),home);
    await close.nth(1).click();
    await check([home,blank],blank);
}

// Only a new destination inherits the dashboard filters.
async function checkDashboardLinks(page) {
    const tabs = page.locator("#tabs [role=tab]"), titles = ["复盘总览"];
    const button = name => page.locator("#page").getByRole("button",{name});
    const clear = page.getByRole("button",{name:"清除筛选",exact:true});
    const sample = page.locator("main header small"), filtered = await sample.innerText();
    await page.locator(".home-summary").getByRole("button",{name:"累计净 R"}).click();
    await page.locator("#panel[open]").waitFor();
    assert.deepEqual(await tabs.allInnerTexts(),titles);
    await page.keyboard.press("Escape");
    await page.evaluate(()=>window.scrollTo(0,48));
    for (const [label,title] of [
        ["钱包余额","钱包记录"],["回撤与成本","回撤与成本"],
        ["单笔期望 / 中位数","分组对照"],["全部分组","分组对照"],["行情回放","行情回放"]
    ]) {
        await button(label).scrollIntoViewIfNeeded();
        const y = await page.evaluate(()=>scrollY);
        await button(label).click();
        const existing = titles.includes(title);
        if (!existing) titles.push(title);
        assert.deepEqual(await tabs.allInnerTexts(),titles);
        assert.equal(await tabs.nth(titles.indexOf(title)).getAttribute("aria-selected"),"true");
        assert.equal(await page.locator("main header h1").innerText(),title);
        assert.equal(await page.evaluate(()=>scrollY),0);
        if (existing) {
            assert.ok(!await clear.isVisible());
            assert.equal(await page.locator("#min").inputValue(),"3");
        } else if (title!=="钱包记录") {
            assert.equal(await sample.innerText(),filtered);
            if (title==="分组对照") {
                const minimum = page.locator("#min");
                assert.equal(await minimum.inputValue(),"1");
                await minimum.fill("3");
            }
            await clear.click();
        }
        await tabs.first().click();
        assert.equal(await page.evaluate(()=>scrollY),y);
        assert.ok(await clear.isVisible());
        assert.equal(await sample.innerText(),filtered);
        assert.equal(await button("金额").getAttribute("aria-pressed"),"true");
    }
    await tabs.first().click({button:"right"});
    await page.getByRole("menuitem",{name:"关闭其他标签页"}).click();
    assert.deepEqual(await tabs.allInnerTexts(),["复盘总览"]);
}

module.exports = {checkTabs,checkDashboardLinks};
