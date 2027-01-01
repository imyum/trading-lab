// Run with a local fixture containing multiple trading days, e.g. tests/optimizer_fixture.py.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const {enterWorkbench,openTool,toggleTheme}=require("./workbench.cjs");
(async()=>{
    const browser=await chromium.launch({channel:"msedge"});
    try{
        const page=await browser.newPage({viewport:{width:1504,height:921}});
        const errors=[];
        page.on("pageerror",err=>{errors.push(err.message);console.error(err);});
        const el=s=>page.locator(s);
        const click=name=>page.getByRole("button",{name,exact:true}).first().click();
        const nav=name=>openTool(page,name);
        const snap=async name=>{
            if(process.env.SAVE_SHOTS)await page.screenshot({path:"build/search-"+name+".png"});
            assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
            assert.doesNotMatch(await el("#page").innerText(),/NaN|undefined/);
        };
        await page.goto(process.argv[2]);
        await enterWorkbench(page);
        await nav("规则实验");await click("自动寻优");
        await snap("before");
        await click("开始寻优");await click("停止计算");
        assert.match(await el("#page").innerText(),/已停止/);
        await click("开始寻优");await nav("交易习惯");
        await click("筛选");await el("#q").fill("other tab only");await click("应用筛选");
        await nav("规则实验");
        await el(".search-ranking").waitFor({timeout:90000});
        await snap("after");
        const first=el(".search-ranking tbody tr").first();
        const score=await first.locator("td").nth(2).innerText();
        await click("档位");assert.equal(await el("#panel tbody tr").count(),10);
        await page.keyboard.press("Escape");
        await click("应用到模拟");
        assert.equal(await el(".kpi b").nth(1).innerText(),score);
        await click("恢复原始");assert.equal(await el("#minPlan").inputValue(),"0");
        await click("自动寻优");
        for(const name of ["回撤","均衡","稳定性","收益"])await click(name);
        await toggleTheme(page);await page.setViewportSize({width:940,height:601});
        await snap("compact");
        await el("summary").filter({hasText:"四段滚动检验"}).click();
        await el("details[open] tbody").waitFor();
        await click("应用前段参数");await click("自动寻优");
        await click("锁定 2.5");await click("开始寻优");
        await el(".search-ranking").waitFor();
        assert.match(await first.innerText(),/计划 ≥ 2.5/);
        await click("筛选");await el("#q").fill("no-matching-trade");
        await click("应用筛选");await click("清除筛选");
        assert.equal(await el(".search-ranking").count(),0);
        assert.match(await el("#page").innerText(),/样本或筛选已变化/);
        assert.deepEqual(errors,[]);
        console.log("Optimizer UI passed");
    }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
