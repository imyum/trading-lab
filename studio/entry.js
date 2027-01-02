"use strict";

// Keep execution quality separate from which price the original plan reached first.
const EntrySamples = (() => {
    const buckets = {
        A:"A · 目标离场", B1:"B1 · 提前盈利", B2:"B2 · 提前保本", B3:"B3 · 提前亏损",
        HOLD:"到价续持", H0:"达标待核", SL:"先触止损", UNCERTAIN:"不确定", EXCLUDED:"未纳入"
    };
    const isB = x=>["B1","B2","B3"].includes(x.group);
    const signals = ["结构破坏","动量转向","反向穿越均线"];
    const amount = (rows,key,sign=1)=>rows.length ? rows.reduce((s,r)=>s+sign*Number(r[key]),0) : null;
    const measure = (rows,sign=1)=>({n:rows.length,r:amount(rows,"deltaR",sign),net:amount(rows,"deltaNet",sign)});
    function groups(rows) {
        const by = {};
        for(const k in buckets)by[k]=rows.filter(x=>x.group===k);
        by.all=rows;
        by.B=rows.filter(isB);
        by.TP=rows.filter(x=>x.first==="TP");
        by.loss=rows.filter(x=>x.first==="SL");
        by.known=rows.filter(x=>x.first);
        by.early=rows.filter(x=>x.early&&x.first);
        by.earlyLoss=by.early.filter(x=>x.earlyLoss);
        by.saved=by.early.filter(x=>x.saved);
        by.forgone=by.early.filter(x=>+x.deltaR<0);
        by.avoided=by.early.filter(x=>+x.deltaR>0);
        return by;
    }
    function overview(rows) {
        const g=groups(rows),n=g.known.length,tp=g.TP.length;
        return {n,tp,rate:n?tp/n:null,missed:measure(g.B3),saved:measure(g.saved),
            impact:measure(g.early),held:measure(g.HOLD)};
    }

    // Newcombe interval for a difference in proportions, using Wilson score limits.
    function limits(k,n) {
        const p=k/n,z=1.959964,base=1+z*z/n;
        const middle=(p+z*z/(2*n))/base, radius=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/base;
        return [middle-radius,middle+radius];
    }
    function compare(left,right,key) {
        const a=left.filter(x=>Array.isArray(x[key])), b=right.filter(x=>Array.isArray(x[key]));
        const keys=new Set(key==="signals"?signals:[...a,...b].flatMap(x=>x[key]));
        const list=Array.from(keys,label=>{
            const l=a.filter(x=>x[key].includes(label)), r=b.filter(x=>x[key].includes(label));
            const p=a.length?l.length/a.length:null,q=b.length?r.length/b.length:null;
            if(p==null||q==null)return {label,l,r,p,q,diff:null};
            const [lo,hi]=limits(l.length,a.length),[low,high]=limits(r.length,b.length);
            const diff=p-q;
            return {label,l,r,p,q,diff,low:diff-Math.hypot(p-lo,high-q),high:diff+Math.hypot(hi-p,q-low)};
        }).sort((x,y)=>Math.abs(y.diff)-Math.abs(x.diff)||y.l.length-x.l.length);
        return {a,b,list};
    }
    function pairedSignals(rows){
        const known=rows.filter(x=>Array.isArray(x.signals));
        return signals.map(label=>({label,yes:known.filter(x=>x.signals.includes(label)),
            no:known.filter(x=>!x.signals.includes(label))}));
    }
    return {groups,overview,buckets,amount,measure,compare,pairedSignals};
})();

globalThis.EntryUI = (() => {
    const {groups,buckets,amount,measure,compare}=EntrySamples;
    const names=["入场样本","特征对照","离场分析","策略拟合"];
    const unit=h=>h===168?"7 天":h+" 小时";
    const textR=n=>n==null?"—":num(+n," R");
    const value=v=>v==null?"—":num(+v);
    const points=n=>n==null?"—":(n>0?"+":"")+fmt(n*100,1);
    const request=(op,params={})=>api("entry-study",{op,hours:entryHours,...params});
    const current=()=>desktopTabs.context.entry??={pick:"all",page:1,feature:"A",order:"最近在前"};
    const records=new Map(),retried=new Map();
    let fetching=false,message="",navigation=0;
    let queued=Promise.resolve();
    function complete(params,valid=()=>true){
        // Serialize study requests with each other and wait for the normal wallet replay download.
        const run=queued.then(async()=>{
            while(syncing&&valid())await new Promise(resolve=>setTimeout(resolve,300));
            if(!valid())return;
            const result=await request("sync",params);
            if(result.changed){
                await refreshMarket();
                if(view==="entry"||view==="new")draw();
            }
            return result;
        });
        queued=run.catch(()=>{});
        return run;
    }
    const loaded=h=>{
        const c=records.get(h);
        return c?.orders===all ? c : null;
    };
    function invalidate(){
        records.clear();
        navigation++;
    }
    function scan(h){
        const cached=loaded(h);
        if(cached)return cached;
        const token={orders:all};
        records.set(h,token);
        token.done=request("scan",{hours:h}).then(data=>{
            const index=new Map(all.map(x=>[x.id,x]));
            token.rows=data.rows.filter(r=>index.has(r.id)).map(r=>({...r,x:index.get(r.id)}));
            token.needsSync=data.needsSync;
            token.warning=data.warning;
            token.summary=EntrySamples.overview(token.rows);
        }).catch(error=>{token.error=error.message;});
        return token;
    }
    function overview(){
        const cached=loaded(24);
        return cached?.summary??{error:cached?.error?"读取失败":"读取中…"};
    }
    function loadOverview(refresh){
        const data=scan(24);
        if(!data.summary&&!data.error)data.done.then(()=>{if(loaded(24)===data)refresh();});
    }

    async function sync(hours){
        if(fetching||syncing)return;
        fetching=true;
        retried.set(hours,Date.now());message="";
        if(view==="entry")draw();
        try{
            const result=await complete({hours});
            message=result.errors.length?"行情未补全 · "+result.errors[0]:"已检查所需分钟线";
            if(!result.changed)records.delete(hours);
        }catch(e){message=e.message;}
        finally{
            fetching=false;
            if(view==="entry")draw();
            else if(view==="new")desktopTabs.showHome();
        }
    }
    function autoSync(data){
        if(!data.needsSync||fetching||syncing||Date.now()-(retried.get(entryHours)||0)<60000)return;
        const h=entryHours;
        queueMicrotask(()=>{
            if(view==="entry"&&entryHours===h&&loaded(h)===data)void sync(h);
        });
    }
    async function openOrder(x,orders,focus){
        const id=++navigation,source=desktopTabs.context,opened=panel.open,old=panel.firstElementChild;
        const active=()=>navigation===id&&view==="entry"&&desktopTabs.context===source&&
            panel.open===opened&&old===panel.firstElementChild;
        const data=await request("chart",{order:x.id});
        if(!active())return;
        if(data.revision&&data.revision!==x.updated_at){
            toast("订单有更新，已刷新。请重新选择。");await load();return;
        }
        if(!data.bars.length)return detail(x,orders);
        const outcome=data.outcome;
        data.focus=focus==="touch"?(outcome.touch??outcome.ambiguousAt):outcome.exit;
        data.open=openOrder;
        detail(x,orders,data);
    }
    function drill(label,rows){
        const state=current();
        state.subset={label,ids:new Set(rows.map(r=>r.id))};
        state.page=1;
        draw();
        $("#entry-orders")?.scrollIntoView({block:"start"});
    }
    function jump(group){
        const s=current();
        entrySection=names[0];s.subset=null;s.pick=group;s.page=1;draw();
        $("#entry-orders")?.scrollIntoView({block:"start"});
    }
    function pickSection(v){
        entrySection=v;
        const s=current();
        s.subset=null;s.page=1;draw();
    }
    function badge(item){
        const key=item.group;
        const label=key==="HOLD"?("续持 · "+item.holdResult):buckets[key];
        const tone=key==="UNCERTAIN"||key==="EXCLUDED"?"":item.first==="SL"?"neg":"pos";
        return pill(label,tone);
    }
    function itemDetails(r){
        const reasons=r.decisions||[];
        const signal=r.signals==null?"缺离场前行情":r.signals.join(" · ")||"未出现所测信号";
        const note=reasons.length ? reasons.map(d=>'<div class="entry-note">'+
            pill(d.source)+"　"+esc(d.stage)+"　"+local(d.time)+"　"+
            esc([d.reason,d.condition,d.invalid].filter(Boolean).join(" · ")||"原因未填写")+"</div>").join("") :
            '<small>'+(r.decisionsUnavailable?"离场记录读取失败":"未记录主动离场原因")+'</small>';
        return '<details class="entry-detail"><summary>'+esc(r.reason)+'</summary><div>'+
            '<small>估算成交 '+local(r.fill)+'　离场匹配 '+local(r.exit)+'</small>'+
            (r.missingAt!=null?'<small>分钟线缺口 '+local(r.missingAt)+'</small>':"")+
            '<small>离场前　'+esc(signal)+'</small>'+note+
            (r.x.note?'<div class="entry-note">复盘笔记　'+esc(r.x.note)+'</div>':"")+
            '</div></details>';
    }
    function orderList(label,rows,{clear=false}={}){
        const s=current(),size=24;
        const sortBy=s.order==="差额最大"?(a,b)=>(b.deltaR==null?-1:Math.abs(b.deltaR))-(a.deltaR==null?-1:Math.abs(a.deltaR)):
            (a,b)=>(b.start??-Infinity)-(a.start??-Infinity);
        const ordered=rows.slice().sort(sortBy),orders=ordered.map(r=>r.x);
        const pages=Math.max(1,Math.ceil(rows.length/size));
        s.page=Math.max(1,Math.min(s.page,pages));
        const from=(s.page-1)*size;
        const lines=ordered.slice(from,from+size).map(r=>{
            const x=r.x,side=directionClass(x.direction);
            const order=btn("#"+x.serial+"　"+esc(x.symbol),()=>openOrder(x,orders),"flat entry-order");
            const touch=r.touch??r.ambiguousAt;
            const touchText=touch!=null?btn(local(touch).slice(5),()=>openOrder(x,orders,"touch"),"flat entry-touch"):"—";
            const result=v=>v==null?"—":fmt(+v);
            return tr([
                order+'<small class="entry-sub">'+stamp(x.openText)+'　<span class="'+side+'">'+esc(x.direction)+'</span></small>',
                badge(r)+itemDetails(r),
                (r.first?pill(r.first==="TP"?"止盈":"止损",r.first==="TP"?"pos":"neg"):"")+touchText,
                value(r.actualR)+(r.actualNet==null?"":'<small class="entry-sub">'+sign(+r.actualNet)+' U</small>'),
                value(r.plannedR)+(r.plannedNet==null?"":'<small class="entry-sub">'+sign(+r.plannedNet)+' U</small>'),
                value(r.deltaR)+'<small class="entry-sub">'+(r.deltaNet==null?"":sign(+r.deltaNet)+" U")+'</small>',
                result(r.mfe)+" / "+result(r.mae),result(r.giveback),duration(r.minutes)
            ]);
        }).join("");
        const flip=i=>{s.page=i;draw();$("#entry-orders")?.scrollIntoView({block:"start"});};
        const footer=pages>1?grid("row entry-pagination",s.page>1?btn("上一页",()=>flip(s.page-1),"flat"):"",
            '<small>'+s.page+" / "+pages+'</small>',s.page<pages?btn("下一页",()=>flip(s.page+1),"flat"):""):"";
        const sort=segments(["最近在前","差额最大"],s.order,v=>{s.order=v;s.page=1;draw();});
        const controls=grid("row",sort,clear?btn("取消下钻",()=>{s.subset=null;s.page=1;draw();},"flat","close"):"");
        return '<div id="entry-orders">'+card(esc(label)+'　<small>'+rows.length+' 笔</small>',
            (lines?table(["订单 / 挂单","分类 / 依据","首触分钟","实际 R","计划 R","差额 R","浮盈 / 浮亏 R","回吐 R","持仓"],lines):empty("本组暂无订单"))+
            footer+methodNote("核对订单与差额","点击订单查看实际离场，点击首触时间回放触价分钟。展开分类下的依据可核对离场信号、决策和缺失原因。净差额 = 实际 − 初始计划。浮盈、浮亏和回吐按成交价、离场价和期间完整分钟估算，未扣费。"),controls)+'</div>';
    }
    function orderSubset(rows){
        const sub=current().subset;
        return sub?orderList(sub.label,rows.filter(r=>sub.ids.has(r.id)),{clear:true}):"";
    }
    function samples(rows,g){
        const s=current(),count=g.known.length,rate=ratio(g.TP.length,count);
        const unknown=g.UNCERTAIN.filter(r=>r.first).length;
        const stats=kpis(tile("先触止盈率",pct(rate),g.TP.length+" / "+count+" 笔可判定",()=>jump("TP")),
            tile("提前离场后达标",g.B.length+' 笔',"B1 "+g.B1.length+"　B2 "+g.B2.length+"　B3 "+g.B3.length,()=>jump("B")),
            tile("提前认亏后达标",g.B3.length+" 笔","B3 · 机会差额 "+textR(measure(g.B3).r),()=>jump("B3")),
            tile("顺序待核",g.UNCERTAIN.length+" 笔",g.EXCLUDED.length+" 笔未纳入 · 查看原因",()=>jump("UNCERTAIN")));
        const bar=(label,items,tone,denominator=rows.length)=>{
            const share=ratio(items.length,denominator);
            return '<button type="button" class="entry-bar" '+act(()=>drill(label,items))+'>'+
                '<span>'+esc(label)+'</span><span class="bar"><i class="'+tone+'" style="width:'+((share||0)*100)+'%"></i></span>'+
                '<strong>'+items.length+' 笔</strong><small>'+pct(share)+'</small></button>';
        };
        const first=card("初始计划首触",bar("先触止盈",g.TP,"pos",count)+bar("先触止损",g.loss,"neg",count)+
            bar("到价续持",g.HOLD,"",g.TP.length)+
            '<p>达标含按目标离场、提前离场后达标、到价续持和达标待核。'+
            (unknown?"有 "+unknown+" 笔首触已知，离场先后仍待核。":"")+'</p>'+
            methodNote("首触判定与分母","从估算成交起逐根检查，离场后最多追踪 "+unit(entryHours)+"。先触止盈率只计首触已知的订单，续持占达标单的比例。仅在开盘价或价格路径可确定时采用同分钟先后，遇缺线、边界不清或未触即单列。"));
        const sides=card("提前离场后达标",bar("B1 · 盈利",g.B1,"pos",g.B.length)+
            bar("B2 · 保本",g.B2,"",g.B.length)+bar("B3 · 亏损",g.B3,"neg",g.B.length)+
            '<p>按实际净 R 分组，−0.05R 至 +0.05R 含边界计为保本。</p>'+
            methodNote("研究分类与执行评级","A 为首次到达止盈并在目标价离场。B 须在首次到达止盈之前已退出，期间未触及初始止损。订单中的手填执行评级独立保留。"),
            btn("离场分析",()=>pickSection("离场分析"),"flat","arrow"));
        const filters={all:"全部",TP:"全部达标",A:"A",B:"全部 B",B1:"B1",B2:"B2",B3:"B3",HOLD:"到价续持",loss:"先触止损",UNCERTAIN:"不确定",EXCLUDED:"未纳入"};
        if(g.H0.length)filters.H0="达标待核";
        if(!Object.hasOwn(filters,s.pick))s.pick="all";
        const chips=Object.entries(filters).map(([k,name])=>'<button type="button" data-entry-group="'+k+'" '+
            act(()=>{s.pick=k;s.subset=null;s.page=1;draw();})+' class="chip'+(!s.subset&&k===s.pick?' active':'')+
            '" aria-pressed="'+(!s.subset&&k===s.pick)+'">'+name+'　'+g[k].length+'</button>').join("");
        const reasons=groupReasons([...g.UNCERTAIN,...g.EXCLUDED]);
        return stats+grid("duo",first,sides)+
            (reasons?'<details class="entry-reasons"><summary>待核与未纳入原因　'+(g.UNCERTAIN.length+g.EXCLUDED.length)+' 笔</summary>'+reasons+'</details>':"")+
            grid("row entry-chips",chips)+(orderSubset(rows)||orderList(filters[s.pick]+"订单",g[s.pick]));
    }
    function groupReasons(rows){
        const groups=new Map();
        for(const r of rows){
            if(!groups.has(r.reason))groups.set(r.reason,[]);
            groups.get(r.reason).push(r);
        }
        return [...groups].map(([label,group])=>btn(esc(label)+"　"+group.length,()=>drill(label,group),"chip")).join("");
    }
    function compareTable(left,right,key,a,b){
        const results=compare(left,right,key);
        const coverage=a+" "+results.a.length+"/"+left.length+" 笔　·　"+b+" "+results.b.length+"/"+right.length+" 笔";
        const cell=(label,items,rate,n)=>'<button type="button" class="entry-frequency" '+
            act(()=>drill(label,items))+'><span class="bar"><i style="width:'+((rate||0)*100)+'%"></i></span>'+
            '<strong>'+pct(rate)+'</strong><small>'+items.length+'/'+n+'</small></button>';
        const body=results.list.map(({label,l,r,p,q,diff,low,high})=>{
            const pieces=label.split(" · ");
            const title=pieces.length>1?pill(pieces[0])+"　"+esc(pieces.slice(1).join(" · ")):esc(label);
            const strong=low>0||high<0;
            const interval=low==null?"—":points(low)+" 至 "+points(high);
            return tr(['<span class="entry-condition">'+title+'</span>',
                cell(a+" · "+label,l,p,results.a.length),cell(b+" · "+label,r,q,results.b.length),
                '<strong class="'+(strong?color(diff):"")+'">'+points(diff)+'</strong>',
                '<small>'+interval+'</small>']);
        }).join("");
        return '<div class="entry-comparison"><small>'+esc(coverage)+' · 有连续行情 / 全组</small>'+
            (body?table(["盘面条件",esc(a),esc(b),"差值（百分点）","区间（百分点）"],body):
              empty("暂无满足条件的连续盘面"))+'</div>'+
            methodNote("差异怎么读","左组出现比例减右组出现比例，按绝对差值排序。点击比例查看该组命中订单。区间用两组 Wilson 区间估算 95% 比例差，未校正重复比较和订单相关性。区间跨零、样本少或同日交易密集时尤其需要谨慎。");
    }
    function similarities(rows,g){
        const s=current(),options={"A 类":"A","B 类":"B","B3 专项":"B3","到价续持":"HOLD","全部达标":"TP"};
        const name=Object.keys(options).find(k=>options[k]===s.feature)||"A 类";
        const left=g[options[name]],right=g.SL;
        return card("挂单前特征",compareTable(left,right,"features",name,"先触止损")+
            methodNote("特征范围","按订单方向对齐多空，只使用挂单分钟之前已收盘的 5、15、60、240 分钟滚动窗口。顺向指有利于订单方向，逆向相反。挂单位置用原入场价与当时盘面比较，仅供复盘。仅用明确分类的先止损作对照。复盘筛选和后验标签不会带入策略拟合。"),
            segments(Object.keys(options),name,v=>{s.feature=options[v];s.subset=null;s.page=1;draw();}))+orderSubset(rows);
    }
    function comparisonLine(label,group){
        const sums=measure(group);
        return tr([btn(esc(label),()=>drill(label,group),"flat entry-link"),group.length,value(amount(group,"actualR")),
            value(amount(group,"plannedR")),value(sums.r),value(sums.net)]);
    }
    function signalImpact(rows){
        const cell=(label,items)=>{
            const m=measure(items);
            const n=btn(m.n+" 笔",()=>drill(label,items),"flat entry-link");
            return [n,value(m.r),value(m.net),m.n?value(m.r/m.n):"—"];
        };
        const lines=EntrySamples.pairedSignals(rows).map(({label,yes,no})=>
            tr([esc(label),...cell(label+" · 出现",yes),...cell(label+" · 未出现",no)])).join("");
        const n=rows.filter(r=>r.signals).length;
        return card("提前认亏的管理差额",table(["离场信号","出现","差额 R","差额 U","单笔 R","未出现","差额 R","差额 U","单笔 R"],lines)+
            '<p>共 '+rows.length+' 笔提前认亏，'+n+' 笔可检查信号。同笔可出现多种信号，行间不可相加。点击笔数复核订单。</p>'+
            methodNote("管理差额的范围","包含所有实际净 R 低于 −0.05 且在可判定首触之前离场的订单。差额为实际减计划，正值代表本次离场改善了结果。按信号出现与否比较单笔平均差额，不能推断因果或据此预知下一笔。"));
    }
    function exits(rows,g){
        const stats=(arr,key)=>mean(arr.filter(r=>r[key]!=null),r=>Number(r[key]));
        const groups=[["B3 · 认亏后达标",g.B3],["避免更大亏损",g.saved],["全部提前认亏",g.earlyLoss]];
        const subset=[...g.B3,...g.saved], manual=subset.filter(r=>r.decisions.some(d=>d.stage==="主动离场"&&
            d.source==="当时记录"&&d.time>=r.fill&&d.time<=r.x.end));
        const diff=measure(g.early);
        const top=kpis(tile("提前离场净影响",textR(diff.r),diff.net==null?"暂无可比样本":sign(diff.net)+" U · "+diff.n+" 笔",()=>drill("提前离场",g.early)),
            tile("减少损失 / 增加收益",textR(measure(g.avoided).r),g.avoided.length+" 笔 · 实际优于计划",()=>drill("实际优于计划",g.avoided)),
            tile("少赚 / 多亏",textR(measure(g.forgone).r),g.forgone.length+" 笔 · 实际低于计划",()=>drill("实际低于计划",g.forgone)),
            tile("到价续持净影响",textR(measure(g.HOLD).r),g.HOLD.length+" 笔 · 另计",()=>drill("到价续持",g.HOLD)));
        const outcome=(title,items)=>card(title,table(["样本","笔数","实际 R","计划 R","差额 R","差额 U"],
            items.map(([key,arr])=>comparisonLine(key,arr)).join("")));
        const held=["多赚","回吐","持平"].map(v=>[v,g.HOLD.filter(r=>r.holdResult===v)]);
        const aggregate=[["改善结果",g.avoided],["低于计划",g.forgone],["全部提前离场",g.early]];
        const b=[["B1 · 提前盈利",g.B1],["B2 · 提前保本",g.B2],["B3 · 提前亏损",g.B3]];
        const signalCard=card("提前认亏前的信号",
            compareTable(g.B3,g.saved,"signals","B3","确实少亏")+
            '<p>两组共 '+subset.length+' 笔，'+(subset.some(r=>r.decisionsUnavailable)?"当时记录无法核实":"有当时主动离场记录 "+manual.length+" 笔")+'。盘面信号不能证明主动止损的动机。</p>'+
            methodNote("信号与对照","两组均要求实际净 R 低于 −0.05，且明确早于首次触价离场。B3 后续先到止盈，少亏组后续先到止损且实际亏损更小。取离场前连续 21 根已收盘分钟线，检查逆向跌破或升破前 5 分钟极值、3 分钟动量转为逆向、逆向穿越 20 分钟均线。"),
            btn("当时记录　"+manual.length,()=>drill("当时主动离场记录",manual),"flat","arrow"));
        const management=card("持仓与回吐",table(["样本","有效 / 全组","平均浮盈 R","平均浮亏 R","平均回吐 R","平均持仓"],
            [["全部有效",rows.filter(r=>r.x.valid)],["A · 目标离场",g.A],...b,["先触止损",g.loss],...groups.slice(1),["全部提前离场",g.early],["到价续持",g.HOLD]].map(([name,arr])=>
                tr([btn(name,()=>drill(name,arr),"flat entry-link"),arr.filter(r=>r.mfe!=null).length+" / "+arr.length,
                    fmt(stats(arr,"mfe")),fmt(stats(arr,"mae")),fmt(stats(arr,"giveback")),duration(stats(arr,"minutes"))])).join(""))+
            methodNote("费用与持仓口径","实际净 R 减原计划净 R 为管理差额，按原单仓位、费率和滑点计算。止盈按目标价，跳空穿过止损按开盘价。浮盈、浮亏、回吐为未扣费的保守估算。缺线或离场价不匹配的订单不计入持仓均值。"));
        return top+grid("duo entry-outcomes",outcome("提前认亏对照",groups),outcome("到价续持",held))+
            orderSubset(rows)+signalCard+signalImpact(g.earlyLoss)+
            grid("duo entry-outcomes",outcome("全部提前离场",aggregate),outcome("提前离场后达标",b))+management;
    }

    function show(active){
        const state=current(),h=entryHours,fit=entrySection==="策略拟合";
        const controls=fit?"":(active?btn("清除筛选",()=>{filters={};state.subset=null;draw();},"flat"):"")+
            btn("筛选"+(active?" · "+filtered.length:""),filterPanel,active?"emphasis":"","filter")+
            btn(fetching||syncing?"同步中…":"补齐行情",()=>sync(h),"","sync").replace("<button",fetching||syncing?"<button disabled":"<button");
        pageHeading(nav.entry,(fit?"独立于复盘筛选":filtered.length+" 笔记录 · "+valid.length+" 笔有效交易")+" · "+db.settings.time_zone,controls);
        const header=grid("between entry-tabs",segments(names,entrySection,pickSection),
            grid("row",'<small>离场后追踪</small>',segments(["4 小时","24 小时","72 小时","7 天"],unit(h),v=>{
                entryHours=[4,24,72,168].find(n=>unit(n)===v);
                Object.assign(state,{subset:null,page:1,report:null});message="";draw();
            })));
        const status=!fit&&(message||fetching)?'<small role="status" class="entry-message">'+esc(fetching?"正在补齐必要的分钟线…":message)+'</small>':"";
        const render=html=>{page.innerHTML=grid("grid entry-study",header,status,html);};
        if(fit){
            render(EntryReports.show(state,{openOrder}));
            EntryReports.bind();
            return;
        }
        const data=scan(h);
        if(data.error){
            render(card("读取入场样本",'<p>'+esc(data.error)+'</p>',btn("重试",()=>{records.delete(h);draw();})));
            return;
        }
        if(!data.rows){
            render(empty("正在核对初始计划与分钟线…"));
            const target=page.firstElementChild;
            data.done.then(()=>{
                if(!target.isConnected||loaded(h)!==data)return;
                const y=desktopTabs.scrollTop;
                draw();if(y&&scrollY===0)window.scrollTo(0,y);
            });
            return;
        }
        autoSync(data);
        const ids=new Set(filtered.map(x=>x.id));
        const rows=data.rows.filter(r=>ids.has(r.id));
        if(!rows.length){render(empty(active?"当前筛选没有订单。":"尚无订单，请先在订单管理中录入。"));return;}
        const signature=JSON.stringify(filters);
        if(state.filters!==signature){
            if(state.filters!=null){state.page=1;state.subset=null;}
            state.filters=signature;
        }
        const g=groups(rows);
        render((data.warning?'<p class="entry-warning">'+esc(data.warning)+'</p>':"")+
            (entrySection===names[0]?samples(rows,g):entrySection===names[1]?similarities(rows,g):exits(rows,g)));
    }
    return {show,overview,loadOverview,invalidate,complete};
})();
if(typeof module!=="undefined")module.exports=EntrySamples;
