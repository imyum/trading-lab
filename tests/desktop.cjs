"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron } = require("playwright-core");
const { checkLayout } = require("./layout_ui.cjs");
const { checkLauncherDrag } = require("./launcher_drag_ui.cjs");
const { checkPreferences } = require("./appearance_ui.cjs");

const cwd = path.resolve(__dirname, "..");
const { TL_EXE, TL_SHOTS } = process.env;
const tools = {
    home:"复盘总览", market:"行情回放", calendar:"交易日历", gallery:"截图复盘", diary:"心得日记",
    training:"决策训练", portrait:"个人画像", strategies:"策略研究", risk:"回撤与成本",
    compare:"分组对照", behavior:"交易习惯", lab:"规则实验", orders:"订单管理",
    contracts:"合约管理", wallet:"钱包记录", homepage:"主页",
};
const defaults = ["home", "calendar", "risk", "orders"];
const restoredTabs = [tools.orders, tools.diary, tools.calendar];

async function session(data, restart, verifyScroll=false) {
    const app = await _electron.launch({
        cwd, executablePath: TL_EXE ? path.resolve(TL_EXE) : undefined,
        args: [...(TL_EXE ? [] : ["."]), "--data-dir", data, "--user-data-dir="+path.join(path.dirname(data),"profile")],
        env: {...process.env, TRADING_LAB_DATA_DIR:data},
    });
    const errors = [];
    let page, step = restart ? "重启" : "首次启动";
    const shot = async name => {
        if (TL_SHOTS && (process.env.TL_CAPTURE || "updates,splash-falling,failed").split(",").includes(name))
            await page.screenshot({path:path.join(TL_SHOTS, name + ".png")});
    };
    try {
        page = await app.firstWindow();
        page.setDefaultTimeout(15000);
        page.on("pageerror", e => errors.push(e.message));
        page.on("requestfailed", r => {
            if (r.method()==="POST") errors.push(r.url().split("/").pop()+" "+r.failure().errorText);
        });
        page.on("response", r => {
            if (r.status()>=400) errors.push(r.url().split("/").pop()+" HTTP "+r.status());
        });
        const el = selector => page.locator(selector);
        const active = title => el('#tabs [role=tab][aria-selected=true]').filter({hasText:title}).waitFor();
        const launchpad = el("#launchpad");
        const cards = el("#tools [data-tool]:visible");
        const toolKeys = items => items.evaluateAll(nodes => nodes.map(node => node.dataset.tool));
        const tabTitles = () => el("#tabs [role=tab]").allInnerTexts();
        const tabMenu = el("#tab-menu");
        const showTabMenu = async tab => {
            await tab.click({button:"right"});
            await tabMenu.waitFor();
        };
        const drawer = el("#tool-drawer");
        const showDrawer = async () => {
            await el("#show-tools").click();
            await drawer.waitFor();
        };
        const openTool = async id => {
            if (defaults.includes(id)) {
                await el(`#tools [data-tool="${id}"]`).click();
            } else {
                await showDrawer();
                await drawer.locator(`[data-tool="${id}"]`).click();
                await drawer.waitFor({state:"hidden"});
            }
            await active(tools[id]);
        };
        const addOrder = () => el("main header").getByRole("button", {name:"新增订单", exact:true}).click();
        const key = shortcut => page.keyboard.press(shortcut);
        const splash = el("#splash");
        await splash.waitFor();
        assert.equal(await el("html.light").count(), Number(restart), "开屏主题");
        assert.equal(await splash.locator(".candle").count(), 60);
        if (restart) {
            assert.equal(await page.evaluate(async ()=>(await window.tradingLab.updateState()).automatic), false);
            await splash.locator(".enter").click();
        } else if (TL_SHOTS || process.env.TL_LIVE) {
            await page.waitForFunction(() => document.querySelector("#splash .countdown path")?.getAnimations().length);
            if(process.env.TL_LIVE) await el('#splash [data-market="live"]').waitFor({timeout:4100});
            await page.waitForFunction(()=>document.querySelector("#splash .countdown path")?.getAnimations()[0]?.currentTime>1100);
            console.log("开屏行情",await el("#splash .market").getAttribute("data-market"));
            await shot("splash");
        }
        await splash.waitFor({state:"detached"});
        if (verifyScroll) {
            step = "恢复长页面滚动位置与同名标签";
            await launchpad.waitFor();
            await page.waitForFunction(()=>Math.abs(scrollY-170)<2);
            assert.deepEqual(await tabTitles(), [...restoredTabs,"新标签页","新标签页"]);
            assert.equal(await el("#summary [data-metric]").count(),28);
            await key("Control+Shift+Tab");
            assert.equal(await el("#tool-search").inputValue(),"日历");
            assert.deepEqual(errors,[]);
            return;
        }
        if (restart) {
            step = "重启后恢复三个标签、顺序和选中的日记";
            assert.equal(await el("html.light").count(), 1);
            await active(tools.diary);
            await key("Control+Shift+t");
            assert.deepEqual(await tabTitles(), restoredTabs);
            await el("#diary:not([inert])").waitFor();
            assert.equal(await el("#diary-title").inputValue(), "退出时保存测试");
            await shot("restored");
            await key("Control+Tab");
            await active(tools.calendar);
            await el("main header h1").filter({hasText:tools.calendar}).waitFor();
            await key("Control+Tab");
            await active(tools.orders);
            await el("main header h1").filter({hasText:tools.orders}).waitFor();
            await key("Control+Tab");
            await active(tools.diary);
            await el("#diary:not([inert])").waitFor();
            step = "恢复自定义布局和调整行宽";
            await key("Control+t");
            await launchpad.waitFor();
            await checkLayout(page, shot, true);
            await el("#tool-search").fill("日历");
            await key("Control+t");
            await el("#tabs [role=tab]").nth(4).waitFor();
            await el("#layout-settings").click();
            await el('#layout-dialog [data-option][aria-pressed=false]').evaluateAll(nodes=>nodes.forEach(n=>n.click()));
            await el("#layout-dialog .layout-save").click();
            assert.equal(await el("#summary [data-metric]").count(),28);
            await page.evaluate(()=>scrollTo(0,170));
            // Verify durable state with the process still running. This check
            // must succeed before we let the regular close handler run.
            await page.waitForFunction(async () => {
                const state = await window.tradingLab.readSession();
                return state?.active===4 && Math.abs(state.tabs[4].y-170)<2 && state.layout?.metrics.length===28;
            });
            assert.deepEqual(errors, []);
            return;
        }
        step = "新标签页默认概览和常用工具";
        await launchpad.waitFor();
        await active("新标签页");
        assert.deepEqual(await tabTitles(), ["新标签页"]);
        assert.equal(await el("#date-range,#add-order,#categories,#periods").count(), 0);
        assert.deepEqual(await el("#summary [data-metric]").evaluateAll(nodes => nodes.map(n => n.dataset.metric)),
            ["netR","drawdown","winRate","holding","wallet"]);
        assert.deepEqual(await toolKeys(cards), defaults);
        assert.ok(await cards.evaluateAll(nodes => nodes.every(n => n.offsetTop === nodes[0].offsetTop)), "四个默认入口同一行");
        await shot("dark");
        step = "新标签页拖放、分行、移出和取消";
        await checkLauncherDrag(page, shot);
        step = "新标签页设置";
        await el("#layout-settings").click();
        await el("#layout-dialog[open]").waitFor();
        await el("#layout-dialog").evaluate(d=>Promise.all(d.getAnimations().map(a=>a.finished)));
        await shot("layout-dark");
        await key("Escape");
        await el("#layout-dialog").waitFor({state:"hidden"});
        step = "抽屉分组和打开新标签";
        await showDrawer();
        assert.deepEqual((await drawer.locator("h3").allInnerTexts()).map(t=>t.trim().replace("交易管理","管理")),
            ["复盘","训练","分析","管理","工作台"]);
        assert.deepEqual(await toolKeys(drawer.locator("[data-tool]")), Object.keys(tools));
        await key("Escape");
        await drawer.waitFor({state:"hidden"});
        await showDrawer();
        await page.mouse.click(15,110);
        await drawer.waitFor({state:"hidden"});
        await showDrawer();
        await drawer.locator(".drawer-close").click();
        await drawer.waitFor({state:"hidden"});
        await showDrawer();
        await drawer.locator('[data-tool="orders"]').click({modifiers:["Control"]});
        await drawer.waitFor({state:"hidden"});
        await active(tools.orders);
        assert.deepEqual(await tabTitles(), ["新标签页", tools.orders]);
        step = "深色标签菜单和撤销关闭";
        await showTabMenu(el("#tabs [role=tab]").first());
        await active(tools.orders);
        await shot("tab-menu-dark");
        await tabMenu.locator('[data-close="right"]').click();
        await active("新标签页");
        assert.deepEqual(await tabTitles(), ["新标签页"]);
        await key("Control+Shift+t");
        await active(tools.orders);
        assert.deepEqual(await tabTitles(), ["新标签页", tools.orders]);
        await addOrder();
        await el("#panel .dialog-actions").waitFor();
        await el("#panel .dialog-body").evaluate(body => body.scrollTop = body.scrollHeight);
        assert.ok(await el("#panel .dialog-actions").evaluate(a => a.getBoundingClientRect().bottom <= innerHeight));
        await el("#panel .dialog-close").click();
        await el("#panel").waitFor({state:"hidden"});
        await key("Control+w");
        await active("新标签页");
        step = "搜索未固定的工具";
        await el("#tool-search").fill("钱包");
        await el('#tools [data-tool="wallet"]').waitFor();
        assert.equal(await cards.count(), 1);
        assert.equal(await cards.first().getAttribute("data-tool"), "wallet");

        step = "左上角打开本机主页，复用标签并保留原搜索";
        const brand = el("#brand-home"), homepage = el("#page trading-home");
        const localURL = page.url(), localOrigin = new URL(localURL).origin;
        const extraRequests = [];
        const trackFeed = request => {
            const {origin,pathname,protocol} = new URL(request.url());
            if (/^https?:$/.test(protocol) && (origin!==localOrigin || /\/splash-(market|cache)$/.test(pathname)))
                extraRequests.push(pathname.split("/").pop());
        };
        page.on("request", trackFeed);
        const enterLab = async name => {
            const field = homepage.locator('canvas#field[data-bars="60"]');
            await field.waitFor();
            const skip = homepage.locator("#skip");
            if (await skip.isVisible()) await skip.click();
            await homepage.locator('#field:not([data-market="transition"])').waitFor();
            assert.match(await field.getAttribute("data-market"), /^(sample|cache|live)$/);
            assert.match(await homepage.locator("#feed-label").textContent(), /1H\s*×\s*60.*EMA20/s);
            await homepage.locator("#app").evaluate(app=>Promise.allSettled(app.getAnimations({subtree:true})
                .filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
            await shot(name);
            await homepage.locator("#enter").click();
            await launchpad.waitFor();
            await homepage.waitFor({state:"detached"});
            assert.equal(page.url(), localURL);
        };
        assert.equal(await brand.getAttribute("title"), "Trading Lab 主页");
        assert.equal(await brand.getAttribute("aria-label"), "Trading Lab 主页");
        await brand.click();
        await active(tools.homepage);
        await homepage.locator("canvas#field").waitFor();
        assert.equal(await homepage.locator(".letter").count(), 10);
        assert.deepEqual(await tabTitles(), ["新标签页",tools.homepage]);
        assert.equal(await el("#tabs [role=tab][aria-selected=true] :is(i,img,svg)").count(), 0);
        assert.ok(await el('#tabs [aria-label="关闭主页"]').isVisible());
        const motion = homepage.locator("#motion");
        if (await motion.getAttribute("aria-pressed")==="false") await motion.click();
        await homepage.locator("#replay").click();
        assert.ok(await homepage.locator("#enter").isDisabled());
        await enterLab("homepage-dark");
        assert.equal(await el("#tool-search").inputValue(), "钱包");
        await brand.click();
        await active(tools.homepage);
        assert.deepEqual(await tabTitles(), ["新标签页",tools.homepage]);
        await homepage.locator("#motion").click();
        const letter = homepage.locator(".letter").nth(1);
        await homepage.locator("#app.ready").waitFor();
        await letter.click();
        await brand.hover();
        assert.equal(await homepage.locator("#meaning").textContent(),"RECORD");
        await key("Escape");
        assert.equal(await homepage.locator("#meaning").textContent(),"PRICE / STUDY");
        await key("Control+w");
        await launchpad.waitFor();
        page.off("request", trackFeed);
        assert.deepEqual(extraRequests, [], "本机主页应共用开屏行情，不重复请求或访问外站");
        await el("#tool-search").fill("主页");
        assert.deepEqual(await toolKeys(cards), ["homepage"]);
        await el("#tool-search").clear();
        await el('#tools [data-tool="home"]').waitFor();
        assert.deepEqual(await toolKeys(cards), defaults);

        step = "偏好、配色、行情平滑过渡";
        await checkPreferences(page, shot);
        step = "切换主题与偏好设置";
        await el("#more-menu").click();
        const saved = page.waitForResponse(r => r.url().endsWith("/preferences"));
        await el("#theme-toggle").click();
        assert.equal((await saved).status(), 200);
        await el("html.light").waitFor();
        if (!await el("#preferences").isVisible()) await el("#more-menu").click();
        await el("#preferences").click();
        await el("#panel h2").filter({hasText:"偏好设置"}).waitFor();
        await el("#panel").evaluate(panel=>Promise.all(panel.getAnimations().map(a=>a.finished)));
        await el("#toast").waitFor({state:"hidden"});
        await shot("settings");
        await key("Escape");
        await el("#panel").waitFor({state:"hidden"});
        await shot("light");
        await showDrawer();
        await drawer.evaluate(d => Promise.allSettled(d.getAnimations({subtree:true}).map(a=>a.finished)));
        await shot("drawer");
        await key("Escape");
        await drawer.waitFor({state:"hidden"});

        for (const [id,title] of Object.entries(tools)) {
            step = title;
            console.log("打开", title);
            if (id === "home") await el("#new-tab").click();
            else await key("Control+t");
            await el("#tabs [role=tab]").nth(1).waitFor();
            await openTool(id);
            await launchpad.waitFor({state:"hidden"});
            assert.equal(await el("aside,#rail-toggle,#copy-label").count(), 0);
            if (id === "homepage") await homepage.locator("canvas#field").waitFor();
            else await el("main header h1").filter({hasText:title}).waitFor();
            if (id === "diary") await el("#diary:not([inert])").waitFor();
            await el("#page").filter({hasNotText:"正在整理本地记录"}).waitFor();
            assert.doesNotMatch(await el("#page").innerText(), /无法打开研究档案|本地读取失败/);
            assert.ok(await el("body > main").evaluate(main => main.scrollWidth <= main.clientWidth+1), title+" 内容不应横向溢出");
            if (id === "market") {
                const tab = el(".desk-tab[data-selected=true]");
                const size = await tab.boundingBox();
                for (const x of [2, size.width/2, size.width-2]) {
                    await tab.hover({position:{x,y:15}});
                    const colors = await tab.evaluate(async t => {
                        await Promise.allSettled(t.getAnimations({subtree:true}).map(a=>a.finished));
                        const role = t.querySelector("[role=tab]");
                        return [getComputedStyle(t).backgroundColor, getComputedStyle(role).backgroundColor,
                            t.clientWidth === role.clientWidth && t.clientHeight === role.clientHeight];
                    });
                    assert.deepEqual(colors, ["rgb(222, 222, 224)", "rgba(0, 0, 0, 0)", true]);
                }
                await shot("market");
            }
            if (id === "home") {
                await shot("overview");
                await key("Control+Tab");
                await active("新标签页");
                await launchpad.waitFor();
                await key("Control+Tab");
                await active(title);
            }
            await key("Control+w");
            await active("新标签页");
            await launchpad.waitFor();
            assert.equal(await el("#tabs [role=tab]").count(), 1);
        }

        step = "窄窗口";
        await app.evaluate(({BrowserWindow}) => {
            const win = BrowserWindow.getAllWindows()[0];
            if (win.isMaximized()) win.unmaximize();
            win.setSize(980, 700);
        });
        await page.waitForFunction(() => innerWidth <= 1020);
        assert.deepEqual(await toolKeys(cards), defaults);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await shot("narrow");
        step = "窄窗从抽屉进入主页，再在当前标签打开工作台";
        await openTool("homepage");
        assert.deepEqual(await tabTitles(), [tools.homepage]);
        await enterLab("homepage-narrow");
        assert.deepEqual(await tabTitles(), ["新标签页"]);
        step = "窄窗编辑概览与菜单";
        await checkLayout(page, shot, false);
        step = "窄窗订单弹窗";
        await openTool("orders");
        await addOrder();
        await el("#panel .dialog-body").evaluate(b => {b.scrollTop = b.scrollHeight;});
        assert.ok(await el("#panel").evaluate(d => {
            const body = d.querySelector(".dialog-body");
            const head = d.querySelector(".dialog-head").getBoundingClientRect();
            const actions = d.querySelector(".dialog-actions").getBoundingClientRect();
            return head.top>=40 && actions.bottom<=innerHeight && body.scrollTop>0 &&
                body.scrollWidth<=body.clientWidth && head.bottom<actions.top;
        }), "窄窗口表单可滚动，标题和操作保持可见");
        await el("#panel").evaluate(panel=>Promise.all(panel.getAnimations().map(a=>a.finished)));
        await shot("order");
        await key("Escape");
        await el("#panel").waitFor({state:"hidden"});
        step = "窄窗复用订单标签，并拖到标签栏最右侧";
        const strip = el("#tabs"), tabs = strip.locator("[role=tab]");
        for (let i=0; i<9; i++) await key("Control+t");
        await tabs.nth(9).waitFor();
        assert.ok(await strip.evaluate(n=>n.scrollLeft>0));
        await openTool("orders");
        assert.deepEqual(await tabTitles(), [tools.orders,...Array(9).fill("新标签页")]);
        await tabs.first().hover();
        const bar = await strip.boundingBox();
        await page.mouse.down();
        await page.mouse.move(bar.x+bar.width-5,bar.y+bar.height/2,{steps:8});
        await page.waitForFunction(()=>{
            const n = document.querySelector("#tabs");
            return n.scrollLeft>0 && n.scrollLeft+n.clientWidth>=n.scrollWidth-1;
        });
        await page.mouse.up();
        assert.deepEqual(await tabTitles(), [...Array(9).fill("新标签页"),tools.orders]);
        await showTabMenu(tabs.last());
        assert.ok(await tabMenu.evaluate(menu=>{
            const box=menu.getBoundingClientRect();
            return box.left>=0 && box.right<=innerWidth && box.top>=40;
        }));
        assert.ok(await tabMenu.locator('[data-close="right"]').isDisabled());
        await shot("tab-menu-light");
        await key("Escape");
        await tabMenu.waitFor({state:"hidden"});
        await key("Control+Tab");
        for (let i=0; i<9; i++) await key("Control+w");
        await active(tools.orders);
        assert.deepEqual(await tabTitles(), [tools.orders]);

        step = "批量关闭先保存日记，重新打开时恢复标签顺序";
        await key("Control+t");
        await openTool("calendar");
        await key("Control+t");
        await openTool("diary");
        await el("#diary:not([inert])").waitFor();
        await el("#diary-title").fill("右键关闭时保存测试");
        await showTabMenu(tabs.first());
        await tabMenu.locator('[data-close="others"]').click();
        await active(tools.orders);
        assert.deepEqual(await tabTitles(), [tools.orders]);
        await key("Control+Shift+t");
        await active(tools.calendar);
        await key("Control+Shift+t");
        await el("#diary:not([inert])").waitFor();
        assert.deepEqual(await tabTitles(), [tools.orders,tools.calendar,tools.diary]);
        assert.equal(await el("#diary-title").inputValue(),"右键关闭时保存测试");
        step = "拖动日记标签后保存顺序、当前页和未写完的日记";
        await el("#diary-title").fill("退出时保存测试");
        await tabs.last().hover();
        const middle = await tabs.nth(1).boundingBox();
        await page.mouse.down();
        await page.mouse.move(middle.x+middle.width/2,middle.y+middle.height/2,{steps:8});
        await strip.evaluate(n=>Promise.allSettled(n.getAnimations({subtree:true}).map(a=>a.finished)));
        await shot("tab-drag");
        await page.mouse.up();
        await active(tools.diary);
        assert.deepEqual(await tabTitles(), restoredTabs);
        assert.equal(await el("#diary-title").inputValue(),"退出时保存测试");
        await page.waitForFunction(async () => {
            const state = await window.tradingLab.readSession();
            return state?.active===1 && state.tabs.map(t=>t.key).join()==="orders,diary,calendar";
        });
        assert.deepEqual(errors, []);
    } catch (error) {
        console.error("冒烟测试失败", step, ...errors);
        if (page && !page.isClosed()) await shot("failed").catch(() => {});
        throw error;
    } finally {
        await app.close();
    }
}

async function main() {
    if (TL_SHOTS) fs.mkdirSync(TL_SHOTS, {recursive:true});
    // The market cache lives beside the journal, so isolate their common parent.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "trading-lab-smoke-"));
    const data = path.join(root, "data");
    try {
        await session(data, false);
        const diary = path.join(data,"diary");
        const note = fs.readdirSync(diary).find(n=>n.endsWith(".json"));
        assert.ok(note, "关闭时应先保存日记");
        assert.equal(JSON.parse(fs.readFileSync(path.join(diary,note),"utf8")).title,"退出时保存测试");
        await session(data, true);
        await session(data, true, true);
        console.log("Electron 冒烟测试通过，已验证开屏、主题、28 张概览、16 个入口、本机主页、标签复用、窄窗拖动排序、运行中保存、退出保存与两次重启恢复。");
    } finally {
        fs.rmSync(root, {recursive:true, force:true, maxRetries:3});
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
