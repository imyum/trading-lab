"use strict";

// Only the IDs are saved. Values and drill-downs always use the current journal.
const overviewMetrics = (() => {
    const category = group => (label, destination, read) => ({label, group, destination, read});
    const returns = category("收益表现"), risk = category("回撤与成本"), trades = category("交易统计");
    const market = category("持仓与行情"), wallet = category("钱包");
    const amount = (v, signed=false) => v==null ? "—" : (signed?sign(v):fmt(v))+" <em>USDT</em>";
    const rText = v => v==null ? "—" : sign(v)+" R";
    const record = s => s.n ? s.w+" 盈 · "+s.l+" 亏 · "+(s.n-s.w-s.l)+" 平" : "暂无平仓记录";
    // Only captions and fixed notes may be shown while masked. Keep empty states
    // separate too, so a hidden card never reveals whether an event occurred.
    const coverage = s => ({caption:"行情覆盖", detail:s.holdN ? s.holdN+"/"+s.n+" 笔" : null, empty:"暂无匹配行情"});
    const ring = wr => wr==null ? "" : '<span class="ratio-ring" style="--pct:'+wr*100+'%"></span>';

    function drawdown({s, ordered}, current) {
        const d = current ? s.episodes.find(x=>x.recovered==null) : s.episodes[0];
        const depth = current && ordered.length ? s.points.at(-1).dd : s.dd;
        const rows = d && ordered.slice(d.start, current ? ordered.length : d.low);
        return {
            value: depth==null ? "—" : fmt(depth)+" R", tone:-depth,
            caption:"区间净额", detail:d ? sign(total(rows,x=>x.net))+" "+money() : null,
            empty:depth==null ? "暂无平仓记录" : "当前处于高点",
            plot:spark(s.points.map(p=>-p.dd),"var(--fall)")
        };
    }
    function streak({ordered, runs}, side) {
        const span = runs[side], rows = span ? ordered.slice(span.start,span.end) : [];
        const r = total(rows,x=>x.r);
        return {
            value:ordered.length ? rows.length+" 笔" : "—", tone:r, rows,
            caption:"区间净 R", detail:span ? sign(r) : null,
            empty:ordered.length ? "按平仓时间排序" : "暂无平仓记录"
        };
    }
    function sideRate({sample}, side) {
        const s = sideSummary(sample,side);
        return {
            value:pct(s.wr), tone:s.wr, plot:ring(s.wr), detail:record(s),
            title:side+"订单", rows:sample.filter(x=>x.direction===side)
        };
    }
    function excursionMean({s, matches}, field) {
        const v = mean(matches,x=>x.exc[field]);
        return {
            value:v==null ? "—" : fmt(v)+" R", tone:field==="mae" ? -v : v,
            ...coverage(s), rows:matches
        };
    }
    return {
        netR:returns("累计净 R","home",({s})=>({
            value:rText(s.n?s.r:null), tone:s.r, caption:"净收益", detail:sign(s.net)+" "+money(),
            plot:spark(s.points.map(p=>p.sum),s.r>0?"var(--rise)":s.r<0?"var(--fall)":"var(--muted)")
        })),
        drawdown:risk("最大回撤","risk",c=>drawdown(c,false)),
        winRate:trades("胜率","wins",({s,sample})=>({
            value:pct(s.wr), tone:s.wr, plot:ring(s.wr), detail:record(s),
            title:"盈利订单", rows:sample.filter(x=>x.r>0)
        })),
        holding:market("平均持仓时长","hold",({s,matches})=>({
            value:duration(s.avgHold), title:"持仓时长", rows:matches,
            caption:"中位", detail:s.holdN ? duration(s.midHold)+" · "+s.holdN+"/"+s.n+" 笔" : null, empty:"暂无匹配行情"
        })),
        wallet:wallet("钱包余额","wallet",({account})=>({
            value:amount(+account.balance), caption:"当前风险", detail:fmt(+account.risk)+" USDT"
        })),
        net:returns("净收益","home",({s})=>({
            value:amount(s.n?s.net:null,true), tone:s.net, note:"已扣手续费和滑点"
        })),
        gross:returns("毛收益","home",({s,costs})=>({
            value:amount(s.n?costs.gross:null,true), tone:costs.gross, note:"未扣手续费和滑点"
        })),
        expectancy:returns("单笔期望","compare",({s})=>({
            value:rText(s.avg), tone:s.avg, caption:"中位数", detail:rText(s.mid)
        })),
        median:returns("单笔净 R 中位数","compare",({s})=>({
            value:rText(s.mid), tone:s.mid, caption:"单笔期望", detail:rText(s.avg)
        })),
        sharpe:returns("年化夏普比率","home",({sample,account})=>{
            const {value,days} = annualSharpe(sample,account.previousCloses);
            return {value:fmt(value), tone:value, caption:"覆盖", detail:days ? days+" 个自然日" : null, empty:"暂无平仓记录"};
        }),
        count:trades("有效交易","orders",({s,sample})=>({
            value:s.n+" 笔", detail:record(s), rows:sample
        })),
        longWinRate:trades("做多胜率","orders",c=>sideRate(c,"做多")),
        shortWinRate:trades("做空胜率","orders",c=>sideRate(c,"做空")),
        payoff:trades("实际盈亏比","home",({s})=>({
            value:fmt(s.payoff), note:"平均盈利与平均亏损之比"
        })),
        profitFactor:trades("盈利因子","home",({s})=>({
            value:fmt(s.pf), note:"按盈亏两侧净 R 合计"
        })),
        avgWin:trades("平均盈利","wins",({s,sample})=>({
            value:rText(s.aw), tone:s.aw, caption:"盈利", detail:s.w+" 笔", title:"盈利订单", rows:sample.filter(x=>x.r>0)
        })),
        avgLoss:trades("平均亏损","losses",({s,sample})=>({
            value:rText(s.al), tone:s.al, caption:"亏损", detail:s.l+" 笔", title:"亏损订单", rows:sample.filter(x=>x.r<0)
        })),
        currentDrawdown:risk("当前回撤","risk",c=>drawdown(c,true)),
        winStreak:risk("最长连盈","risk",c=>streak(c,"win")),
        lossStreak:risk("最长连亏","risk",c=>streak(c,"loss")),
        totalCost:risk("总成本","risk",({s,costs})=>({
            value:amount(s.n?costs.total:null), tone:-costs.total, note:"手续费与滑点合计"
        })),
        fees:risk("手续费","risk",({s,costs})=>({
            value:amount(s.n?costs.fees:null), tone:-costs.fees, caption:"占总成本", detail:pct(costs.feeShare)
        })),
        slippage:risk("滑点","risk",({s,costs})=>({
            value:amount(s.n?costs.slip:null), tone:-costs.slip, caption:"占总成本", detail:pct(ratio(costs.slip,costs.total))
        })),
        avgCost:risk("单笔平均成本","risk",({s,costs})=>({
            value:amount(ratio(costs.total,s.n)), tone:-costs.total,
            caption:"平均", detail:s.n ? fmt(s.cost/s.n)+" R" : null, empty:"暂无有效交易"
        })),
        midHolding:market("持仓时长中位数","hold",({s,matches})=>({
            value:duration(s.midHold), ...coverage(s), rows:matches
        })),
        avgMfe:market("平均最大有利波动","hold",c=>excursionMean(c,"mfe")),
        avgMae:market("平均最大不利波动","hold",c=>excursionMean(c,"mae")),
        risk:wallet("下一笔风险","wallet",({account})=>({
            value:amount(+account.risk), caption:"当前档位", detail:tierName(account.tier)
        }))
    };
})();

function overviewEye(masked) {
    const shape = masked
        ? '<path d="M2 8.5Q6 15 12 15T22 8.5M5 12l-2.5 3m7-0.3-1 3.8m6-3.8 1 3.8M19 12l2.5 3"/>'
        : '<path d="M2 12Q6 5 12 5T22 12Q18 19 12 19T2 12Z"/><circle cx="12" cy="12" r="3"/>';
    return '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">'+shape+'</svg>';
}

function overviewDetail({caption="",detail,empty,note}, masked) {
    if (note) return note;
    if (masked) return caption+overviewEye(true);
    if (detail==null) return empty;
    return caption ? caption+" "+detail : detail;
}

function renderOverview(ids, masked, open) {
    // Use the curve's exact settlement sequence for ranges, including ties.
    // Valid untimed trades still contribute to the non-chronological summaries.
    const sample = all.filter(x=>x.valid), s = stats(sample);
    const ordered = s.points.slice(1).map(p=>p.x);
    const context = {
        s, sample, ordered, account:db.wallet, costs:costSummary(sample),
        runs:streakRanges(ordered), matches:sample.filter(x=>x.exc.match)
    };
    const summary = $("#summary"), actions = new Map();
    summary.innerHTML = ids.map(id=>{
        const {label,destination,read} = overviewMetrics[id];
        const metric = read(context);
        const {value,tone,plot="",rows,title=label} = metric;
        actions.set(id,()=>{
            if (rows) return list(title,rows);
            if (destination!=="wallet") filters={};
            return open(destination);
        });
        const detail = overviewDetail(metric,masked);
        const content = masked
            ? '<b>••••</b><small class="masked-detail">'+detail+'</small>'
            : '<b class="'+color(tone)+'">'+value+'</b><small>'+detail+'</small>'+plot;
        const alt = masked ? ' aria-label="'+label+'，数据已隐藏"' : "";
        return '<button class="stat" data-metric="'+id+'" data-destination="'+destination+'"'+alt+'><span>'+label+'</span>'+content+'</button>';
    }).join("");
    summary.onclick = event => actions.get(event.target.closest("[data-metric]")?.dataset.metric)?.();
}
