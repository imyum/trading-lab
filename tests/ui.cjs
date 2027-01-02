const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const {enterWorkbench,reloadWorkbench,openTool,toggleTheme}=require("./workbench.cjs");
const {checkTabs,checkDashboardLinks}=require("./tabs_ui.cjs");
(async()=>{
    const browser=await chromium.launch({channel:"msedge"});
    try{
        const p=await browser.newPage({viewport:{width:1280,height:880}});
        p.setDefaultTimeout(3500);
        const errors=[];
        p.on("pageerror",err=>{console.error(err);errors.push(err.message);});
        const el=s=>p.locator(s);
        const click=name=>p.getByRole("button",{name,exact:true}).click();
        const nav=name=>openTool(p,name);
        async function choose(id,text){
            await el("#"+id+" .tl-select").click();
            await el("#"+id+" [role=option]").getByText(text,{exact:true}).click();
        }
        const splash=el("#splash"),now=()=>p.evaluate(()=>performance.now());
        const up="rgb(0, 188, 212)",down="rgb(242, 54, 69)";
        const style=(selector,prop)=>el(selector).first().evaluate((node,key)=>getComputedStyle(node)[key],prop);
        async function checkMarketPalette(){
            assert.equal(await style("#splash .average","stroke"),"rgb(242, 165, 40)");
            assert.equal(await style("#splash .average","vectorEffect"),"non-scaling-stroke");
            assert.equal(await style("#splash .average","strokeWidth"),"1.65px");
            assert.equal(await style("#splash .average","clipPath"),"none");
            assert.ok(await el("#splash .average").evaluate(path=>{
                const bars=document.querySelectorAll("#splash .candle");
                const aligned=(distance,bar)=>Math.abs(path.getPointAtLength(distance).x
                    -bar.transform.baseVal.getItem(0).matrix.e)<.01;
                return aligned(0,bars[0])&&aligned(path.getTotalLength(),bars[bars.length-1]);
            }));
            for(const [direction,ink] of [["rise",up],["fall",down]]){
                const candle="#splash .candle."+direction;
                assert.equal(await style(candle+" rect","fill"),ink);
                assert.equal(await style(candle+" path","stroke"),ink);
            }
        }
        async function checkDashboardPalette(){
            // Inspect resolved theme colours once transient hover / theme transitions settle.
            await p.evaluate(()=>Promise.allSettled(document.getAnimations()
                .filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
            for(const [cls,ink] of [["pos",up],["neg",down]]){
                assert.equal(await style(".home-panels .bar i."+cls,"backgroundColor"),ink);
                assert.equal(await style(".home-panels strong."+cls,"color"),ink);
            }
            assert.equal(await style(".range-value .neg","color"),down);
            assert.equal(await style(".chart .drawdown polyline","stroke"),down);
            const nonGray=await el("main,main header *,main button,main .card,main .kpi,main .segments").evaluateAll(nodes=>
                nodes.flatMap(n=>{
                    const s=getComputedStyle(n);
                    return [s.backgroundColor,s.borderTopColor,s.color].filter(c=>{
                        const [r,g,b]=c.match(/[\d.]+/g).map(Number);
                        return r!==g||g!==b;
                    });
                }));
            assert.deepEqual(nonGray,[]);
        }
        const waitUntil=(start,ms)=>p.waitForFunction(([t,delay])=>performance.now()-t>=delay,
            [start,ms],{timeout:ms+2000});
        const countingDown=()=>el("#splash .enter .countdown path").evaluateAll(paths=>
            paths.some(path=>path.getAnimations().some(a=>{
                const {duration,easing}=a.effect.getTiming();
                return a.playState==="running"&&duration===4000&&easing==="linear"
                    &&a.effect.getKeyframes().some(frame=>"strokeDashoffset" in frame);
            })));
        async function checkAutoEntry(start,min,max){
            await splash.waitFor({state:"detached",timeout:max});
            const elapsed=await now()-start;
            assert.ok(elapsed>=min&&elapsed<=max,"automatic entry after "+elapsed+" ms");
        }
        async function checkSplash(){
            await splash.waitFor();
            await el("#splash svg path.average").waitFor({state:"attached"});
            assert.equal(await el("#splash g.candle").count(),60);
            assert.equal((await el("#splash text").allTextContents()).join("").replace(/\s/g,""),"TradingLab");
            const start=await splash.evaluate(s=>Math.min(performance.now(),...s.getAnimations({subtree:true})
                .map(a=>a.startTime).filter(Number.isFinite)));
            const button=splash.getByRole("button",{name:"点击进入",exact:true});
            await button.waitFor({timeout:7000});
            const elapsed=await now()-start;
            assert.ok(elapsed>=1400&&elapsed<=3500,"entry button appeared after "+elapsed+" ms");
            assert.ok(await button.evaluate(b=>{
                const box=b.getBoundingClientRect();
                return box.top>=0&&box.bottom<innerHeight/3&&box.left>innerWidth/2&&box.right<=innerWidth;
            }));
            assert.ok(await splash.evaluate(s=>{
                const quote=s.querySelector("blockquote"),caption=s.querySelector("figcaption");
                return getComputedStyle(s).userSelect==="none"&&/^"?Arial"?(?:,|$)/i.test(getComputedStyle(quote).fontFamily)
                    &&tradingQuotes.some(q=>q.text===quote.textContent&&"—— "+q.author===caption.textContent
                    &&quote.parentElement.title.includes(q.source)&&new URL(q.url).href===quote.cite);
            }));
            return start;
        }
        async function holdEmptySnapshot(){
            let resume;
            const pending=new Promise(resolve=>resume=resolve);
            await p.route("**/snapshot",async route=>{
                const data=await (await route.fetch()).json();
                await pending;
                await route.fulfill({json:{...data,orders:[],days:[]}});
            },{times:1});
            return resume;
        }
        // Manual entry is possible even while the first snapshot is in flight.
        await p.route("**/splash-market",route=>route.fulfill({json:{bars:[]}}));
        const resume=await holdEmptySnapshot();
        const reading=p.waitForRequest("**/snapshot");
        await p.goto(process.argv[2]);
        await reading;
        await checkSplash();
        await p.evaluate(()=>{
            if(tradingQuotes.length<200||new Set(tradingQuotes.map(q=>q.text)).size!==tradingQuotes.length)
                throw new Error("Missing or duplicated quotes");
            for(const {text,author,source,url} of tradingQuotes){
                if(!author||!source||!text||text.length>34||new URL(url).protocol!=="https:")
                    throw new Error("Invalid trading quote "+text);
            }
        });
        await enterWorkbench(p);
        const firstSnapshot=p.waitForResponse("**/snapshot",{timeout:12000});
        resume();
        assert.ok((await firstSnapshot).ok());
        await el('#summary [data-metric="winRate"]').filter({hasText:"暂无平仓记录"}).waitFor();
        await nav("复盘总览");
        await el("#page").filter({hasText:"暂无有效交易"}).waitFor();
        assert.equal(await el("#splash").count(),0);

        // A late snapshot starts its own four-second wait, even with an empty journal.
        const finishRead=await holdEmptySnapshot();
        await p.reload();
        const slowStart=await checkSplash();
        await waitUntil(slowStart,6600);
        assert.ok(await el("#splash .enter").isVisible());
        assert.equal(await countingDown(),false);
        const ready=await now();
        finishRead();
        await waitUntil(ready,1500);
        assert.equal(await countingDown(),true);
        await checkAutoEntry(ready,3850,6000);
        await nav("复盘总览");
        await el("#page").filter({hasText:"暂无有效交易"}).waitFor();

        const startup=p.waitForResponse(r=>r.url().endsWith("/sync"),{timeout:7000});
        await p.reload();
        const start=await checkSplash();
        assert.deepEqual((await startup).request().postDataJSON().days,[["BTC-USDT-SWAP",Date.parse("2024-01-01T00:00:00+08:00")]]);
        await waitUntil(start,2900);
        assert.ok(await el("#splash .enter").isVisible());
        assert.equal(await countingDown(),true);
        assert.equal(await el("#splash .lab").evaluate(e=>getComputedStyle(e).opacity),"1");
        await checkMarketPalette();
        assert.equal(await el("#splash .market").getAttribute("data-market"),"sample");
        for(const control of ["#splash .enter","#splash .theme"]){
            assert.equal(await style(control,"backdropFilter"),"none");
            assert.equal(await style(control,"boxShadow"),"none");
            assert.equal(await style(control,"backgroundColor"),"rgba(0, 0, 0, 0)");
        }
        for(const [width,height] of [[940,601],[1504,921],[1280,880]]){
            await p.setViewportSize({width,height});
            assert.ok(await el("#splash").evaluate(s=>{
                const box=sel=>s.querySelector(sel).getBoundingClientRect();
                const market=box(".market"),brand=box(".wordmark"),quote=box("figure");
                const enter=box(".enter"),theme=box(".theme");
                return theme.right<enter.left&&Math.abs(theme.top+theme.height/2-enter.top-enter.height/2)<2
                    &&market.x>0&&market.y>0&&market.x+market.width/2<innerWidth*.43
                    &&market.y+market.height/2<innerHeight*.43&&brand.left>innerWidth/2
                    &&Math.abs(innerWidth*.86-100-brand.right)<1
                    &&brand.top>innerHeight/2&&brand.bottom<quote.top&&quote.right>innerWidth*.94
                    &&quote.bottom>innerHeight*.92&&Math.abs(quote.right-enter.right)<1;
            }),"splash layout at "+width);
        }
        // A theme change must cancel the first deadline and replay before starting a new wait.
        const switched=await now();
        await splash.getByRole("button",{name:"切换到浅色主题",exact:true}).click();
        await el("html.light").waitFor();
        await p.waitForFunction(t=>document.querySelector("#splash .market")?.getAnimations({subtree:true})
            .some(a=>a.startTime>t),switched);
        assert.equal(await countingDown(),false);
        await splash.getByRole("button",{name:"切换到深色主题",exact:true}).waitFor({timeout:5000});
        await waitUntil(switched,4400);
        assert.equal(await countingDown(),true);
        await checkMarketPalette();
        await el("#splash figcaption").hover();
        await checkAutoEntry(switched,6100,8500);
        await el("html.light").waitFor();
        await el("#launchpad").waitFor();
        assert.deepEqual(await el("#tools [data-tool]:visible").evaluateAll(items=>items.map(x=>x.dataset.tool)),
            ["home","calendar","risk","orders"]);
        assert.equal(await el("#brand-home img").evaluate(img=>img.naturalWidth>0),true);
        assert.equal(await el("aside,#rail-toggle").count(),0);
        await nav("复盘总览");
        await checkDashboardPalette();
        for(const [width,height] of [[1504,921],[1366,730],[1280,800],[940,601],[1280,880]]){
            await p.setViewportSize({width,height});
            assert.equal(await el("aside,#rail-toggle").count(),0);
            assert.ok(await el("main").evaluate(e=>{
                const box=e.getBoundingClientRect();
                return box.left===0&&box.right===document.documentElement.clientWidth;
            }),"full-width workspace at "+width);
            for(const target of ["#titlebar","main","body"])
                assert.ok(await el(target).evaluate(e=>e.scrollWidth<=e.clientWidth),target+" at "+width);
        }
        // The hover fill belongs to the whole tab, including the space around its title.
        await el("#new-tab").click();
        await el("#launchpad").waitFor();
        const firstTab=el("#tabs .desk-tab").first();
        const tabFill=()=>firstTab.evaluate(async tab=>{
            await Promise.allSettled(tab.getAnimations({subtree:true})
                .filter(a=>a instanceof CSSTransition).map(a=>a.finished));
            return getComputedStyle(tab).backgroundColor;
        });
        const edge={position:{x:2,y:16}};
        const checkTabHover=async()=>{
            await firstTab.locator("[role=tab]").hover();
            const hover=await tabFill();
            assert.equal(await style("#tabs [role=tab]","backgroundColor"),"rgba(0, 0, 0, 0)");
            await firstTab.hover(edge);
            assert.equal(await tabFill(),hover);
            return hover;
        };
        const idle=await tabFill();
        assert.notEqual(await checkTabHover(),idle);
        await firstTab.click(edge);
        await el("main header h1").filter({hasText:"复盘总览"}).waitFor();
        await checkTabHover();
        await firstTab.locator("[role=tab]").press("ArrowRight");
        await el("#launchpad").waitFor();
        await checkTabs(p);
        await el("#tabs .close-tab").last().click();
        await el(".home-summary").waitFor();
        assert.equal(await el("#tabs [role=tab]").count(),1);
        await reloadWorkbench(p);
        await el("html.light").waitFor();
        await nav("复盘总览");
        await toggleTheme(p);
        await el("html:not(.light)").waitFor();
        await checkDashboardPalette();
        const axes=await el(".home-panels .chart polyline").evaluateAll(lines=>lines.map(line=>Array.from(line.points,p=>p.x)));
        assert.equal(axes.length,2);
        assert.deepEqual(axes[0],axes[1]);
        assert.equal(axes[0].length,5);
        const hit=el(".home-panels .chart [data-point]").last();
        await hit.hover();
        assert.match(await el("#tip").innerText(),/回撤 .* R/);
        await hit.click();
        await el("#panel[open]").waitFor();
        await p.keyboard.press("Escape");
        const costText=()=>el(".cost-total b").innerText();
        const initialCost=await costText();
        const preview=async name=>{
            if(process.env.TRADINGLAB_PREVIEW)await p.screenshot({path:process.env.TRADINGLAB_PREVIEW+"/"+name+".png",fullPage:true});
        };
        await preview("home");
        const checkRanges=async (selector,count)=>{
            const cards=el(selector+" .kpi:has(.balances)");
            assert.equal(await cards.count(),count);
            for(const card of await cards.all()){
                assert.doesNotMatch(await card.innerText(),/全账户余额|净盈亏|峰值至|\d{4}-\d\d-/);
                assert.match(await card.locator(".range-value").innerText(),/(R|笔)\s*[+-][\d,.]+ U$/);
                assert.match(await card.locator(".balances").innerText(),/ U\s*→\s*.* U/);
                assert.ok(await card.evaluate(c=>[".range-value",".balances"].every(s=>{
                    const row=c.querySelector(s);
                    return row.scrollWidth<=row.clientWidth&&row.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(row).lineHeight));
                })));
            }
            await cards.first().click();
            assert.match(await el("#panel").innerText(),/区间净盈亏.*全账户余额/);
            await p.keyboard.press("Escape");
        };
        await checkRanges(".home-summary",1);
        assert.match(await el(".home-summary .balances").innerText(),/2 笔$/);
        assert.match(initialCost,/ USDT$/);
        await click("金额");
        const orders=(await (await p.request.get(process.argv[2]+"snapshot")).json()).orders;
        const cost=rows=>rows.reduce((sum,x)=>sum+x.calc.fees+x.calc.slippage,0).toFixed(2)+" USDT";
        assert.equal(await costText(),cost(orders));
        await click("筛选");
        await choose("direction","做空");
        await click("应用筛选");
        await checkDashboardLinks(p);
        assert.equal(await costText(),cost(orders.filter(x=>x.inputs.direction==="做空")));
        await click("清除筛选");
        await click("净 R");
        assert.equal(await costText(),initialCost);
        await click("逐笔");
        assert.deepEqual(await el(".home-panels .chart rect:not([data-point])").evaluateAll(
            bars=>bars.map(bar=>getComputedStyle(bar).fill)),[up,up,down,down]);
        await click("滚动 20 笔");
        assert.match(await el(".home-panels .empty").innerText(),/至少需要 20 笔/);
        await click("累计收益");
        await nav("行情回放");
        assert.equal(await el("#splash").count(),0);
        const request=p.waitForResponse(r=>r.url().endsWith("/sync"));
        await click("同步 OKX 行情");
        const response=await request;
        assert.equal(response.request().method(),"POST");
        assert.equal(response.status(),200);
        await el("#syncStatus").filter({hasText:"1,440"}).waitFor();
        const threshold=el("tr").filter({hasText:"≥ 2R"});
        const count=await threshold.locator("td").nth(2).innerText();
        assert.equal(count,"2");
        await threshold.click();
        assert.equal(await el("#panel tbody tr").count(),4);
        await choose("hitResult","未盈利");
        assert.equal(await el("#panel tbody tr").count(),+count);
        await choose("hitDirection","做空");
        assert.equal(await el("#panel tbody tr").count(),1);
        await choose("hitResult","盈利");
        assert.equal(await el("#panel tbody tr").count(),0);
        await choose("hitDirection","全部方向");
        assert.equal(await el("#panel tbody tr").count(),2);
        await p.keyboard.press("Escape");
        await el("tbody tr").first().click();
        assert.equal(await el("#candles svg").count(),1);
        assert.equal(await style("#candles g[shape-rendering] path","stroke"),up);
        assert.equal(await style("#candles g[shape-rendering] rect","fill"),up);
        assert.equal(await style("#candles .lc-price:text('损 ')","fill"),down);
        assert.equal(await style("#candles .lc-price:text('盈 ')","fill"),up);
        assert.equal(await el("#candles .lc-pane").getAttribute("data-period"),"5");
        await click("四图");
        assert.equal(await el("#candles svg").count(),4);
        assert.equal(await el("#candles circle[r='4.5']").count(),8);
        await click("1m");
        await click("挂单");
        assert.equal(await el("#candles svg").count(),1);
        assert.match(await el("#cursor").innerText(),/08:00/);
        await click("+1m");
        assert.match(await el("#cursor").innerText(),/08:01/);
        await click("播放");
        await choose("speed","8×");
        await el("#cursor").filter({hasText:"08:05"}).waitFor({timeout:2000});
        assert.equal(await el("#play").innerText(),"播放");
        await click("+30m");
        assert.match(await el("#cursor").innerText(),/08:35/);
        await p.keyboard.press("Escape");
        await nav("分组对照");
        await choose("first","标签");
        assert.match(await el("#page tbody tr td").first().innerText(),/甲/);
        await choose("second","不拆分");
        assert.equal(await el("#page tbody tr").count(),2);
        await el("#min").fill("2");
        assert.equal(await el("#page tbody tr").count(),1);
        assert.equal(await el("#pickB").count(),0);
        await el("#min").fill("20");
        assert.match(await el("#comparison").innerText(),/没有达到/);
        await el("#min").fill("1");
        await choose("rank","笔数");
        assert.equal(await el("#pickA .tl-select").innerText(),"甲");
        await choose("pickA","乙");
        assert.equal(await el("#pickB .tl-select").innerText(),"甲");
        await click("1 笔明细");
        assert.equal(await el("#panel tbody tr").count(),1);
        await p.keyboard.press("Escape");
        await click("交换 A / B");
        assert.equal(await el("#pickA .tl-select").innerText(),"甲");
        await click("重置条件");
        assert.equal(await el("#page tbody tr").count(),3);
        await choose("rank","平均成本 R");
        const middle=(await el("#page tbody tr:nth-child(2) td").first().innerText()).replace(" ◇","");
        await choose("pickB",middle);
        assert.equal(await el("#pickB .tl-select").innerText(),middle);
        assert.match(await el("#page th").filter({hasText:"平均成本 R"}).innerText(),/↓/);
        for(const name of ["复盘总览","交易习惯","回撤&成本","规则实验","交易日历","截图复盘","订单管理","心得日记"]){
            await nav(name);
            assert.equal(await el("main header h1").innerText(),name);
            assert.doesNotMatch(await el("#page").innerText(),/NaN|undefined/);
            if(name==="回撤&成本"){
                assert.equal(await el(".risk-summary .kpi").nth(3).locator("b").innerText(),initialCost);
                await checkRanges(".risk-summary",3);
                await preview("risk");
            }
            if(name==="交易日历"){
                await preview("calendar");
                assert.deepEqual(await el(".period-stat b").allTextContents(),["5 分","66.7%","0.0%"]);
                const cards=el(".period-stat");
                assert.match(await cards.first().innerText(),/估算覆盖 4 \/ 4 笔/);
                for(const [i,side] of ["做多","做空"].entries()){
                    const card=cards.nth(i+1),rows=orders.filter(x=>x.inputs.direction===side);
                    const sum=sign=>rows.reduce((v,x)=>v+(x.calc.net*sign>0?x.calc.net:0),0);
                    const amount=n=>(n>0?"+":"")+n.toFixed(2)+" U";
                    assert.deepEqual(await card.locator(".period-amounts strong").allTextContents(),[amount(sum(1)),amount(sum(-1))]);
                    assert.equal(await card.locator(".between:last-child strong").innerText(),amount(sum(1)+sum(-1)));
                    assert.doesNotMatch(await card.innerText(),/盈利|亏损/);
                }
                for(const width of [940,1100,1280]){
                    await p.setViewportSize({width,height:880});
                    assert.ok(await cards.evaluateAll(items=>items.every(c=>c.offsetTop===items[0].offsetTop&&
                        c.offsetHeight<=110&&c.scrollWidth<=c.clientWidth&&
                        [...c.querySelectorAll(".period-amounts strong")].every(s=>Math.abs(s.offsetTop-c.querySelector("b").offsetTop)<12))));
                }
                await el("#period-detail tbody tr").first().click();
                await el("#panel[open]").waitFor();
                await p.keyboard.press("Escape");
            }
            if(name==="规则实验"){
                await el("#cap").fill("1");
                await click("重新计算");
                assert.equal(await el("#page tbody tr").count(),3);
            }
        }
        await el("#diary-title").fill("验收日记");
        await click("保存");
        await el("#diary-state").filter({hasText:"已保存"}).waitFor();
        await nav("订单管理");
        await click("筛选");
        await choose("direction","做空");
        await click("应用筛选");
        assert.equal(await el("#page tbody tr").count(),1);
        await click("清除筛选");
        assert.equal(await el("#page tbody tr").count(),4);
        const columnCount=await el("#page th").count();
        const headers=await el(".ledger th").allTextContents();
        const coin=headers.indexOf("持仓量.币");
        assert.ok(coin>=0);
        assert.equal(headers[coin+1],"持仓量.U");
        const cells=await el(".ledger tbody tr").first().locator("td").allTextContents();
        assert.deepEqual(cells.slice(coin,coin+2),["5.000000","500.00"]);
        const gap=headers.indexOf("预期价差");
        assert.equal(gap,headers.indexOf("平仓价")+1);
        assert.equal(cells[gap],"4 / 2");
        const gapCell=el(".ledger tbody tr").first().locator("td").nth(gap);
        assert.equal(await gapCell.locator(".pos").innerText(),"4");
        assert.equal(await gapCell.locator(".neg").innerText(),"2");
        await click("显示列");
        await el("#col-priceGap").uncheck();
        await el("#col-positionU").uncheck();
        await el("#col-id").uncheck();
        assert.equal(await el("#col-notes").count(),0);
        assert.ok(headers.includes("标签")&&headers.includes("执行评级")&&headers.includes("失误类型"));
        assert.ok(!headers.includes("备注"));
        await el("#col-grade").uncheck();
        await el("#col-mistake").uncheck();
        await click("应用");
        await el("#panel").waitFor({state:"hidden"});
        await reloadWorkbench(p);
        await nav("订单管理");
        assert.equal(await el("#page th").count(),columnCount-5);
        await click("显示列");
        assert.equal(await el("#col-priceGap").isChecked(),false);
        assert.equal(await el("#col-positionCoin").isChecked(),true);
        assert.equal(await el("#col-positionU").isChecked(),false);
        assert.equal(await el("#col-id").isChecked(),false);
        assert.equal(await el("#col-grade").isChecked(),false);
        assert.equal(await el("#col-mistake").isChecked(),false);
        await el("#col-symbol").uncheck();
        await p.keyboard.press("Escape");
        await click("显示列");
        assert.equal(await el("#col-symbol").isChecked(),true);
        await click("恢复全部列");
        await el("#panel").waitFor({state:"hidden"});
        await reloadWorkbench(p);
        await nav("订单管理");
        assert.equal(await el("#page th").count(),columnCount);
        const dragSymbol=async(cancel=false)=>{
            const start=await el(".ledger th").nth(3).boundingBox();
            const target=await el(".ledger th").nth(1).boundingBox();
            await p.mouse.move(start.x+25,start.y+12);
            await p.mouse.down();
            await p.mouse.move(target.x+40,target.y+12,{steps:8});
            if(cancel)await p.keyboard.press("Escape");
            await p.mouse.up();
        };
        await dragSymbol(true);
        assert.deepEqual(await el(".ledger th").allTextContents(),headers);
        await p.route("**/preferences",r=>r.fulfill({status:400,json:{error:"模拟写入失败"}}),{times:1});
        await dragSymbol();
        await el("#toast").filter({hasText:"列顺序未保存"}).waitFor();
        assert.deepEqual(await el(".ledger th").allTextContents(),headers);
        const saved=p.waitForResponse(r=>r.url().endsWith("/preferences"));
        await dragSymbol();
        await saved;
        await reloadWorkbench(p);
        await nav("订单管理");
        assert.deepEqual((await el(".ledger th").allTextContents()).slice(0,4),[headers[0],headers[3],headers[1],headers[2]]);
        await click("显示列");
        await el("#col-symbol").uncheck();
        await click("应用");
        await el("#panel").waitFor({state:"hidden"});
        assert.equal(await el(".ledger th").nth(1).innerText(),headers[1]);
        await click("显示列");
        await click("恢复全部列");
        await el("#panel").waitFor({state:"hidden"});
        assert.equal(await el(".ledger th").nth(1).innerText(),headers[3]);
        const area=await el(".ledger").boundingBox();
        const col=await el(".ledger th").nth(2).boundingBox();
        await p.mouse.move(col.x+30,col.y+10);
        await p.mouse.down();
        await p.mouse.move(area.x+area.width-16,col.y+10,{steps:6});
        await p.waitForFunction(()=>document.querySelector(".ledger").scrollLeft>0);
        await p.keyboard.press("Escape");
        await p.mouse.up();
        await el(".ledger").evaluate(e=>e.scrollLeft=0);
        await click("显示列");
        await click("恢复默认顺序");
        await el("#toast").filter({hasText:"已恢复默认顺序"}).waitFor();
        await p.keyboard.press("Escape");
        assert.deepEqual(await el(".ledger th").allTextContents(),headers);
        const download=p.waitForEvent("download");
        await click("导出分析 CSV");
        const csv=require("node:fs").readFileSync(await (await download).path(),"utf8").split("\r\n");
        const cell=(line,i)=>line.split('","')[i];
        assert.equal(cell(csv[1],csv[0].split('","').indexOf("持仓量.币")),"5");
        assert.equal(cell(csv[1],csv[0].split('","').indexOf("持仓量.U")),"500.00");
        assert.equal(cell(csv[1],csv[0].split('","').indexOf("预期价差")),"4 / 2");
        assert.equal(cell(csv[1],csv[0].split('","').indexOf("回吐 R")),"3.5");
        assert.match(csv[0],/复盘笔记/);
        assert.doesNotMatch(csv[0],/备注/);
        await nav("行情回放");
        await p.route("**/sync",route=>route.fulfill({status:502,contentType:"text/html",body:"<!DOCTYPE html>"}));
        await click("同步 OKX 行情");
        await el("#syncStatus").filter({hasText:"HTTP 502"}).waitFor();
        assert.equal(await el("#page th").getByText("行情",{exact:true}).count(),0);
        assert.doesNotMatch(await el("#page tbody tr").first().innerText(),/记录分钟|前一分钟/);
        await el(".hold-summary").click();
        assert.equal(await el("#panel[open]").count(),0);
        await nav("订单管理");
        await click("新增订单");
        assert.equal(await el("#notes,#next").count(),0);
        assert.equal(await el("#entry_method .tl-select").innerText(),"回调挂单");
        await choose("entry_method","趋势追单");
        await choose("grade","B · 有偏差");
        await el("#mistake input").fill("提前离场");
        await el("#tagInput input").fill("测试标签");
        await el("#tagInput input").press("Enter");
        await el("#note").fill("新增笔记\n第二行");
        await click("保存订单");
        await el("#panel h2").filter({hasText:"复盘记录"}).waitFor();
        assert.equal(await el("#note").inputValue(),"新增笔记\n第二行");
        assert.equal(await el("#mistake input").inputValue(),"提前离场");
        assert.match(await el("#tagline").innerText(),/测试标签/);
        await p.keyboard.press("Escape");
        await nav("截图复盘");
        await click("待复盘");
        assert.equal(await el("#page .shot").count(),4);
        await click("有失误");
        await el("#page .shot").filter({hasText:"新增笔记"}).click();
        await el("#tagline button").click();
        await el("#tagInput input").fill("复盘标签");
        await el("#note").fill("更新笔记");
        await click("保存复盘");
        await el("#toast").filter({hasText:"已保存复盘"}).waitFor();
        await click("编辑");
        assert.equal(await el("#entry_method .tl-select").innerText(),"趋势追单");
        assert.equal(await el("#note").inputValue(),"更新笔记");
        assert.equal(await el("#grade .tl-select").innerText(),"B · 有偏差");
        assert.match(await el("#tagline").innerText(),/复盘标签/);
        await click("保存订单");
        await el("#toast").filter({hasText:"订单已保存"}).waitFor();
        await reloadWorkbench(p);
        await nav("订单管理");
        const updated=el(".ledger tr").filter({hasText:"复盘标签"});
        assert.match(await updated.innerText(),/B · 有偏差/);
        assert.match(await updated.innerText(),/提前离场/);
        await updated.click();
        assert.equal(await el("#note").inputValue(),"更新笔记");
        assert.equal(await el("#next,#notes").count(),0);
        await p.keyboard.press("Escape");
        const filter=(key,value)=>el("#filter-"+key+' input[value="'+value+'"]');
        await click("筛选");
        await filter("grade","").check();
        await click("应用筛选");
        assert.equal(await el(".ledger tbody tr").count(),4);
        await click("筛选 · 4");
        assert.ok(await filter("grade","").isChecked());
        await filter("grade","B · 有偏差").check();
        await filter("mistake","提前离场").check();
        await filter("mistake","追价").check();
        await click("应用筛选");
        assert.equal(await el(".ledger tbody tr").count(),1);
        assert.equal(await updated.count(),1);
        // Exercise a link with multi-select filters, separately from the blank launcher.
        await p.evaluate(()=>desktopTabs.openPage("gallery"));
        assert.equal(await el("#page .shot").count(),1);
        await p.getByRole("tab",{name:"订单管理"}).click();
        await click("清除筛选");
        await click("筛选");
        await filter("mistake","").check();
        await click("应用筛选");
        assert.equal(await el(".ledger tbody tr").count(),4);
        await click("清除筛选");
        assert.equal(await el(".ledger tbody tr").count(),5);
        // Restore a pre-upgrade selection and check both directions, including equal and missing targets.
        const snapshot=await (await p.request.get(process.argv[2]+"snapshot")).json();
        snapshot.columns=["serial","entry_price","exit_price","tags"];
        const pairs=[["2","1"],["10","0.5"],["2","9"],[null,"3"],["0.01",null]];
        snapshot.orders.forEach((x,i)=>x.priceGap=pairs[i]);
        await p.route("**/snapshot",route=>route.fulfill({json:snapshot}));
        await reloadWorkbench(p);
        await nav("订单管理");
        assert.deepEqual((await el(".ledger th").allTextContents()).slice(1),["入场价","平仓价","预期价差","标签"]);
        const gapHeader=el(".ledger th").filter({hasText:"预期价差"});
        const gapValues=()=>el(".ledger tbody td:nth-child(4)").allTextContents();
        await gapHeader.click();
        assert.deepEqual(await gapValues(),["10 / 0.5","2 / 1","2 / 9","0.01 / —","— / 3"]);
        await gapHeader.click();
        assert.deepEqual(await gapValues(),["0.01 / —","2 / 1","2 / 9","10 / 0.5","— / 3"]);
        await p.unroute("**/snapshot");
        await p.unroute("**/sync");
        const requests=[];
        let release;
        const gate=new Promise(resolve=>release=resolve);
        await p.route("**/sync",async route=>{
            requests.push(route.request().postDataJSON().days);
            await gate;
            await route.continue();
        });
        async function saveDay(day){
            await click("新增订单");
            await choose("direction","做多");
            assert.equal(await el("#entry_method .tl-select").innerText(),"回调挂单");
            await el("#entry_time input").first().fill(day+" 08:00:00");
            await el("#exit_time input").first().fill(day+" 08:05:30");
            for(const [key,v] of Object.entries({entry_price:"100",exit_price:"101",stop_loss:"98",take_profit:"104"})){
                await el("#"+key).fill(v);
            }
            await click("保存订单");
            await el("#detailMarket").waitFor();
        }
        await saveDay("2024-01-02");
        await el("#detailMarket").filter({hasText:"正在自动补齐"}).waitFor();
        await p.keyboard.press("Escape");
        await saveDay("2024-01-03");
        await el("#note").fill("同步时未保存的笔记");
        release();
        await el("#detailMarket").filter({hasText:"平仓匹配"}).waitFor();
        assert.equal(await el("#note").inputValue(),"同步时未保存的笔记");
        assert.equal(await el("#candles svg").count(),1);
        assert.equal(await el("#candles .lc-pane").getAttribute("data-period"),"1");
        assert.match(await el("#detailDuration").innerText(),/0 \/ 5 分/);
        assert.deepEqual(requests,["02","03"].map(d=>[["BTC-USDT-SWAP",Date.parse("2024-01-"+d+"T00:00:00+08:00")]]));
        await p.keyboard.press("Escape");
        await saveDay("2024-01-03");
        assert.match(await el("#detailMarket").innerText(),/平仓匹配/);
        assert.equal(requests.length,2);
        await p.keyboard.press("Escape");
        let failures=0;
        await p.route("**/sync",route=>{
            failures++;
            return route.fulfill({status:502,json:{error:"offline"}});
        });
        await saveDay("2024-01-04");
        await el("#detailMarket").filter({hasText:"已尝试同步"}).waitFor();
        await p.keyboard.press("Escape");
        await saveDay("2024-01-04");
        assert.equal(failures,1);
        await p.keyboard.press("Escape");
        await p.unroute("**/sync");
        await nav("行情回放");
        await click("同步 OKX 行情");
        await el("#syncStatus").filter({hasText:"5,760"}).waitFor();
        // A failed initial read must keep the manual route to the error message available.
        await p.route("**/snapshot",r=>r.fulfill({status:400,json:{error:"模拟初读失败"}}),{times:1});
        await p.reload();
        const failedStart=await checkSplash();
        await waitUntil(failedStart,6700);
        assert.equal(await countingDown(),false);
        await el("#splash .enter").focus();
        await p.keyboard.press("Enter");
        await splash.waitFor({state:"detached"});
        await el("#page").filter({hasText:"模拟初读失败"}).waitFor();
        assert.deepEqual(errors,[]);
        console.log("Edge UI passed");
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
