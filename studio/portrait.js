"use strict";
globalThis.LabPortrait = (function LabPortrait(ui){
    const {state,request,ratio,rText,actionClass,actionBadge,small,explain,stat,stats,heading,origin,render,busy,openOverlay,orderBtn,orderBy,drill,research,stampDate,dayAfter}=ui;
    let current=null,tab="对照",mode="分歧";
    const progress=(n,total,cls="")=>`<div class="lab-meter ${cls}"><i style="width:${total?n*100/total:0}%"></i></div>`;
    function examples(title,ids){
        const rows=ids.map(orderBy).filter(Boolean);
        openOverlay(title,()=>grid("stack",small("最近符合的记录，最多 6 笔"),...rows.map(x=>`<div class="lab-example">
            ${row(grid("row",orderBtn(x.id),small(local(x.start)),actionBadge(x.direction==="做多"?"挂多":"挂空")),rText(x.r))}
            <p>${esc([x.grade,x.mistake,x.note].filter(Boolean).join(" · ")||"没有复盘笔记")}</p></div>`)));
    }
    function breakdown(title,data,caption=""){
        return card(title,(data.length?table(["条件","记录","挂多占比","已结算","净 R"],data.map(d=>
            tr([`<div class="lab-wrap">${esc(d.key)}</div>`,d.n,metricText(d.longs,ratio(d.longs,d.n)),d.settled,d.settled?rText(d.total):"—"],
                ()=>examples(d.key,d.examples))).join("")):empty("还没有对应的记录。"))+(caption?`<p>${esc(caption)}</p>`:""));
    }
    function overview(p){
        const total=p.tests.length;
        const titles={majority:"只猜常用方向",momentum:"顺 60 分钟动量",middle:"15 分钟区间中点",local:"历史近邻投票"};
        const fits=Object.entries(titles).map(([k,label])=>`<div class="score-line ${k==="local"?"highlight":""}"><strong>${label}</strong>
            ${progress(p.scores[k],total)}<b>${ratio(p.scores[k],total)}</b>${small(p.scores[k]+" / "+total)}</div>`).join("");
        const note=total&&p.cut>=17?`近邻与最简单的多数方向相比，多空判断${p.scores.local===p.scores.majority?"一致数相同":(p.scores.local>p.scores.majority?"多":"少")+"对 "+Math.abs(p.scores.local-p.scores.majority)+" 次"}。`:"样本有限，先积累更多独立记录。";
        const side=(label,o)=>`<div class="profile-compare">${small(label)}<b>${o.n} 次</b>${o.settled?rText(o.total):"—"}${small(o.settled+" 笔结算")}</div>`;
        return `<div class="lab-profile-top">${card("知道你会下单，能猜中方向吗？",
            grid("stack",`<p>固定最早 ${p.cut} 笔作为参照${p.referenceEnd?"，截至 "+esc(local(p.referenceEnd)):""}。用后面的 ${total} 笔核对方向。</p>`,
                total?`<div class="scores">${fits}</div>`:empty("没有剩余样本，请减小参照笔数或先补齐挂单前行情。"),
                `<p>${esc(note)} 这里测的是方向一致率，不衡量时机和胜率。</p>`,
                explain("怎么看这四条线","依次比较参考段多数方向、过去一小时涨跌、收盘在最近 15 分钟的上半区或下半区，以及 5 / 15 / 60 / 240 分钟四段位置和动量最相近的 17 笔。全部只看挂单分钟之前的走势。多次调整分段后的结果仅用于探索。")),
                grid("row",inp("bankCount",p.cut||1,"number",'aria-label="参照笔数" min="1" max="'+Math.max(1,p.covered)+'"'),busy("重算",async()=>home(+val("bankCount")),"")))}
            ${card("意见不同的时候",grid("stack",`<p>对照近邻和你的原决定，检查那些没被模型解释的交易。</p>`,
                side("方向一致",p.matched),side("方向分歧",p.different),
                `<p>净 R 取自原订单。分歧可能来自周期、位置或风险约束，不能据此删单。</p>`,
                btn("练习一次独立判断",drill,"","training")))}</div>`+cases(p);
    }
    function cases(p){
        const rows=p.tests.filter(s=>mode==="全部"||s.local===(mode==="一致"));
        return card("逐笔找原因",rows.length?table(["时间","原单","原决定","近邻多 / 空","15m 位置","原单净 R","查看"],rows.map(s=>
            tr([local(s.time),orderBtn(s.order),actionBadge(s.action),`${metricText(s.votes,s.votes)} / ${metricText(s.votes-s.k,s.k-s.votes)}`,pct((s.close+1)/2),rText(s.r),
                btn("找相似",()=>related(orderBy(s.order)),"flat link")])).join("")):empty("这个范围没有相应的记录。"),
            segments(["分歧","一致","全部"],mode,v=>{mode=v;show(true);}));
    }
    function habits(p){
        const decisions=Object.entries(p.decisions),total=decisions.reduce((sum,[,n])=>sum+n,0);
        return grid("duo",breakdown("挂单前 15 分钟的位置",p.zones,"按区间从低到高分四段，只含盘面连续的记录。"),breakdown("你常在哪些时段行动",p.hours),
            breakdown("入场方式",p.methods),card("主动留下的判断",decisions.length?grid("stack",...decisions.map(([k,n])=>
                `<div class="score-line">${actionBadge(k)}${progress(n,total,actionClass(k))}<strong class="${actionClass(k)}">${n}</strong><i></i></div>`),
                `<p>来自独立决策记录。没有记录的日子不推定为主动放弃。</p>`):empty("在详情页点「记决策」，或从训练记录独立添加。")));
    }
    function words(p){
        return grid("duo",card("复盘里常出现的说法",
            `<p>有 ${p.noted} 笔写了笔记或失误。按字面寻找重复短语，每笔最多计一次。点击看原句。</p>`+
            (p.phrases.length?'<div class="lab-terms">'+p.phrases.map(d=>btn(esc(d.key)+" "+small(d.count),()=>examples(d.key,d.examples))).join("")+'</div>':empty("还没有重复短语。"))),
            breakdown("执行评级",p.grades),breakdown("常用标签",p.tags,"一笔可有多个标签，分组数不能相加。"),
            card("让记录更容易回看",grid("stack",`<p>在决定时写下看见的条件和失效点。事后记录执行偏差，保留当时和复盘时的两种说法。</p>
            <p>笔记、事后评分和收益不进入方向特征。系统不会从术语直接断定你在用哪一种体系。</p>`,btn("去做盲练",drill))));
    }
    function show(stay=false){
        const p=current;
        render("个人画像",origin(),()=>stats(stat("有方向和时间",p.n+" 笔",p.n?`${p.settled} 笔计入收益`:"尚无可用订单"),
            stat("盘面连续",p.covered+" 笔","挂单前 240 分钟"),stat("挂多占比",metricText(p.longs,ratio(p.longs,p.n)),"含挂单未成交"),
            stat("典型计划",p.target==null?"—":metricText(+p.target,fmt(+p.target)+" R"),"止损中位 "+(p.stop==null?"—":pct(+p.stop)),-p.stop))+
            `<div class="between"><div class="lab-tabs">${["对照","习惯","复盘用语"].map((v,i)=>btn(["方向对照","盘面与习惯","笔记与执行"][i],()=>{tab=v;show(true);},v===tab?"current":"")).join("")}</div>
            ${p.referenceEnd?btn("提炼候选规则",()=>research("","",stampDate(p.referenceEnd)),"","strategies"):""}</div>`+
            (tab==="对照"?overview(p):tab==="习惯"?habits(p):words(p)),heading,{stay});
    }
    async function home(count){
        const epoch=state.epoch;
        const p=await request("profile",{count});
        if(epoch!==state.epoch)return;
        current=p;show();
    }
    async function pair(first,second){
        const target=zoom.firstElementChild;
        try{
            const cards=await request("pair",{inst:first.instrument,first:first.id,second});
            if(!zoom.open||zoom.firstElementChild!==target)return;
            openOverlay("相对盘面对照",()=>grid("stack",
                row(small("两侧共用刻度。价格相对各自挂单前最后收盘价。"),btn("返回相似记录",()=>related(first))),
                grid("duo",...cards.map((c,i)=>grid("stack",row(orderBtn(c.original.order),small(local(c.time))),
                    `<div id="relatedPair${i}"></div>`,row(actionBadge(c.original.action),small(c.original.method+" · "+c.original.tags.join(" · "))),
                    `<details class="lab-info"><summary>查看原笔记与结果</summary>${rText(c.original.r)}<p class="lab-text">${esc(c.original.note||"未记录笔记")}</p></details>`))),
                ui.compareContext(cards)));
            const charts=cards.map((c,i)=>ui.overlayChart("#relatedPair"+i,{series:c.chart,mode:db.preferences.chartMode||5,compact:true,span:72}));
            ui.linkPair(charts,cards);
        }catch(err){toast(err.message);}
    }
    async function related(x){
        if(!x?.instrument)return toast("该订单没有可用的合约或已移除。");
        const epoch=state.epoch,wasOpen=panel.open,source=$("#detailMarket");
        try{
            const info=await request("neighbors",{inst:x.instrument,order:x.id});
            if(epoch!==state.epoch||wasOpen&&(!panel.open||!source?.isConnected))return;
            const near=info.near;
            openOverlay("相似盘面 · 订单 #"+x.serial,()=>{
                const p=info.x;
                const votes=near.filter(s=>s.action==="挂多").length;
                const bars=stats(...[5,15,60,240].map((v,j)=>stat(v+" 分钟位置",pct((p[j*2+1]+1)/2),"净位移 / 振幅 "+pct(p[j*2]),p[j*2])));
                return grid("stack",small(local(info.target.time)+"  ·  只从之前 "+info.prior+" 笔中检索  ·  "+info.target.action),bars,
                    near.length?`<p>前 ${near.length} 个近邻中，挂多 ${votes} 笔，挂空 ${near.length-votes} 笔。距离越小，四个周期的相对位置与动量越接近。</p>`:"",
                    info.opposite?.length?grid("row",small("相近走势、相反方向"),...info.opposite.map(s=>
                        btn("对照 "+local(s.time).slice(5),()=>pair(x,s.order)))):"",
                    near.length?table(["原单","时间","方向","距离","15m 位置","净 R","两图","复盘"],near.map(s=>
                        tr([orderBtn(s.order),local(s.time),actionBadge(s.action),fmt(s.distance,3),pct((s.x[3]+1)/2),rText(s.r),btn("对照",()=>pair(x,s.order),"flat link"),
                            `<div class="lab-wrap">${esc([s.grade,...s.tags,s.note].filter(Boolean).join(" · ")||"—")}</div>`])).join("")):empty("在这笔订单以前没有连续的参考盘面。"));
            });
        }catch(err){if(epoch===state.epoch)toast(err.message);}
    }
    return {home,related};
});
