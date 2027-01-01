"use strict";
const MIN = 60000, weekdays = ["周日","周一","周二","周三","周四","周五","周六"];
const total = (a,f=x=>x) => a.reduce((s,x)=>s+f(x),0);
const mean = (a,f) => a.length ? total(a,f)/a.length : null;
const ratio = (x,y) => y ? x/y : null;
const median = a => {
    const v = [...a].sort((a,b)=>a-b);
    return v.length ? (v[(v.length-1)>>1]+v[v.length>>1])/2 : null;
};
function groups(a,fn) {
    const result = new Map();
    for (const x of a) {
        const key = fn(x);
        for (const k of Array.isArray(key)?new Set(key):[key]) {
            if (!result.has(k)) result.set(k,[]);
            result.get(k).push(x);
        }
    }
    return result;
}
const chronology = (a,b) => a.end-b.end || chronologyByCreation(a,b);
const timed = rows => rows.filter(x=>x.end!=null).sort(chronology);
function curve(rows,field="r"){
    let sum=0, high=0, start=0, active;
    const episodes=[], points=[{sum:0,dd:0}];
    timed(rows).forEach((x,i)=>{
        sum+=x[field];
        const dd=Math.max(0,high-sum);
        if(dd<1e-10) {
            if(active) active.recovered=i+1;
            active=null; high=sum; start=i+1;
        } else {
            if(!active) {
                active={start,depth:0,low:i+1};
                episodes.push(active);
            }
            if(dd>active.depth) Object.assign(active,{depth:dd,low:i+1});
        }
        points.push({x,sum,dd});
    });
    episodes.sort((a,b)=>b.depth-a.depth);
    return {points,episodes,dd:points.length>1?(episodes[0]?.depth??0):null};
}
function costSummary(rows){
    const fees=total(rows,x=>x.fees),slip=total(rows,x=>x.slippage),cost=fees+slip;
    return {fees,slip,total:cost,feeShare:ratio(fees,cost),gross:total(rows,x=>x.gross),net:total(rows,x=>x.net)};
}
function costBands(rows,unit){
    const cash=unit==="USDT",edges=cash?[.5,1,2]:[.05,.1,.2];
    const [a,b,c]=edges.map(n=>n.toFixed(2));
    const bands=["<"+a,a+"–<"+b,b+"–<"+c,"≥"+c].map(name=>({name:name+" "+unit,rows:[]}));
    for(const x of rows){
        const value=cash?x.fees+x.slippage:x.cost;
        const index=edges.filter(edge=>value>=edge-Number.EPSILON*edge*2).length;
        bands[index].rows.push(x);
    }
    return bands.filter(g=>g.rows.length).map(g=>({...g,...stats(g.rows)}));
}
function sideSummary(trades,side){
    const rows=trades.filter(x=>x.direction===side);
    const wins=rows.filter(x=>x.net>0),losses=rows.filter(x=>x.net<0);
    return {n:rows.length,w:wins.length,l:losses.length,flat:rows.length-wins.length-losses.length,
        wr:ratio(wins.length,rows.length),gain:total(wins,x=>x.net),loss:total(losses,x=>x.net),net:total(rows,x=>x.net)};
}
function streakRanges(a){
    const best={win:null,loss:null};
    let prev,start=0;
    a.forEach((x,i)=>{
        const key=x.net>0?"win":x.net<0?"loss":null;
        if(key!==prev)start=i;
        prev=key;
        if(key&&(!best[key]||i+1-start>=best[key].end-best[key].start))best[key]={start,end:i+1};
    });
    return best;
}
// Curve point i follows i settlements. Wallet sequence may differ after a backfill.
function walletIndex(rows,entries){
    const ledger=[];
    let deposits=0,withdrawals=0,trades=0;
    for(const e of entries){
        if(e.kind==="deposit")deposits+=+e.amount;
        if(e.kind==="withdraw")withdrawals+=Math.abs(+e.amount);
        if(e.kind==="trade")trades+=+e.amount;
        ledger.push({balance:e.balance==null?null:+e.balance,deposits,withdrawals,trades});
    }
    const points=[{r:0,net:0,breaks:0}];
    rows.forEach((x,i)=>{
        const prev=points[i],seq=x.sequence,e=entries[seq];
        const pos=e?.kind==="trade"&&e.id===x.id?seq:null;
        points.push({pos,r:prev.r+x.r,net:prev.net+x.net,
            breaks:prev.breaks+Number(pos==null||(i>0&&(prev.pos==null||pos<=prev.pos)))});
    });
    return {ledger,points};
}
function rangeSummary(index,start,end,kind="drawdown"){
    const {ledger,points}=index,first=points[start+1],last=points[end],base=points[start];
    const fromPeak=kind==="drawdown"&&start>0;
    const left=ledger[fromPeak?base.pos:first.pos==null?-1:first.pos-1],right=ledger[last.pos];
    const out={start,end,r:last.r-base.r,net:last.net-base.net,
        before:left?.balance??null,after:right?.balance??null};
    if(!Number.isFinite(out.before)||!Number.isFinite(out.after))return {...out,status:"missing"};
    if(first.pos==null||last.breaks!==(fromPeak?base:first).breaks)return {...out,status:"reordered"};
    return {...out,status:"ok",deposits:right.deposits-left.deposits,withdrawals:right.withdrawals-left.withdrawals,
        otherNet:right.trades-left.trades-out.net};
}
function calendarWinRate(trades,direction){
    const rows=direction?trades.filter(x=>x.direction===direction):trades;
    return ratio(rows.filter(x=>x.r>0).length,rows.length);
}
function calendarTotals(trades,balances,start){
    const net=total(trades,x=>x.net),base=Number(balances[start]);
    return {trades,net,r:total(trades,x=>x.r),base,wr:calendarWinRate(trades),rate:base>0&&trades.length?net/base*100:null};
}
// Daily realized returns, including zero-return calendar days between settlements.
function annualSharpe(rows,balances){
    const days=groups(rows.filter(x=>x.close),x=>x.close);
    if(!days.size)return {days:0,value:null};
    const dates=[...days.keys()].sort();
    const n=1+(Date.parse(dates.at(-1))-Date.parse(dates[0]))/86400000;
    const rates=dates.map(date=>calendarTotals(days.get(date),balances,date).rate);
    if(days.size<2||!rates.every(Number.isFinite)||
       (n===rates.length&&rates.every(r=>r===rates[0])))return {days:n,value:null};
    const avg=total(rates)/n;
    // Account for inactive dates without allocating an array for the entire span.
    const sumSquares=total(rates,r=>(r-avg)**2)+(n-rates.length)*avg**2;
    const sd=Math.sqrt(sumSquares/(n-1));
    const value=avg/sd*Math.sqrt(365);
    return {days:n,value:Number.isFinite(value)?value:null};
}
function holding(rows){
    const sample=rows.filter(x=>x.valid&&x.exc?.match&&Number.isFinite(x.exc.minutes));
    const times=sample.map(x=>x.exc.minutes);
    return {holdN:times.length,avgHold:mean(times),midHold:median(times),sumHold:times.length?total(times):null,
        winHold:mean(sample.filter(x=>x.r>0),x=>x.exc.minutes),lossHold:mean(sample.filter(x=>x.r<0),x=>x.exc.minutes)};
}
function stats(a){
    const wins=a.filter(x=>x.r>0), losses=a.filter(x=>x.r<0);
    const pos=total(wins,x=>x.r),neg=-total(losses,x=>x.r);
    const path=curve(a);
    const aw=mean(wins,x=>x.r), al=mean(losses,x=>x.r);
    return {...holding(a),n:a.length,w:wins.length,l:losses.length,wr:ratio(wins.length,a.length),
        r:total(a,x=>x.r),avg:mean(a,x=>x.r),net:total(a,x=>x.net),mid:median(a.map(x=>x.r)),
        cost:total(a,x=>x.cost),gross:total(a,x=>x.grossR),aw,al,
        pf:neg?pos/neg:pos?Infinity:null, payoff:al && aw?aw/-al:null,...path};
}
const bin=(x,edges,labels)=>x==null?"缺失":labels[edges.filter(v=>x>=v).length];
function normalize(t){
    const p=t.inputs,c=t.calc, valid=c.net_r!=null;
    // Pending orders have a planned quantity but no executed entry value.
    const entry=Number(p.entry_price);
    const positionU=p.entry_status && c.quantity!=null && entry>0 && Number.isFinite(entry)
        ? entry*c.quantity : c.entry_value??null;
    const start=t.entry_time_ms,end=t.exit_time_ms, day=t.entry_time.slice(0,10);
    return {...t,...p,...c,valid,start,end,day,close:t.exit_time.slice(0,10),openText:t.entry_time,endText:t.exit_time,
        positionCoin:c.quantity,positionU,
        minutes:start!=null&&end!=null?(end-start)/MIN:null,
        r:c.net_r,net:c.net,grossR:valid?c.gross/c.risk:null,cost:valid?(c.fees+c.slippage)/c.risk:null,
        weekday:day?weekdays[new Date(day).getUTCDay()]:"缺失",hour:day?+t.entry_time.slice(11,13):null};
}
const dimensions={
    "入场方式":x=>x.entry_method,"交易方向":x=>x.direction,"出场原因":x=>x.exit_reason,
    "标签":x=>x.tags.length?x.tags:["无标签"],"标的":x=>x.symbol||"未填",
    "执行评级":x=>x.grade||"未评","失误类型":x=>x.mistake||"未标注",
    "开仓星期":x=>x.weekday,"开仓小时":x=>x.hour==null?"缺失":x.hour+" 时",
    "开仓月份":x=>x.day.slice(0,7)||"缺失","平仓月份":x=>x.close.slice(0,7)||"缺失",
    "等待触价分钟":x=>bin(x.exc?.wait,[1,5,15,30,60],["同分钟","1–5","5–15","15–30","30–60","≥60"]),
    "估算持仓分钟":x=>bin(x.exc?.minutes,[15,30,60,120,240],["<15","15–30","30–60","60–120","120–240","≥240"]),
    "计划盈亏比":x=>bin(x.planned_rr,[1,2,3,4],["<1","1–2","2–3","3–4","≥4"]),
    "止损幅度":x=>bin(x.stop_ratio,[.005,.01,.02],["<0.5%","0.5–1%","1–2%","≥2%"]),
    "成本 R":x=>bin(x.cost,[.05,.1,.2],["<0.05","0.05–0.1","0.1–0.2","≥0.2"]),
    "风险金额":x=>String(x.risk),"是否写复盘笔记":x=>x.note.trim()?"有笔记":"无笔记",
    "前笔结果":x=>x.prior||"缺失","当日第几笔":x=>x.nth?x.nth>=6?"第 6 笔起":"第 "+x.nth+" 笔":"缺失",
    "距前次平仓":x=>bin(x.gap,[5,15,60,180],["<5 分","5–15 分","15–60 分","1–3 小时","≥3 小时"]),
    "不利波动":x=>bin(x.exc?.mae,[.25,.5,.75,1],["<0.25R","0.25–0.5R","0.5–0.75R","0.75–1R","≥1R"]),
    "有利波动":x=>bin(x.exc?.mfe,[.5,1,2,3],["<0.5R","0.5–1R","1–2R","2–3R","≥3R"]),
};
function split(rows,dim,dim2=""){
    return [...groups(rows,dimensions[dim])].flatMap(([name,a])=>
        [...groups(a,dim2?dimensions[dim2]:()=>"")].map(([sub,b])=>
            ({key:JSON.stringify([name,sub]),name:sub?name+" · "+sub:name,rows:b,...stats(b)})));
}
function compareGroups(rows,first,second,minimum,rankBy){
    return split(rows,first,second).filter(g=>g.n>=minimum)
        .map(g=>({...g,avgCost:g.cost/g.n}))
        .sort((a,b)=>(b[rankBy]??-Infinity)-(a[rankBy]??-Infinity));
}
function entryOrder(rows){
    return rows.filter(x=>x.start!=null&&x.end!=null)
        .sort((a,b)=>a.start-b.start||chronologyByCreation(a,b));
}
function simulate(rows,rules={},annotate=false){
    const ordered=entryOrder(rows), kept=[], skipped=[];
    replayOrders(ordered,rules,annotate,(x,why)=>{
        if(why) skipped.push({...x,why});
        else kept.push(x);
    });
    return {ordered,kept,skipped};
}
// A rule may exclude an order but cannot change settlement order. Sort once
// and reuse the same day slots and scratch space across all search candidates.
function replayPlan(ordered){
    const closes=ordered.map((_,i)=>i).sort((a,b)=>chronology(ordered[a],ordered[b]));
    const days=new Map();
    function slot(day){
        if(!days.has(day))days.set(day,days.size);
        return days.get(day);
    }
    const entry=ordered.map(x=>slot(x.day)), exit=ordered.map(x=>slot(x.close));
    return {closes,entry,exit,accepted:new Array(ordered.length),
        counts:new Uint32Array(days.size),daily:new Float64Array(days.size)};
}
function replayOrders(ordered,rules,annotate,visit,plan=replayPlan(ordered)){
    const {closes,entry,exit,accepted,counts,daily}=plan;
    counts.fill(0);daily.fill(0);
    let next=0,lossRun=0,last=null,pauseUntil=-Infinity;
    for(let i=0;i<ordered.length;i++){
        const x=ordered[i],day=entry[i];
        // An order closing at the entry time is still unknown. Every earlier
        // close belongs to an entry already processed in this run.
        while(next<closes.length&&ordered[closes[next]].end<x.start){
            const j=closes[next++];
            if(!accepted[j])continue;
            last=accepted[j];
            daily[exit[j]]+=last.r;
            lossRun=last.r<0?lossRun+1:0;
            if(rules.streak && lossRun>=rules.streak){
                pauseUntil=last.end+rules.pause*MIN;
                lossRun=0;
            }
        }
        const count=counts[day];
        if(annotate) Object.assign(x,{nth:count+1,gap:last?(x.start-last.end)/MIN:null,
            prior:last?last.status:"首笔",precedingLosses:lossRun});
        let why="";
        if(rules.cap&&count>=rules.cap) why="达到当日上限";
        else if(rules.loss&&daily[day]<=-rules.loss) why="当日已实现亏损";
        else if(x.start<pauseUntil) why="连亏冷静期";
        else if(rules.minPlan && !(x.planned_rr>=rules.minPlan)) why="计划盈亏比不足或缺失";
        else if(rules.method && x.entry_method!==rules.method) why="入场方式";
        if(why){accepted[i]=null;visit(x,why,i);continue;}
        const scale=rules.cost??1;
        const diff=(1-scale)*x.cost;
        const y=scale===1?x:{...x,cost:x.cost*scale,r:x.r+diff,net:x.net+diff*x.risk};
        visit(y,why,i);
        accepted[i]=y;
        counts[day]++;
    }
}
function chronologyByCreation(a,b){return Date.parse(a.created_at)-Date.parse(b.created_at)||a.id.localeCompare(b.id);}

const floorMin=t=>Math.floor(t/MIN)*MIN;
function excursion(x,market){
    if(x.instrument===null)return {reason:"未关联此合约"};
    if(x.start==null||x.end==null||!x.entry_price||x.end<x.start)return {reason:"时间或价格缺失"};
    const a=floorMin(x.start), b=floorMin(x.end);
    if(b-a>7*86400000)return {reason:"超过 7 天"};
    const touches=(bar,p)=>bar&&bar[3]<=p&&bar[2]>=p;
    let fill=null;
    for(let t=a;t<=b;t+=MIN){
        const bar=market.get(t);
        if(!bar)return {reason:"分钟线不完整",missingAt:t};
        if(fill==null&&touches(bar,+x.entry_price))fill=t;
    }
    if(fill==null)return {reason:"未触及入场价"};
    const wait=(fill-a)/MIN;
    if(!x.valid)return {reason:"仅触价，未确认成交",fill,wait};
    const exit=touches(market.get(b),+x.exit_price)?b:
        (b>fill&&x.end===b&&touches(market.get(b-MIN),+x.exit_price)?b-MIN:null);
    if(exit==null)return {reason:"离场价未匹配",fill,wait};
    const sign=x.direction==="做多"?1:-1;
    const r=p=>(+p-x.entry_price)*sign/x.price_risk;
    let peakTime=x.grossR>0?exit:fill, troughTime=x.grossR<0?exit:fill;
    let mfe=Math.max(0,x.grossR),mae=Math.max(0,-x.grossR),best=0,worst=0;
    for(let t=fill;t<=exit;t+=MIN){
        const bar=market.get(t), fav=r(bar[sign===1?2:3]), adverse=-r(bar[sign===1?3:2]);
        best=Math.max(best,fav);worst=Math.max(worst,adverse);
        if(t>fill&&t<exit){
            if(fav>mfe){mfe=fav;peakTime=t;}
            if(adverse>mae){mae=adverse;troughTime=t;}
        }
    }
    let after=null;
    if(market.has(b+30*MIN)) after=r(market.get(b+30*MIN)[4])-x.grossR;
    const gap=Math.max(0,mfe-x.grossR);
    return {fill,wait,exit,mfe,mae,peakTime,troughTime,best:Math.max(mfe,best),worst:Math.max(mae,worst),gap,after,
        match:exit===b?"记录分钟":"前一分钟",minutes:(exit-fill)/MIN,
        position:ratio(x.grossR+mae,mfe+mae),
        bestPrice:+x.entry_price+sign*mfe*x.price_risk,worstPrice:+x.entry_price-sign*mae*x.price_risk,capture:ratio(x.grossR,mfe)};
}
if(typeof module!=="undefined")module.exports={costSummary,costBands,sideSummary,walletIndex,rangeSummary,streakRanges,
    calendarWinRate,calendarTotals,annualSharpe,holding,stats,curve,split,compareGroups,simulate,entryOrder,replayPlan,replayOrders,normalize,excursion};
