"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Load the two classic scripts together as in index.html. Only the DOM and
// presentation helpers are doubles. Analytics run unchanged.
const source = ["analytics.js","overview.js"].map(name=>
    fs.readFileSync(path.join(__dirname,"../studio",name),"utf8")).join("\n");
function overview(all=[], masked=false, selected) {
    const summary = {};
    const fmt = v=>v==null ? "—" : v.toFixed(2);
    const context = {
        $:()=>summary, all,
        db:{wallet:{balance:"326.45",risk:"5",tier:1,previousCloses:{"2026-01-01":300}}},
        fmt, sign:fmt, pct:v=>v==null ? "—" : fmt(v*100)+"%", duration:fmt, tierName:String,
        money:()=>"USDT", color:()=>"", spark:()=>"<svg/>"
    };
    const {overviewMetrics,renderOverview} = vm.runInNewContext(source+"\n({overviewMetrics,renderOverview})",context);
    const ids = selected ?? Object.keys(overviewMetrics);
    renderOverview(ids,masked);
    return {
        html:summary.innerHTML,
        summary,
        card:id=>summary.innerHTML.split('data-metric="'+id+'"')[1].split("</div>")[0]
    };
}

test("Every card handles an empty journal, with independent wallet values",()=>{
    const {html,card} = overview();
    assert.doesNotMatch(html,/null|NaN|undefined|Infinity/);
    assert.match(card("winRate"),/暂无平仓记录/);
    assert.match(card("wallet"),/326.45/);
    assert.match(card("sharpe"),/—/);
    assert.match(card("drawdown"),/—/);
});

const trades = [2,-1,-1,1,4].map((r,i)=>({
    id:"t"+i, valid:true, r, net:5*r, gross:5*r+1, grossR:r+.2, cost:.2, fees:.75, slippage:.25,
    direction:i%2?"做空":"做多", end:i===4?null:i, close:i===4?"":"2026-01-01",
    exc:i===1?{match:true,minutes:12,mfe:1.5,mae:1.3}:{}
})).reverse();
test("All overview cards are display-only whether amounts are visible or hidden",()=>{
    for (const masked of [false,true]) {
        const {html,summary} = overview(trades,masked);
        assert.equal(html.match(/<div class="stat" data-metric=/g).length,28);
        assert.doesNotMatch(html,/<button|<a\b|data-destination|tabindex|role="button"|onclick|onkeydown/);
        assert.equal(summary.onclick,undefined);
        assert.equal(summary.onkeydown,undefined);
    }
});
test("Cards use all valid trades, settled curves and matched minutes for their respective metrics",()=>{
    const {card} = overview([...trades,{valid:false}]);
    assert.match(card("netR"),/5.00 R/);
    assert.match(card("netR"),/净收益 25\.00 USDT/);
    assert.match(card("winRate"),/60.00%/);
    assert.match(card("net"),/25.00/);
    assert.match(card("gross"),/30.00/);
    assert.match(card("fees"),/75.00%/);
    assert.match(card("slippage"),/25.00%/);
    assert.match(card("drawdown"),/2.00 R/);
    assert.match(card("drawdown"),/区间净额 -10\.00 USDT/);
    assert.match(card("currentDrawdown"),/1.00 R/);
    assert.match(card("holding"),/12.00/);
    assert.match(card("avgMfe"),/1.50 R/);
    assert.match(card("lossStreak"),/2 笔/);
    assert.match(card("lossStreak"),/区间净 R -2\.00/);
    assert.match(card("shortWinRate"),/50\.00%/);
    assert.match(card("shortWinRate"),/1 盈 · 1 亏 · 0 平/);
});
test("Metric order follows preferences, and masking excludes amounts and charts from markup",()=>{
    const {html} = overview(trades,true,["wallet","winRate","netR"]);
    assert.deepEqual([...html.matchAll(/data-metric="([^"]+)"/g)].map(m=>m[1]),["wallet","winRate","netR"]);
    assert.doesNotMatch(html,/326|60\.00|5\.00|<svg\/>|ratio-ring/);
    assert.equal(html.match(/已隐藏/g).length,3);
});

test("Masked markup is independent of journal contents and keeps static captions",()=>{
    const {html,card} = overview(trades,true);
    assert.equal(html,overview([],true).html);
    assert.doesNotMatch(html,/暂无|USDT|326\.45|\d 笔|--pct|style=|undefined/);
    assert.equal(html.match(/<b>••••<\/b>/g).length,28);
    assert.match(card("netR"),/>净收益<svg/);
    assert.match(card("drawdown"),/>区间净额<svg/);
    assert.match(card("winRate"),/<small class="masked-detail"><svg/);
    assert.match(card("holding"),/>中位<svg/);
    assert.match(card("wallet"),/>当前风险<svg/);
    assert.match(card("fees"),/>占总成本<svg/);
    assert.match(card("net"),/>已扣手续费和滑点<\/small>/);
});
