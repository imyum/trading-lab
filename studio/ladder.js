"use strict";

// Keep only display state on this tab. Stage numbers are for reading, never
// for restoring an expansion after a correction has moved a boundary.
function ladderState(){
    return desktopTabs.context.ladder??={section:"时间轴",open:new Set()};
}

function ladderTime(stamp){
    return stamp?local(Date.parse(stamp)):"首笔结算前";
}

function ladderElapsed(stage){
    if(stage.timeIssue)return {unknownStart:"起点未知",reordered:"结算倒序",noTrades:"暂无结算"}[stage.timeIssue];
    if(stage.durationMs==null)return "—";
    const seconds=Math.floor(stage.durationMs/1000),minutes=Math.floor(seconds/60);
    const days=Math.floor(minutes/1440),hours=Math.floor(minutes/60)%24;
    if(minutes<1)return seconds+" 秒";
    return [(days?days+" 天":""),(hours?hours+" 小时":""),(minutes%60?minutes%60+" 分":"")].filter(Boolean).join(" ");
}

function ladderVersions(versions){
    return versions.length?versions.map(v=>"V"+esc(v)).join("、"):"—";
}

function ladderReason(stage){
    const {reason,nextTier}=stage;
    if(reason==="current")return "进行中";
    if(reason==="rules")return "规则切换"+(stage.tier===nextTier?"":" → "+nextTier+" 档");
    const labels={promotion:"交易晋级",demotion:"交易回退",deposit:"充值升档",withdraw:"出金降档"};
    return labels[reason]+" → "+nextTier+" 档";
}

function ladderChart(history,state){
    const {stages,summary,trades}=history,current=stages.at(-1);
    const min=history.tiers[0].tier,range=history.tiers.at(-1).tier-min;
    const y=tier=>range?88-76*(tier-min)/range:50;
    const intervals=Math.min(4,range);
    const ticks=range?Array.from({length:intervals+1},(_,i)=>min+Math.round(range*i/intervals)):[min];
    const axis=ticks.map(n=>'<small style="top:'+y(n)+'%">'+n+' 档</small>').join("");
    const guides=ticks.map(n=>'<i style="top:'+y(n)+'%"></i>').join("");
    const points=stages.map(s=>{
        const start=y(s.tier),end=y(s.nextTier||s.tier);
        const tone=s.reason==="promotion"?"pos":s.reason==="demotion"?"neg":"";
        const hint="第 "+s.number+" 段 · "+tierName(s.tier)+" · V"+s.version+"\n"+
            (s.source==="opening"?"期初":ladderTime(s.startTime))+" 进入\n"+s.count+" 笔 · "+sign(+s.r)+" R · "+ladderReason(s);
        return '<button type="button" class="ladder-point '+tone+'" data-stage="'+s.number+'" '+
            'aria-pressed="'+(s.key===state.selected)+'" aria-label="'+esc(hint)+'" data-point="'+esc(hint)+'" '+
            'style="--level:'+start+'%;--bridge:'+Math.min(start,end)+'%;--jump:'+Math.abs(start-end)+'%">'+
            '<i class="ladder-fill"></i><i class="ladder-run"></i>'+
            (start===end?"":'<i class="ladder-join"></i>')+'<i class="ladder-node"></i>'+
            '<small>'+(s.reason==="current"?"当前":"#"+s.number)+'</small></button>';
    }).join("");
    const plot='<div class="ladder-plot"><div class="ladder-axis">'+axis+'</div>'+
        '<div class="ladder-track"><div class="ladder-steps" style="--stages:'+stages.length+'">'+
        guides+points+'</div></div></div>';
    const target=summary.remaining==null?"已到最高档":+summary.remaining===0?"余额已达下一档升档线":
        "距下一档 "+(+summary.remaining<.005?"不足 0.01 U":units(summary.remaining));
    const info='<div class="ladder-now"><small>当前档位 · V'+current.version+'</small>'+
        '<strong>'+tierName(current.tier)+'</strong><span>单笔风险 '+units(current.risk)+'</span>'+
        '<span>余额 '+units(current.balanceAfter)+'</span><small>'+target+'</small></div>';
    const counts='<div class="row ladder-counts">'+pill("↑ 交易晋级 "+summary.promotions+" 次",summary.promotions?"pos":"")+
        pill("↓ 交易回退 "+summary.demotions+" 次",summary.demotions?"neg":"")+
        '<small>换档实线为交易，虚线为资金或规则变更</small></div>';
    const note=methodNote("结算顺序与统计口径",
        "图中从左到右按进入先后等距排列，可点选各段。资金和规则操作封存此前批次，批内按平仓时间结算。"+
        "触发交易归原档，每笔最多升降一档。风险以订单锁定值为准，缺少开单档位时保留未知。"+
        "保本计入胜率分母，最大回撤按段内累计净 R 的峰谷计算。耗时从进入边界算到段末，进行中算到最近一次结算。"+
        "不使用电脑操作时间。起点未知、段内结算倒序或无结算时不计算耗时。");
    return card('档位轨迹　<small>'+stages.length+' 段 · '+trades.length+' 笔结算</small>',
        grid("ladder-graph",info,plot)+note,counts);
}

function ladderMetric(name,value){
    return '<span class="ladder-metric"><small>'+name+'</small><b>'+value+'</b></span>';
}

function ladderStage(s,state,sameTier){
    const open=state.open.has(s.key);
    const tag=s.reason==="current"?"emphasis":s.reason==="promotion"?"pos":s.reason==="demotion"?"neg":"";
    const start=s.source==="opening"?"期初":ladderTime(s.startTime);
    const stop=s.reason==="current"?"当前":ladderTime(s.endTime);
    const title='<span class="row ladder-title"><strong>'+tierName(s.tier)+'</strong>'+pill(ladderReason(s),tag)+
        '<small>V'+s.version+' · 风险 '+units(s.risk)+'</small>'+
        '<small>'+(s.target==null?"最高档":"升档线 "+units(s.target))+'</small>'+
        '<small>'+(s.floor==null?"最低档":"降档线 "+units(s.floor))+'</small></span>';
    const period='<span class="row ladder-period"><small>'+start+' 进入 → '+stop+'</small>'+
        (sameTier?'<small>同档资金 '+sameTier+' 笔 · '+sign(+s.cash)+' U</small>':"")+'</span>';
    const metrics='<span class="ladder-metrics">'+
        ladderMetric("起止余额 · U",fmt(+s.balanceBefore)+" → "+fmt(+s.balanceAfter))+
        ladderMetric("净收益 · U",num(+s.net))+ladderMetric("累计净 R",num(+s.r))+
        ladderMetric("胜率",winRate(s.winRate==null?null:+s.winRate))+
        ladderMetric("最大回撤 · R",s.maxDrawdown==null?"—":adverse(+s.maxDrawdown))+
        ladderMetric(s.reason==="current"?"耗时 · 至最近结算":"耗时",ladderElapsed(s))+'</span>';
    return '<section class="ladder-stage" data-stage="'+s.number+'" data-selected="'+(state.selected===s.key)+'">'+
        '<button type="button" class="ladder-toggle" aria-expanded="'+open+'" aria-controls="ladder-body-'+s.number+'">'+
        '<span class="between">'+title+'<span class="ladder-expander">'+s.count+' 笔结算 '+icon("down")+'</span></span>'+
        period+metrics+'</button><div id="ladder-body-'+s.number+'" class="ladder-body"'+(open?"":" hidden")+'></div></section>';
}

function ladderEvent(e){
    const rules=e.kind==="rules",kind=rules?"规则切换":cashTypes[e.kind];
    const transition=rules?"V"+e.beforeVersion+" → V"+e.afterVersion:sign(+e.amount)+" U";
    const tiers=e.beforeTier===e.afterTier?tierName(e.beforeTier):e.beforeTier+" → "+e.afterTier+" 档";
    const change=rules?"风险 "+fmt(+e.beforeRisk)+" → "+units(e.afterRisk):
        "余额 "+fmt(+e.balanceBefore)+" → "+units(e.balanceAfter);
    return '<div class="ladder-event">'+pill(kind)+'<strong>'+transition+'</strong><span>'+tiers+'</span>'+
        '<small>'+change+'</small><small>'+(e.time?ladderTime(e.time)+" 结算后":"首笔结算前")+'</small>'+
        (e.note?'<span class="ladder-note">'+esc(e.note)+'</span>':"")+'</div>';
}

function ladderOrder(t,x,stage){
    const trigger=t.id===stage.trigger;
    const issued=t.issuedTier==null?"档位未知":t.issuedTier+" 档";
    const version=t.issuedVersion==null?"版本未知":"V"+t.issuedVersion;
    const heading='<span class="row"><strong>#'+x.serial+'　'+esc(x.symbol)+'</strong>'+
        pill(x.direction,directionClass(x.direction))+
        (trigger?pill("触发"+(stage.reason==="promotion"?"晋级":"回退"),stage.reason==="promotion"?"pos":"neg"):"")+
        (t.crossedLines>1?pill("跨 "+t.crossedLines+" 条线","emphasis"):"")+'</span>';
    const triggerClass=trigger?" ladder-trigger "+(stage.reason==="promotion"?"ladder-up":"ladder-down"):"";
    return '<button type="button" class="ladder-order'+triggerClass+'" data-order="'+esc(t.id)+'">'+
        '<span class="ladder-order-title">'+heading+'<small>'+ladderTime(t.time)+" · 流水 "+t.sequence+" · 第 "+t.batch+' 批</small></span>'+
        ladderMetric("开单 · "+esc(issued)+" / "+esc(version),units(t.risk))+
        ladderMetric("结算档位 · V"+t.version,t.beforeTier+" → "+t.afterTier+" 档")+
        ladderMetric("结算前后 · U",fmt(+t.balanceBefore)+" → "+fmt(+t.balanceAfter))+
        ladderMetric("净收益 · U",num(+t.net))+ladderMetric("净 R",num(+t.r))+icon("arrow")+'</button>';
}

function ladderSummary(h,section){
    if(section==="资金与规则"){
        const events=ladderReverse?h.events:[...h.events].reverse();
        return card("非交易变更　<small>"+events.length+" 次</small>",events.length?
            grid("ladder-changes",events.map(ladderEvent).join("")):empty("暂无资金或规则变更"));
    }
    const byTier=section==="逐档汇总";
    const labels=byTier?["档位","结算规则","进入","分段","交易晋级","交易回退","平均晋级笔数"]:
        ["锁定风险 · U","开单规则","结算规则","开单版本未知"];
    const samples=byTier?h.tiers:h.risks;
    const body=samples.map(g=>{
        const fields=byTier?[tierName(g.tier),ladderVersions(g.versions),g.entries,g.stages,
            metricText(g.promotions,g.promotions),metricText(-g.demotions,g.demotions),
            g.averagePromotionTrades==null?"—":fmt(+g.averagePromotionTrades,1)]:
            [fmt(+g.risk),ladderVersions(g.issuedVersions),ladderVersions(g.versions),g.unknown+" 笔"];
        return tr([...fields,g.count,winRate(g.winRate==null?null:+g.winRate),num(+g.net),num(+g.r),
            g.averageR==null?"—":num(+g.averageR),g.maxDrawdown==null?"—":adverse(+g.maxDrawdown)]);
    }).join("");
    const content=body?table([...labels,"结算笔数","胜率","净收益 · U","累计净 R","平均净 R","最大回撤 · R"],body):empty("暂无已结算订单");
    const note=byTier?"仅列实际进入的档位。期初和换档计入进入次数，同档切换规则另起一段。平均晋级笔数只取交易晋级样本，包含同次进入后跨版本的全部结算。":
        "按每笔开单时锁定的实际风险金额分组。未保存开单版本的交易仍计入该金额的样本。";
    return card((byTier?"结算档位":"开单风险")+"　<small>"+h.trades.length+" 笔结算</small>",content+"<p>"+note+"</p>");
}

function ladderTimeline(h,state){
    const same=new Map(),changes=new Map();
    for(const e of h.events){
        if(e.stage===e.toStage)same.set(e.stage,(same.get(e.stage)||0)+1);
        else changes.set(e.stage,e);
    }
    const blocks=[];
    for(const s of h.stages){
        blocks.push(ladderStage(s,state,same.get(s.number)));
        if(changes.has(s.number))blocks.push(ladderEvent(changes.get(s.number)));
    }
    if(!ladderReverse)blocks.reverse();
    return grid("ladder-timeline",blocks.join(""));
}

function ladderPage(){
    const h=db.wallet.history;
    if(!h?.stages?.length)return card("阶梯履历",empty("暂未读取到钱包履历"),btn("重新读取",()=>load(),"","sync"));
    const state=ladderState(),keys=new Set(h.stages.map(s=>s.key));
    for(const key of state.open)if(!keys.has(key))state.open.delete(key);
    if(!keys.has(state.selected))state.selected=h.stages.at(-1).key;
    const timeline=state.section==="时间轴";
    const sections=segments(["时间轴","逐档汇总","锁定风险","资金与规则"],state.section,value=>{
        state.section=value;
        draw();
        $(".ladder-controls .segments .active").focus({preventScroll:true});
    });
    const sort=segments(["最近在前","最早在前"],ladderReverse?"最早在前":"最近在前",value=>{
        ladderReverse=value==="最早在前";
        draw();
        $(".ladder-controls .row .segments .active").focus({preventScroll:true});
        desktopTabs.flush();
    });
    const controls=grid("between ladder-controls",sections,grid("row",
        timeline?'<button type="button" class="flat ladder-collapse"'+(state.open.size?"":" hidden")+'>全部收起</button>':"",
        timeline||state.section==="资金与规则"?sort:""));
    const status=!h.trades.length?"暂无交易结算。成交后需有可核算的盈亏和平仓时间，才能进入履历。":
        all.length>h.trades.length?(all.length-h.trades.length)+" 笔未结算，未计入履历。":"";
    return grid("grid ladder-history",ladderChart(h,state),controls,status?"<p>"+status+"</p>":"",
        timeline?ladderTimeline(h,state):ladderSummary(h,state.section));
}

function bindLadder(){
    const root=$(".ladder-history");
    if(!root)return;
    const state=ladderState(),history=db.wallet.history;
    const track=root.querySelector(".ladder-track"),collapse=root.querySelector(".ladder-collapse");
    const byId=new Map(all.map(x=>[x.id,x]));
    const transfers=groups(history.events.filter(e=>e.stage===e.toStage),e=>e.stage);
    const stages=root.querySelectorAll(".ladder-stage");
    const points=root.querySelectorAll(".ladder-point");
    const stageOf=el=>history.stages[+el.dataset.stage-1];
    const rowsFor=s=>history.trades.slice(s.tradeStart,s.tradeStart+s.count);
    const ordersFor=s=>rowsFor(s).map(t=>byId.get(t.id)).filter(Boolean);
    function populate(el){
        const body=el.querySelector(".ladder-body"),s=stageOf(el);
        if(body.childElementCount)return;
        const items=[...rowsFor(s),...(transfers.get(s.number)||[])].sort((a,b)=>a.sequence-b.sequence);
        body.innerHTML=items.length?items.map(t=>t.kind?ladderEvent(t):byId.has(t.id)?
            ladderOrder(t,byId.get(t.id),s):empty("未找到对应订单，请刷新钱包。")).join(""):empty("本段暂无结算或同档资金变动");
    }
    function expand(el,open){
        const s=stageOf(el);
        if(open){state.open.add(s.key);populate(el);}
        else state.open.delete(s.key);
        el.querySelector(".ladder-toggle").setAttribute("aria-expanded",String(open));
        el.querySelector(".ladder-body").hidden=!open;
        collapse.hidden=!state.open.size;
    }
    function select(s){
        state.selected=s.key;
        for(const el of stages)el.dataset.selected=String(stageOf(el)===s);
        for(const p of points)p.setAttribute("aria-pressed",String(stageOf(p)===s));
        const point=points[s.number-1];
        const offset=point.getBoundingClientRect().left-track.getBoundingClientRect().left;
        if(offset<0||offset+point.offsetWidth>track.clientWidth)
            track.scrollLeft+=offset-(track.clientWidth-point.offsetWidth)/2;
        state.scroll=track.scrollLeft;
    }
    for(const el of stages)if(state.open.has(stageOf(el).key))populate(el);
    track.scrollLeft=state.scroll??track.scrollWidth;
    track.onscroll=()=>{if(root.isConnected)state.scroll=track.scrollLeft;};
    track.onkeydown=ev=>{
        const p=ev.target.closest(".ladder-point");
        if(!p)return;
        const i=+p.dataset.stage-1;
        const index={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:points.length-1}[ev.key];
        if(index==null)return;
        ev.preventDefault();
        points[index]?.focus();
    };
    root.onclick=ev=>{
        const button=ev.target.closest("button");
        if(!button||!root.isConnected||db.wallet.history!==history)return;
        if(button.matches(".ladder-point")){
            const s=stageOf(button);
            select(s);
            $("#tip").style.display="none";
            if(state.section!=="时间轴"){
                state.section="时间轴";state.open.add(s.key);draw();
            }
            const el=$('.ladder-stage[data-stage="'+s.number+'"]');
            if(root.isConnected)expand(el,true);
            el.querySelector(".ladder-toggle").focus({preventScroll:true});
            el.scrollIntoView({block:"start"});
        }else if(button===collapse){
            for(const el of stages)if(state.open.has(stageOf(el).key))expand(el,false);
            root.querySelector(".ladder-controls .active").focus({preventScroll:true});
        }else if(button.matches(".ladder-toggle")){
            const el=button.closest(".ladder-stage"),s=stageOf(el);
            select(s);
            expand(el,!state.open.has(s.key));
        }else if(button.matches(".ladder-order")){
            const x=byId.get(button.dataset.order);
            if(x)detail(x,ordersFor(stageOf(button.closest(".ladder-stage"))));
        }
    };
}
