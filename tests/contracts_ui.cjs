const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const {enterWorkbench,reloadWorkbench,openTool}=require("./workbench.cjs");
(async()=>{
    const browser=await chromium.launch({channel:"msedge"});
    try{
        const p=await browser.newPage({viewport:{width:1520,height:960}});
        p.setDefaultTimeout(5000);
        const errors=[];
        p.on("pageerror",e=>errors.push(e.message));
        const el=s=>p.locator(s),nav=name=>openTool(p,name);
        const click=name=>p.getByRole("button",{name,exact:true}).click();
        async function choose(id,name){
            await el("#"+id+" .tl-select").click();
            await el("#"+id+" [role=option]").getByText(name,{exact:true}).click();
        }
        async function shot(name){
            if(process.argv[3])await p.screenshot({path:process.argv[3]+"/"+name+".png",fullPage:true});
        }
        await p.goto(process.argv[2]);
        await enterWorkbench(p);
        await nav("合约管理");
        assert.equal(await el("#page tbody tr").count(),10);
        await shot("contracts");
        await click("大宗");
        assert.equal(await el("#page tbody tr").count(),2);
        await click("添加合约");
        await el("#contractCode").fill("DOGE");
        await click("保存合约");
        await el("#page tr").filter({hasText:"DOGEUSDT.P"}).waitFor();
        await reloadWorkbench(p);
        await nav("合约管理");
        assert.equal(await el("#page tbody tr").count(),11);
        await click("设置链接");
        assert.equal(await el("#watchlistUrl").inputValue(),"");
        await el("#watchlistUrl").fill("https://www.tradingview.com/watchlists/12345/");
        await click("校验并同步");
        await el("#watchlistStatus").filter({hasText:"同步完成"}).waitFor();
        assert.match(await el("#watchlistStatus").innerText(),/新增 1/);
        assert.deepEqual(await el("#page tbody tr td:first-child").allTextContents(),
            ["SOLUSDT.P","TSLAUSDT.P","XAUUSDT.P","BTCUSDT.P","ETHUSDT.P","DOGEUSDT.P"]);
        await shot("watchlist-sync");
        await click("同步 TradingView 自选表");
        await el("#watchlistStatus").filter({hasText:"新增 0"}).waitFor();
        await reloadWorkbench(p);
        await nav("合约管理");
        assert.equal(await el("#page tbody tr").count(),6);
        await click("设置链接");
        await el("#watchlistUrl").fill("https://cn.tradingview.com/chart/98765/");
        await click("校验并同步");
        await el("#watchlistError").filter({hasText:"自选表分享链接"}).waitFor();
        await el("#watchlistUrl").fill("https://www.tradingview.com/watchlists/98765/");
        await click("校验并同步");
        await click("短线 & 趋势");
        assert.equal(await el("#page tbody tr").count(),1);
        await reloadWorkbench(p);
        await nav("合约管理");
        await el('header a[href$="/98765/"]').waitFor();
        await click("短线 & 趋势");
        await nav("行情回放");
        await click("同步 OKX 行情");
        await el("#syncStatus").filter({hasText:"4,320"}).waitFor();
        for(const [symbol,price] of [["BTCUSDT.P",100],["ETHUSDT.P",200]]){
            await el("#page tbody tr").filter({hasText:symbol}).first().click();
            assert.match(await el("#candles [data-bar]").first().getAttribute("data-bar"),new RegExp("开 "+price));
            await p.keyboard.press("Escape");
        }
        await click("新增订单");
        assert.equal(await el("#symbol").evaluate(e=>e.value),"ETHUSDT.P");
        await p.keyboard.press("Escape");
        await el("#more-menu").click();
        await el("#preferences").click();
        await el("#panel").getByText("交易与回放",{exact:true}).first().click();
        assert.equal(await el("#chartPalette").count(),0);
        assert.equal(JSON.parse(await el("#default_symbol").getAttribute("data-items")).length,6);
        await choose("default_symbol","SOLUSDT.P");
        await click("保存设置");
        await el("#panel").waitFor({state:"hidden"});
        await reloadWorkbench(p);
        await nav("订单管理");
        await click("新增订单");
        assert.equal(await el("#symbol").evaluate(e=>e.value),"SOLUSDT.P");
        await p.keyboard.press("Escape");
        await nav("钱包记录");
        await click("出金记录");
        assert.match(await el("#page tbody").innerText(),/2026-01-31 10:00 平仓后/);
        await nav("交易日历");
        assert.equal(await el(".chosen .deposit text").textContent(),"50");
        assert.equal(await el("#page tbody tr").count(),2);
        await choose("month","2026-01");
        const check=async(red,n)=>{
            assert.deepEqual(await el(".chosen .seal text").allTextContents(),["300",red]);
            assert.equal(await el(".chosen .period-win").innerText(),n===6?"66.7%":"50%");
            assert.equal(await el("#page tbody tr").count(),n);
            assert.match(await el("#page table").innerText(),/出金/);
        };
        await check("200",4);
        assert.deepEqual(await el("#page tbody td:nth-child(2)").allTextContents(),["平仓","↙ 充值","↗ 出金","平仓"]);
        await shot("day");
        for(const [period,red,n] of [["周","250",6],["月","200",4]]){
            await choose("calendarPeriod",period);
            if(period==="月"){
                assert.equal(await el(".chosen").getAttribute("data-date"),"2026-02-01");
                await el('.by-month [data-date="2026-01-01"]').click();
            }
            await check(red,n);
            await shot(period==="周"?"week":"month");
        }
        await choose("calendarPeriod","日");
        await choose("month","总览");
        for(const width of [940,1120,1280,1520]){
            await p.setViewportSize({width,height:720});
            await shot("overview-"+width);
        }
        await el(".overview .period.has-cash").last().click();
        await el("#period-detail tbody tr").first().waitFor();
        assert.equal(await el("#panel[open]").count(),0);
        assert.equal(await el("#period-detail tbody tr").count(),2);
        await p.emulateMedia({reducedMotion:"reduce"});
        await click("返回所选周期");
        await p.evaluate(()=>window.scrollTo(0,0));
        for(const period of ["周","月"]){
            await choose("calendarPeriod",period);
            for(const width of [940,1100,1430]){
                await p.setViewportSize({width,height:760});
                assert.ok(await el("body").evaluate(e=>e.scrollWidth<=e.clientWidth));
                assert.ok(await el(".period-stats").evaluate(e=>e.scrollWidth<=e.clientWidth));
            }
            await el(".overview .period.has-cash").first().click();
            await check(period==="周"?"250":"200",period==="周"?6:4);
            assert.equal(await el("#panel[open]").count(),0);
            await click("返回所选周期");
            await p.evaluate(()=>window.scrollTo(0,0));
        }
        assert.deepEqual(errors,[]);
        console.log("Mixed contracts and cash calendar passed");
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
