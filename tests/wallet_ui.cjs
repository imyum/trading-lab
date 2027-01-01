const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const {enterWorkbench,reloadWorkbench,openTool,toggleTheme}=require("./workbench.cjs");
(async()=>{
    const browser=await chromium.launch({channel:"msedge"});
    try{
        const p=await browser.newPage({viewport:{width:1430,height:920}});
        p.setDefaultTimeout(5000);
        const errors=[];
        p.on("pageerror",err=>{console.error(err);errors.push(err.message);});
        const el=s=>p.locator(s);
        const click=name=>p.getByRole("button",{name,exact:true}).click();
        const nav=name=>openTool(p,name);
        const shot=async name=>{if(process.argv[3]) await p.screenshot({path:process.argv[3]+"/"+name+".png"});};
        const waitFor=async text=>el("#page").filter({hasText:text}).waitFor();
        await p.goto(process.argv[2]);
        await enterWorkbench(p);
        await nav("复盘总览");
        await waitFor("平均持仓时长");
        for(const width of [940,1100,1430]){
            await p.setViewportSize({width,height:920});
            const tiles=await el(".trade-summary .kpi").evaluateAll(a=>a.map(e=>[e.offsetTop,e.scrollWidth<=e.clientWidth]));
            assert.equal(tiles.length,5);
            assert.ok(tiles.every(([,fits])=>fits));
            assert.equal(new Set(tiles.map(([top])=>top)).size,width<=1230?2:1);
            const cards=await el(".home-panels>.card").evaluateAll(a=>a.map(e=>e.offsetLeft));
            assert.equal(cards[1],cards[4]);
            assert.equal(cards[0],cards[2]);
        }
        await shot("home");
        const sharpe=await el(".trade-summary .sharpe strong").innerText();
        assert.match(sharpe,/^-?\d+\.\d\d$/);
        await el(".sharpe").hover();
        assert.match(await el("#tip").innerText(),/年化夏普比率.*自然日/);
        await nav("订单管理");
        assert.equal(await el(".trade-summary .sharpe strong").innerText(),sharpe);
        await el(".balance-tile").click();
        assert.equal(await el("main header h1").innerText(),"钱包记录");
        await nav("复盘总览");
        await el(".balance-tile").click();
        assert.deepEqual(await el("#tabs [role=tab]").allInnerTexts(),["复盘总览","订单管理","钱包记录"]);
        assert.equal(await el("#tabs [aria-selected=true]").innerText(),"钱包记录");
        await nav("交易习惯");
        assert.equal(await el(".trio .card").filter({hasText:"本笔胜率"}).count(),3);
        await el(".trio").scrollIntoViewIfNeeded();
        const habits=el(".trio .card");
        assert.doesNotMatch(await habits.nth(0).innerText(),/首笔|缺失/);
        assert.match(await habits.nth(1).innerText(),/第 1 笔/);
        assert.doesNotMatch(await habits.nth(2).innerText(),/缺失/);
        const counts=await habits.evaluateAll(cards=>cards.map(card=>Array.from(card.querySelectorAll(".line"))
            .reduce((sum,line)=>sum+Number(line.innerText.match(/\/ (\d+) 笔/)[1]),0)));
        assert.deepEqual(counts,[counts[1]-1,counts[1],counts[1]-1]);
        const rates=await el(".win-rate").evaluateAll(bars=>bars.map(b=>{
            const [w,n]=b.previousElementSibling.lastElementChild.innerText.match(/\d+/g).map(Number);
            return Math.abs(parseFloat(b.firstElementChild.style.width)-100*w/n);
        }));
        assert.ok(rates.length&&rates.every(error=>error<.001));
        await shot("habits");
        await nav("回撤与成本");
        const cost=el(".kpi").filter({hasText:"总成本"});
        assert.doesNotMatch(await cost.innerText(),/\d R/);
        assert.match(await cost.innerText(),/USDT\s+手续费 [\d,.]+\s+滑点 [\d,.]+/);
        assert.equal(await el(".risk-summary .kpi").count(),5);
        await el(".risk-summary .kpi").filter({hasText:"最长连盈"}).click();
        await el("#panel tbody").waitFor();
        await p.keyboard.press("Escape");
        await click("R");
        await click("USDT");
        await el(".info").hover();
        assert.match(await el("#tip").innerText(),/毛收益大于 0/);
        await shot("cost");
        await el(".kpi").filter({hasText:"毛盈转平"}).click();
        await shot("flip");
        await p.keyboard.press("Escape");
        await nav("交易日历");
        const choose=async(id,text)=>{
            await el("#"+id+" .tl-select").click();
            await el("#"+id+" [role=option]").getByText(text,{exact:true}).click();
        };
        if(process.argv[3]){
            await nav("行情回放");
            const row=el("tr").filter({hasText:"≥ 3R"});
            const n=Number(await row.locator("td").nth(2).innerText());
            await row.click();
            await choose("hitResult","未盈利");
            assert.equal(await el("#panel tbody tr").count(),n);
            await shot("hits");
            await p.keyboard.press("Escape");
            await nav("交易日历");
        }
        assert.equal(await el(".calendar-controls tl-choice").count(),2);
        const checkSummary=async root=>{
            const summary=el(root+" .calendar-summary");
            assert.deepEqual(await summary.locator("span").evaluateAll(items=>items.map(i=>i.firstChild.textContent.trim())),
                ["净盈亏","出金","充值"]);
            const stats=el(root+" .period-stat");
            assert.deepEqual(await stats.locator("small:first-child").allTextContents(),["平均持仓时长","做多胜率","做空胜率"]);
            assert.equal(await el("#panel[open],.period-stat[data-act],.hold-summary[data-act]").count(),0);
            assert.equal(await el(".period.chosen").count(),1);
            if(!process.argv[3]){
                assert.deepEqual((await stats.locator("b").allTextContents()).slice(-2),["100.0%","—"]);
                assert.equal(await stats.last().locator(".period-amounts").count(),0);
            }
        };
        await checkSummary("#page");
        assert.equal(await p.getByRole("button",{name:"查看",exact:true}).count(),0);
        await shot("days");
        const current=await el("#month .tl-select").innerText();
        const first=await el(".calendar .period:has(strong)").first().innerText();
        assert.match(first,/笔/);
        assert.match(first,/ U/);
        assert.match(first,/%/);
        assert.match(first,/ R/);
        assert.equal(await el("#page textarea").count(),0);
        const monthCount=JSON.parse(await el("#month").getAttribute("data-items")).length-1;
        await choose("month","总览");
        const days=await el(".overview button.period").count();
        assert.equal(days,await el(".overview button.period .period-r").count());
        const head=el(".calendar-weekdays");
        assert.deepEqual(await head.locator("small").allTextContents(),["周一","周二","周三","周四","周五","周六","周日"]);
        assert.equal(await el(".daily-overview section").count(),monthCount);
        if(!process.argv[3]){
            assert.deepEqual((await el(".daily-overview h3").allTextContents()).slice(0,3),
                ["2021 年 1 月","2021 年 2 月","2023 年 1 月"]);
            const january=el(".daily-overview section").first();
            assert.equal(await january.locator("button.period").count(),4);
            assert.deepEqual(await january.locator(".no-trades").evaluateAll(a=>a.map(e=>e.dataset.date)),
                ["2021-01-02","2021-01-26","2021-01-27","2021-01-28"]);
            const february=el(".daily-overview section").nth(1);
            assert.deepEqual(await february.locator(".period").evaluateAll(a=>a.map(e=>e.dataset.date)),
                ["2021-02-01","2021-02-02","2021-02-03","2021-02-04","2021-02-05","2021-02-06","2021-02-07",
                 "2021-02-22","2021-02-23","2021-02-24","2021-02-25"]);
            const zero=january.locator('[data-date="2021-01-27"]');
            assert.deepEqual(await zero.locator(":scope > *").allTextContents(),["27","0 笔","0 U","0%","0 R"]);
            assert.equal(await el(".daily-overview [data-date='2024-02-01']").count(),1);
            const gaps=await el(".daily-overview section").evaluateAll(months=>
                months.map(m=>m.querySelectorAll(".week-gap").length));
            assert.deepEqual(gaps,[1,1,1,0,0,0]);
            const divider=january.locator(".week-gap");
            assert.equal(await divider.innerText(),"No Data");
            assert.equal((await divider.boundingBox()).height,20);
            assert.ok(Math.abs((await divider.boundingBox()).width-(await january.locator(".calendar").boundingBox()).width)<1);
            assert.equal(await divider.evaluate(e=>e.previousElementSibling.dataset.date),"2021-01-03");
            assert.equal(await divider.evaluate(e=>e.nextElementSibling.dataset.date),"2021-01-25");
            assert.equal(days,35);
        }
        for(const width of [940,1100,1430]){
            await p.setViewportSize({width,height:640});
            // Measure the weekday labels and their date cells in the same frame.
            const [columns,dates]=await head.evaluate(h=>[
                [...h.querySelectorAll("small")].map(e=>e.getBoundingClientRect().left),
                [...document.querySelectorAll(".overview .period")].map(e=>[e.dataset.date,e.getBoundingClientRect().left])
            ]);
            for(const [date,left] of dates)assert.equal(left,columns[(new Date(date).getUTCDay()+6)%7],date);
        }
        await head.evaluate(e=>window.scrollTo(0,e.getBoundingClientRect().top+window.scrollY+80));
        if(!process.argv[3]){
            assert.ok((await el(".daily-overview").boundingBox()).y<0);
            const bar=await el("#titlebar").boundingBox();
            assert.equal((await head.boundingBox()).y,bar.y+bar.height);
        }
        await p.evaluate(()=>window.scrollTo(0,0));
        await p.setViewportSize({width:1430,height:920});
        await shot("all-days");
        await el(".overview button.period").first().click();
        await el("#period-detail tbody tr").first().waitFor();
        await checkSummary("#page");
        await p.emulateMedia({reducedMotion:"reduce"});
        await click("返回所选周期");
        await el(".period.chosen:focus").waitFor();
        await p.evaluate(()=>window.scrollTo(0,0));
        await choose("calendarPeriod","周");
        const weeks=await el(".overview .period").evaluateAll(a=>a.map(b=>b.dataset.date));
        assert.equal(weeks.length,new Set(weeks).size);
        assert.ok(weeks.length<=days);
        await checkSummary("#page");
        await shot("all-weeks");
        await choose("calendarPeriod","月");
        assert.equal(await el(".overview .period").count(),monthCount);
        await checkSummary("#page");
        await choose("month",current.slice(0,4)+" 年");
        await choose("calendarPeriod","周");
        assert.ok(await el(".by-week .period").count()>=4);
        await checkSummary("#page");
        await shot("weeks");
        await choose("calendarPeriod","月");
        assert.equal(await el(".by-month .period").count(),12);
        await checkSummary("#page");
        assert.match(await el("#month .tl-select").innerText(),/^\d{4} 年$/);
        await shot("months");
        if(!process.argv[3]){
            await choose("month","2023 年");
            assert.match(await el(".by-month .chosen").innerText(),/12 月/);
            await choose("month","2024 年");
        }
        await choose("calendarPeriod","日");
        assert.equal(await el("#month .tl-select").innerText(),current);
        const earlier=await el("#month").getAttribute("data-items");
        const previous=JSON.parse(earlier).at(-2)?.[0];
        if(previous&&previous!=="all"){
            await choose("month",previous);
            await el('[data-date="'+previous+'-01"]').waitFor();
            await shot("previous");
            await choose("month",current);
            await el('[data-date="'+current+'-01"]').waitFor();
        }
        await nav("钱包记录");
        await shot("wallet");
        const before=await el(".wallet-summary b").first().innerText();
        const count=await el(".chart rect").count();
        const apply=async label=>{
            const refreshed=p.waitForResponse(r=>r.url().endsWith("/snapshot")&&r.ok());
            await click("确认"+label);
            await el("#panel").waitFor({state:"hidden"});
            await refreshed;
        };
        await click("模拟出金");
        await el("#amount").fill("60");
        await click("预览变动");
        await el(".confirm-wallet").waitFor();
        await shot("preview");
        await click("返回修改");
        await el("#zoom").waitFor({state:"hidden"});
        assert.equal(await el("#amount").inputValue(),"60");
        await click("预览变动");
        await apply("模拟出金");
        assert.equal(+await el(".wallet-summary b").first().innerText(),+(+before-60).toFixed(2));
        await click("出金记录");
        assert.equal(await el("#page tbody tr").count(),1);
        assert.equal(await el(".chart rect").count(),count+1);
        await click("模拟充值");
        await el("#amount").fill("60");
        await click("预览变动");
        await apply("模拟充值");
        assert.equal(await el(".wallet-summary b").first().innerText(),before);
        await click("风险阶梯");
        assert.equal(await el("#initial").isEditable(),false);
        assert.equal(await el(".ladder tbody tr").count(),22);
        await el("#step-1-1").fill("8");
        await shot("ladder");
        await click("预览设置");
        await apply("保存设置");
        await nav("订单管理");
        assert.equal(await el(".trade-summary .kpi").count(),5);
        await shot("ledger");
        await click("新增订单");
        assert.equal(await el("#risk").isEditable(),false);
        assert.equal(await el("#risk").inputValue(),"8");
        await el("#pending").check();
        await click("保存订单");
        await el("#panel").getByText("编辑",{exact:true}).waitFor();
        await p.keyboard.press("Escape");
        await el("#pageSize").selectOption("20");
        await el(".ledger tbody tr:nth-child(21)").waitFor({state:"detached"});
        await el(".ledger th").first().click();
        assert.equal(await el(".ledger tbody td").first().innerText(),"#1");
        await click("下一页");
        assert.equal(await el(".ledger tbody td").first().innerText(),"#21");
        await el("#pageNumber").fill("1");
        await el("#pageNumber").press("Enter");
        assert.equal(await el(".ledger tbody td").first().innerText(),"#1");
        await toggleTheme(p);
        await el("html.light").waitFor();
        await reloadWorkbench(p);
        await nav("订单管理");
        assert.equal(await el("#pageSize").inputValue(),"20");
        await el("html.light").waitFor();
        await nav("分组对照");
        await waitFor("平均持仓时长");
        await shot("compare");
        assert.deepEqual(errors,[]);
        console.log("Wallet UI passed",before,count);
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
