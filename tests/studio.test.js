const test=require("node:test");
const assert=require("node:assert/strict");
const {annualSharpe,stats,split,compareGroups,simulate,excursion,normalize}=require("../studio/analytics.js");
const {group}=require("../studio/charts.js");
const {costSummary,costBands,sideSummary,walletIndex,rangeSummary,streakRanges}=require("../studio/analytics.js");
test("Cost totals use amounts, band edges include the lower bound",()=>{
    const a=[{fees:.3,slippage:.2,risk:5,net:4,gross:4.5},{fees:1.2,slippage:.3,risk:20,net:6,gross:7.5}];
    a.forEach(x=>{x.cost=(x.fees+x.slippage)/x.risk;x.r=x.net/x.risk;});
    assert.deepEqual(costSummary(a),{total:2,fees:1.5,slip:.5,feeShare:.75,gross:12,net:10});
    assert.equal(costSummary([]).feeShare,null);
    assert.deepEqual(costBands(a,"USDT").map(x=>x.name),["0.50–<1.00 USDT","1.00–<2.00 USDT"]);
    assert.deepEqual(costBands(a,"R").map(x=>x.rows[0]),[a[1],a[0]]);
    assert.deepEqual(costBands([0,.49999,.5,.99999,1,1.99999,2].map(fees=>({fees,slippage:0,r:1})),"USDT").map(x=>x.n),[2,2,2,1]);
});
test("Directional totals include flat trades and don't depend on market coverage",()=>{
    const a=[6,-2,0].map(net=>({direction:"做多",net}));
    assert.deepEqual(sideSummary(a,"做多"),{n:3,w:1,l:1,flat:1,wr:1/3,gain:6,loss:-2,net:4});
    assert.equal(sideSummary(a,"做空").wr,null);
});
test("R ranges use wallet endpoints but isolate transfers and filtered trades",()=>{
    const a=[-50,-30,10].map((net,i)=>({net,r:net/10,id:i,sequence:[1,3,5][i]}));
    const entries=[{balance:1000},{kind:"trade",id:0,amount:-50,balance:950},
        {kind:"withdraw",amount:-300,balance:650},{kind:"trade",id:1,amount:-30,balance:620},
        {kind:"trade",id:9,amount:12,balance:632},{kind:"trade",id:2,amount:10,balance:642}];
    const index=walletIndex(a,entries);
    assert.deepEqual(rangeSummary(index,0,2),{start:0,end:2,r:-8,net:-80,before:1000,after:620,
        deposits:0,withdrawals:300,otherNet:0,status:"ok"});
    assert.equal(rangeSummary(index,0,3).otherNet,12);
    assert.equal(rangeSummary(index,1,2).before,950);
    assert.equal(rangeSummary(index,1,2,"streak").before,650);
    assert.equal(rangeSummary(walletIndex(a.toReversed(),entries),0,3).status,"reordered");
    assert.equal(rangeSummary(walletIndex(a,[]),0,3).status,"missing");
    assert.deepEqual(streakRanges([1,1,0,1,1,-1,-2].map(net=>({net}))),{win:{start:3,end:5},loss:{start:5,end:7}});
});
test("Maximum R loss and maximum cash loss can occur in different periods",()=>{
    const a=[-10,15,-20].map((net,i)=>({net,r:[-2,3,-1][i],end:i,id:i,sequence:i+1}));
    const index=walletIndex(a,[{balance:100},...a.map(x=>({kind:"trade",id:x.id,amount:x.net,balance:[90,105,85][x.id]}))]);
    const [max,current]=stats(a).episodes;
    assert.equal(rangeSummary(index,max.start,max.low).net,-10);
    assert.equal(rangeSummary(index,current.start,a.length).net,-20);
});
test("Position value uses entry notional, including pending quantities before display rounding",()=>{
    const row=(entry_status,quantity,entry_value=null,entry_price="60000")=>normalize({
        inputs:{entry_price,entry_status},calc:{quantity,entry_value,exit_value:99},entry_time:"",exit_time:""
    },{});
    const filled=row("",1/3,20000);
    assert.equal(filled.positionCoin,1/3);
    assert.equal(filled.positionU,20000);
    const planned=row("挂单未成交",1/3);
    assert.equal(planned.valid,false);
    assert.equal(planned.positionU,20000);
    assert.equal(planned.entry_value,null);
    assert.equal(row("挂单未成交",null).positionU,null);
    assert.equal(row("挂单未成交",2,null,"").positionU,null);
    assert.equal(row("",null).positionU,null);
});
const minute=60000;
const trade={symbol:"BTCUSDT.P",start:0,end:4*minute,entry_price:100,exit_price:104,price_risk:2,
    grossR:2,direction:"做多",valid:true};
const bars=[
    [0,117,124,115,120],
    [minute,102,112,96,101],
    [minute*2,101,106,99,105],
    [minute*3,105,106,98,102],
    [minute*4,102,110,94,104]
];
const market=new Map(bars.map(b=>[b[0],b]));
test("Opening a limit order is distinct from first touch; partial bars produce bounds",()=>{
    const e=excursion(trade,market);
    assert.equal(e.wait,1);
    assert.equal(e.mfe,3);
    assert.equal(e.mae,1);
    assert.equal(e.best,6);
    assert.equal(e.worst,3);
    assert.equal(e.gap,1);
    assert.equal(e.position,.75);
    assert.equal(e.peakTime,minute*2);
    assert.equal(e.bestPrice,106);
});
test("Short trades reverse favorable and adverse prices",()=>{
    const e=excursion({...trade,direction:"做空",grossR:-2},market);
    assert.equal(e.mfe,1);
    assert.equal(e.mae,3);
    assert.equal(e.gap,3);
    assert.equal(e.position,.25);
    assert.equal(e.bestPrice,98);
});
test("Missing minutes, price mismatches, and canceled orders do not get MFE",()=>{
    const gap=new Map(market);
    gap.delete(minute*2);
    assert.equal(excursion(trade,gap).mfe,undefined);
    assert.equal(excursion({...trade,exit_price:180},market).mfe,undefined);
    assert.equal(excursion({...trade,valid:false},market).mfe,undefined);
    const m=new Map(market);
    m.set(4*minute,[4*minute,101,102,98,100]);
    assert.equal(excursion(trade,m).match,"前一分钟");
});
test("Aggregated candles use only bars passed up to the replay cursor",()=>{
    for(const step of [5,15,60]){
        assert.deepEqual(group(bars.slice(0,3),step),[[0,117,124,96,105]]);
        assert.deepEqual(group(bars,step),[[0,117,124,94,104]]);
    }
    assert.deepEqual(group(bars,1),bars);
});
const row=(n,start,end,r)=>({id:String(n),start,end,r,net:2*r,risk:2,cost:.1,grossR:r+.1,day:"a",close:"a",tags:["X","Y"]});
const a=[row(1,0,10,-1),row(2,5,7,2),row(3,11,15,-3),row(4,16,18,1)];
test("Comparison uses average cost, honors sample threshold and distinguishes cross groups",()=>{
    const rows=a.map((x,i)=>({...x,symbol:i?"B":"A",cost:i?0.1:0.2,direction:i%2?"做多":"做空"}));
    assert.deepEqual(compareGroups(rows,"标的","",1,"avgCost").map(g=>g.name),["A","B"]);
    assert.deepEqual(compareGroups(rows,"标的","",2,"avgCost").map(g=>g.name),["B"]);
    assert.deepEqual(compareGroups(rows,"标的","交易方向",2,"n").map(g=>g.name),["B · 做多"]);
    assert.deepEqual(compareGroups(rows,"标的","交易方向",3,"avg"),[]);
});
test("Simulations cannot use future outcomes or outcomes from excluded orders",()=>{
    const tied=[row(1,0,10,-1),row(2,10,20,1),row(3,11,21,1)];
    assert.deepEqual(simulate(tied,{loss:1}).kept.map(x=>x.id),["1","2"]);
    assert.deepEqual(simulate(a,{streak:1,pause:1}).kept.map(x=>x.id),["1","2"]);
    assert.deepEqual(simulate(a,{loss:1}).kept.map(x=>x.id),["1","2","3"]);
    assert.equal(simulate(a,{cap:2}).skipped.length,2);
    assert.equal(simulate(a,{cost:0}).kept[0].r,-.9);
    assert.equal(a[0].r,-1);
});
test("Per-trade R is independent of position size and untimed trades stay off the curve",()=>{
    const win={...row(1,0,8,1.9916),net:19.916,cost:.0084,grossR:2};
    const loss={...row(2,1,9,-1),net:-100,cost:0,grossR:-1};
    const s=stats([loss,win]);
    assert.ok(Math.abs(s.r-.9916)<1e-10);
    assert.equal(s.avg,s.mid);
    assert.equal(s.cost,.0084);
    assert.ok(s.net<0);
    assert.equal(s.dd,1);
    const untimed=stats([{...win,end:null}]);
    assert.equal(untimed.r,win.r);
    assert.equal(untimed.dd,null);
    assert.equal(untimed.points.length,1);
});
test("An opening loss counts toward drawdown and tied close times use the order ID",()=>{
    const rows=[row(3,0,5,2),row(2,0,5,-1),row(1,0,5,-1)].map(x=>({...x,created_at:"2024-01-01T00:00Z"}));
    const path=stats(rows);
    assert.deepEqual(path.points.slice(1).map(p=>[p.x.id,p.dd]),[["1",1],["2",2],["3",0]]);
    assert.deepEqual(path.episodes,[{start:0,depth:2,low:2,recovered:3}]);
    assert.equal(stats([]).wr,null);
    assert.equal(stats([rows[0],row(4,0,6,0)]).pf,Infinity);
});
test("Repeated tags count once per group and missing labels are retained",()=>{
    const rows=[{...a[0],tags:["X","X","Y"],exc:{minutes:15}},{...a[1],tags:[]}];
    assert.deepEqual(split(rows,"标签","估算持仓分钟").map(g=>[g.name,g.n]),
        [["X · 15–30",1],["Y · 15–30",1],["无标签 · 缺失",1]]);
});
test("Drawdown uses close order and grouped tags overlap only across groups",()=>{
    const s=stats(a);
    assert.equal(s.dd,4);
    assert.equal(s.r,-1);
    assert.equal(s.episodes[0].start,1);
    assert.equal(s.episodes[0].low,3);
    assert.equal(split(a,"标签").length,2);
    assert.equal(split(a,"标签")[0].n,4);
});

test("Holding minutes use only matched trades with equal weights, including same-minute exits",()=>{
    const sample=[10,30,null].map((minutes,i)=>({...a[i],valid:true,risk:i?10:5,exc:{match:minutes!=null,minutes}}));
    const s=stats(sample);
    assert.equal(s.avgHold,20);
    assert.equal(s.midHold,20);
    assert.equal(s.sumHold,40);
    assert.equal(s.holdN,2);
    assert.equal(stats([{valid:true,r:0,exc:{match:true,minutes:0}}]).avgHold,0);
    assert.equal(stats([sample[2]]).avgHold,null);
});

test("Habit bars use the current trade's win rate and only earlier closed outcomes",()=>{
    const rows=[1,2,0,-1].map((r,i)=>({...row(i,i*10,i*10+5,r),status:r>0?"盈利":r<0?"亏损":"保本"}));
    simulate(rows,{},true);
    const afterWin=split(rows,"前笔结果").find(g=>g.name==="盈利");
    assert.deepEqual(afterWin.rows.map(x=>x.id),["1","2"]);
    assert.equal(afterWin.wr,.5);
    assert.equal(split(rows,"距前次平仓").find(g=>g.n===3).wr,1/3);
    assert.equal(split(rows,"当日第几笔").find(g=>g.name==="第 2 笔").wr,1);
});

test("Annual Sharpe aggregates realized P&L by day against opening balances, including idle days",()=>{
    const balances={"2021-02-09":1000,"2021-02-11":700};
    const rows=[{close:"2021-02-09",net:15},{close:"2021-02-09",net:-5},
        {close:"2021-02-11",net:14},{close:"",net:999}];
    // 1%, 0%, 2% have mean and sample standard deviation of 1%.
    const result=annualSharpe(rows,balances);
    assert.equal(result.days,3);
    assert.ok(Math.abs(result.value-Math.sqrt(365))<1e-10);
    assert.equal(annualSharpe(rows.slice(0,2),balances).value,null);
    assert.equal(annualSharpe(rows,{"2021-02-09":1000,"2021-02-11":0}).value,null);
    assert.equal(annualSharpe(rows,{}).value,null);
});

test("Annual Sharpe handles negative, flat and unavailable returns",()=>{
    const balances={"2021-01-31":1000,"2021-02-01":500};
    const rows=[{close:"2021-02-01",net:-5},{close:"2021-01-31",net:-10}];
    assert.equal(annualSharpe(rows,balances).value,null);
    assert.deepEqual(annualSharpe([],balances),{days:0,value:null});
    rows[0].net=0;
    assert.ok(Math.abs(annualSharpe(rows,balances).value+Math.sqrt(365/2))<1e-10);
});

test("Calendar direction rates count break-even trades and distinguish zero from no sample",()=>{
    const {calendarWinRate}=require("../studio/analytics.js");
    const rows=[{direction:"做多",r:2},{direction:"做多",r:0},{direction:"做空",r:-1}];
    assert.equal(calendarWinRate(rows,"做多"),.5);
    assert.equal(calendarWinRate(rows,"做空"),0);
    assert.equal(calendarWinRate(rows.slice(0,2),"做空"),null);
    assert.equal(calendarWinRate([],"做多"),null);
    assert.equal(calendarWinRate(rows),1/3);
});
test("Calendar percentage uses prior account close, even for filtered samples",()=>{
    const {calendarTotals}=require("../studio/analytics.js");
    const rows=[{close:"2025-02-01",net:10,r:2},{close:"2025-02-02",net:-20,r:-2}];
    const balances={"2025-02-01":"400","2025-02-02":"410"};
    const month=calendarTotals(rows,balances,"2025-02-01");
    assert.equal(month.rate,-2.5);
    assert.equal(month.r,0);
    assert.equal(calendarTotals(rows.slice(0,1),balances,"2025-02-01").rate,2.5);
    assert.equal(calendarTotals(rows,{"2025-02-01":"0"},"2025-02-01").rate,null);
});
