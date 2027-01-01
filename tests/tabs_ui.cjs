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
    await page.locator('#tools [data-tool="home"]').click();
    await backToNew();
    // An explicit middle click can still open a second copy.
    await page.locator('#tools [data-tool="home"]').click({button:"middle"});
    await check([home,blank,home],home);
    await close.last().click();
    await check([home,blank],blank);
    await reopen([home,blank,home],home);
    await page.keyboard.press("Control+w");
    await check([home,blank],blank);
    await reopen([home,blank,home],home);
    await close.last().click();
    await check([home,blank],blank);
    await search.fill(home);
    await search.press("Enter");
    await backToNew();
    assert.equal(await search.inputValue(),home);
    await page.locator("#show-tools").click();
    await page.locator('#tool-drawer [data-tool="home"]').click();
    await backToNew();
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

    // Closing both sides leaves the clicked tab in place. Each undo restores
    // just one tab, including its search text and position around the survivor.
    await show(tabs.nth(1));
    await check(all,blank);
    await choose(others);
    await check([home],home);
    await reopen([orders,home],orders);
    await reopen(all,blank);
    assert.equal(await search.inputValue(),home);
    await close.first().click();
    await check([home,blank],blank);
}

module.exports = {checkTabs};
