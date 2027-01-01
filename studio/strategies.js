"use strict";
globalThis.LabStrategies=function(ui){
    const {state,request,idOf,persist,listOf,symbol,stampDate,dayAfter,latest,ratio,rText,actionBadge,small,select,inputDate,textArea,back,explain,
        stat,stats,pick,origin,render,busy,fetchBtn}=ui;
    // Rules and reports retain the timezone that defined their calendar boundaries.
    function localAt(t,z){
        const parts=z.match(/([+-])(\d+)(?::(\d+))?/);
        const off=parts?(parts[1]==="-"?-1:1)*(+parts[2]*60+Number(parts[3]||0))*60000:0;
        return new Date(t+off).toISOString().slice(0,16).replace("T"," ");
    }
    const label=r=>r.title+" · V"+r.version;
    const decimal=(id,v,min,max)=>inp(id,v,"number",`min="${min}" max="${max}" step="any"`);
    const windows=[5,15,60,240];
    const units=values=>values.map(n=>[n,n<60?n+" 分钟":n/60+" 小时"]);
    const f=(key,title,values,value)=>field(title,select(key,values,value,title));
    const ruleOf=id=>state.index.find(r=>r.kind==="rule"&&r.id===id);
    function describe(p){
        const side=p.reverse?"逆向":"顺向",by=p.family==="位置"?"区间位置":p.family;
        return `${p.lookback}m ${by} · ${side} · ${p.side} · ${p.method} · 止损 ${p.stop}% · 目标 ${p.target}R`;
    }
    function rateLine(r){
        return `Maker ${fmt(+r.maker_fee*100,3)}% + ${fmt(+r.maker_slippage*100,3)}%　 · 　Taker ${fmt(+r.taker_fee*100,3)}% + ${fmt(+r.taker_slippage*100,3)}%`;
    }
    const readReport=x=>busy("查看报告",async ok=>{const r=await request("read",{id:x.id});if(ok())report(r);},"flat link");
    function reportRows(reports){
        return reports.length?table(["规则版本","检验区间","笔数","净 R","区间","结论","操作"],
            reports.map(r=>tr([esc(ruleOf(r.rule)?label(ruleOf(r.rule)):r.title),localAt(r.start,r.zone).slice(0,10)+" 至 "+localAt(r.end-1,r.zone).slice(0,10),
                r.n,rText(r.total),r.repeated?pill("有重叠","notice"):pill("首次"),esc(r.verdict||"待复核"),readReport(r)])).join("")):
            empty("暂无检验记录");
    }
    function home(){
        Object.assign(state.context,{draft:null,rule:null,report:null});
        const rules=listOf("rule"),reports=listOf("report");
        render("策略研究",origin(),()=>{
            const intro=`<div class="lab-intro">
                <div class="lab-intro-main">
                    <h2>新建策略规则</h2>
                    <p>从历史订单提炼规则，或手动设置条件。冻结规则和费率后，用后续行情逐分钟检验。</p>
                    <div class="row">${btn("提炼候选规则",()=>compose(),"primary","strategies")}${btn("手动写规则",()=>compose({manual:true}))}</div>
                </div>
                <div class="lab-intro-side">
                    ${line("行情周期","1 分钟")}${line("计划风险","每笔 1R")}${line("结算范围","独立模拟")}
                </div></div>`;
            return (!rules.length?intro:"")+
                (rules.length?card("冻结版本",rules.map(r=>`<div class="lab-history-row">
                    <div><strong>${esc(label(r))}</strong><p>${esc(describe(r.params))}</p>
                    ${small(`参考至 ${r.until} · ${r.zone} · ${reports.filter(d=>d.rule===r.id).length} 次检验`)}</div>
                    <div class="row">${btn("派生版本",()=>compose({parent:r}))}${btn("查看与检验",()=>rulePage(r),"primary")}</div></div>`).join(""),
                    btn("手动写规则",()=>compose({manual:true}),"flat")):"")+
                card("检验记录",reportRows(reports));
        },()=>grid("row",pick(),rules.length?btn("新建规则",()=>compose(),"primary","plus"):""));
    }
    function readParams(){
        const fields=["lookback","confirm","every","startHour","endHour","wait","hold","dailyLimit"];
        return {...Object.fromEntries(fields.map(key=>[key,+val("rule-"+key)])),
            ...Object.fromEntries(["family","side","level","method","pullback","stop","target","dayStop"].map(k=>[k,val("rule-"+k)])),
            reverse:val("rule-reverse")==="1"};
    }
    function parameterFields(p){
        const hours=Array.from({length:25},(_,i)=>[i,String(i).padStart(2,"0")+":00"]);
        return card("方向与时机",grid("lab-fields",
            f("rule-family","信号",["位置","动量","均线偏离","影线差"],p.family),
            f("rule-lookback","观察窗口",units(windows),p.lookback),
            f("rule-reverse","正负对应",[[0,"顺向"],[1,"逆向"]],+p.reverse),
            field("最低强度 · 0 到 1",decimal("rule-level",p.level,0,1)),
            f("rule-confirm","额外同向动量",[[0,"无"],...units(windows)],p.confirm),
            f("rule-side","允许方向",["双向","做多","做空"],p.side),
            f("rule-every","观察间隔",units([1,5,15,30,60]),p.every),
            f("rule-startHour","每日开始",hours.slice(0,-1),p.startHour),f("rule-endHour","结束 · 不含",hours.slice(1),p.endHour))+
            explain("信号计算","区间振幅等于最高减最低。位置 = 2 ×（最后收盘 − 区间最低）/ 振幅 − 1。动量、均线偏离、影线差分别把收盘减开盘、收盘减窗口内分钟收盘均值、合并为一根 K 线后的下影减上影，再除以振幅。零振幅时取 0。绝对值达到门槛才行动，顺向把非负值看作多。额外确认要求动量与最终方向同号。"))+
            card("进出场与风险",grid("lab-fields",
                f("rule-method","入场方式",["趋势追单","回调挂单"],p.method),
                field("挂单回调幅度 %",decimal("rule-pullback",p.pullback,.001,20)),
                f("rule-wait","挂单有效期",units([1,5,15,30,60]),p.wait),
                field("止损距离 %",decimal("rule-stop",p.stop,.01,25)),
                field("目标倍数 R",decimal("rule-target",p.target,.1,30)),
                f("rule-hold","最多持有",units([5,15,30,60,120,240,480,1440]),p.hold),
                field("每日成交上限 · 0 不限",inp("rule-dailyLimit",p.dailyLimit||0,"number",'min="0" max="1440" step="1"')),
                field("日内亏损停手 R · 0 不限",decimal("rule-dayStop",p.dayStop||0,0,100)),
                small("按当日已实现净 R 判断。触发后当天不再挂单，次日重置。")));
    }
    function fitText(d){
        return d.fit==null?`<p>仅 ${d.n} 笔连续样本，无法拟合。请手动设置参数。</p>`:
            `<div class="lab-fit"><b>${ratio(d.fit,d.n)}</b><span>方向拟合 ${d.fit} / ${d.n}<br>${small(`多数方向 ${ratio(d.majority,d.n)}`)}</span></div>
            <p>已从 ${d.choices} 个条件中选取方向一致率最高的一项。止损和目标取计划中位数，入场方式取众数。请核对频率、挂单幅度和时限。</p>
            ${d.fit<=d.majority?'<p class="notice">候选规则的一致率未超过多数方向基准。</p>':""}
            <details class="lab-info"><summary>比较前 5 种方向条件</summary>${d.alternatives.map((v,i)=>
                `<button type="button" class="rule-suggestion" data-fit="${i}"><span>${v.lookback}m ${esc(v.family)} · ${v.reverse?"逆向":"顺向"}</span><b>${ratio(v.score,d.n)}</b></button>`).join("")}
            <p>点击替换方向条件。比较的是所有原单，不含过滤、额外确认、风险约束和收益。</p></details>`;
    }
    function preview(p){
        const side=p.reverse?"空":"多",other=p.reverse?"多":"空";
        return `<div class="rule-note"><b>入场条件</b><p>每天 ${p.startHour} 至 ${p.endHour} 时，每 ${p.every} 分钟用此前 ${p.lookback} 分钟的${p.family}判断。强度 ≥ ${esc(p.level)}，非负做${side}，负值做${other}。${p.side!=="双向"?"只"+p.side+"。":""}${p.confirm?"还需 "+p.confirm+" 分钟动量同向。":""}</p>
            <b>成交假设</b><p>${p.method==="回调挂单"?`从上一收盘价向有利价格回调 ${esc(p.pullback)}% 挂单，最多等 ${p.wait} 分钟。`:"按下一分钟开盘价成交。"}每次只持有一笔。</p>
            <b>离场条件</b><p>止损 ${esc(p.stop)}%，目标 ${esc(p.target)} R。最多持仓 ${p.hold} 分钟，到期按收盘价离场。</p>
            <b>风险约束</b><p>每笔风险 1R。${p.dailyLimit?"每日最多 "+p.dailyLimit+" 笔。":"不限每日笔数。"}${+p.dayStop?"当日结算净 R ≤ −"+esc(p.dayStop)+" 时停手。":"不设日内亏损上限。"}</p></div>`;
    }
    function compose({thesis="",source="",until="",parent=null,manual=false}={}){
        Object.assign(state.context,{draft:{thesis,source,until,parent,manual},rule:null,report:null});
        const defaultDate=parent?.until||until||dayAfter(latest(),-1);
        const pending={title:parent?.title||"",thesis:parent?.thesis||thesis};
        let chosen=null;
        async function suggest(){
            const date=val("ruleUntil"),epoch=state.epoch;
            const d=await request("draft",{until:date});
            if(epoch!==state.epoch||val("ruleUntil")!==date)return;
            chosen=date;
            const p=parent?.params||(manual?d.defaults:d.params);
            $("#ruleParameters").innerHTML=parameterFields(p);
            $("#ruleFit").innerHTML=parent?`<p>从 ${esc(label(parent))} 派生。保留原版，检验时用原参数作对照。</p>`:manual?`<p>手动选取条件，参考段有 ${d.n} 笔可用盘面。</p>`:fitText(d);
            $("#ruleFit").querySelectorAll("[data-fit]").forEach((button,i)=>{
                button.onclick=()=>{
                    const candidate=d.alternatives[i];
                    const old=readParams();
                    const generated=v=>v.lookback+" 分钟"+v.family+(v.reverse?"逆向":"顺向");
                    if(val("ruleTitle")===generated(old))$("#ruleTitle").value=generated(candidate);
                    $("#rule-family").value=candidate.family;$("#rule-lookback").value=candidate.lookback;
                    $("#rule-reverse").value=+candidate.reverse;
                    state.dirty=true;update();
                };
            });
            $("#ruleCosts").textContent=rateLine(d.rates);
            if(!val("ruleTitle"))$("#ruleTitle").value=p.lookback+" 分钟"+p.family+(p.reverse?"逆向":"顺向");
            update();$("#freezeBox button").disabled=false;
        }
        function update(){
            const p=readParams();
            $("#rulePreview").innerHTML=preview(p);
            for(const name of ["pullback","wait"])$("#rule-"+name).disabled=p.method!=="回调挂单";
        }
        function backHome(){if(!state.dirty||confirm("放弃尚未冻结的草稿？"))home();}
        const head=parent?"派生新版本":manual?"手动写规则":"提炼候选规则";
        render(head,origin(),()=>`<div class="lab-rule-layout" data-guard><div class="stack">
            ${card("研究假设",grid("stack",
                grid("duo",field("名称",inp("ruleTitle",pending.title,"text",'maxlength="80" placeholder="为规则命名"')),field("参考截止日 · 含当日",inputDate("ruleUntil",defaultDate))),
                field("验证目标",textArea("ruleThesis",pending.thesis,"例如，增加高周期确认以减少逆势入场",3,2000)),
                row(small("文字说明不参与模拟。"),busy("按截止日重置参数",async()=>suggest(),""))))}
            <div class="stack" id="ruleParameters">${empty("正在读取截止日前的盘面…")}</div>
            </div><div class="stack lab-rule-side">
            ${card(parent?"版本来源":manual?"手动条件":"原始拟合",'<div id="ruleFit"></div>')}
            ${card("执行预览",`<div id="rulePreview"></div><p>手续费 + 滑点</p><p id="ruleCosts"></p><div id="freezeBox">${busy("冻结并准备检验",async ok=>{
                if(chosen!==val("ruleUntil"))throw Error("参考日已改变，请先重置参数。");
                const r=await request("save-rule",{title:val("ruleTitle"),thesis:val("ruleThesis"),until:chosen,
                    params:readParams(),parent:parent?.id||"",source:source||parent?.source||""});
                if(!ok())return;persist(r);state.dirty=false;rulePage(r);
            })}</div>`)}</div></div>`,()=>back(backHome,"策略研究"));
        $("#freezeBox button").disabled=true;
        $("#ruleUntil").onchange=()=>{
            $("#freezeBox button").disabled=chosen!==val("ruleUntil");
            if(chosen!==val("ruleUntil"))$("#ruleFit").innerHTML="<p>参考日已变化，点击「按截止日重置参数」。</p>";
        };
        $("#ruleParameters").oninput=update;$("#ruleParameters").onchange=update;
        const target=$("#ruleParameters");
        suggest().catch(err=>{if(target.isConnected)target.textContent=err.message;});
    }

    function rulePage(r){
        Object.assign(state.context,{draft:null,rule:r.id,report:null});
        const reports=listOf("report").filter(v=>v.rule===r.id);
        const minimum=dayAfter(r.until),start=reports.length?localAt(Math.max(...reports.map(v=>v.end)),r.zone).slice(0,10):minimum;
        const against=ruleOf(r.parent);
        render(label(r),`${symbol(r.inst)}  ·  ${r.zone}  ·  参考至 ${r.until}`,()=>
            `<div class="lab-rule-layout"><div class="stack">
            ${card("选择后续行情",grid("stack",
                '<p>最早从 '+minimum+' 开始，最多选 31 个已结束的交易日。</p>',
                grid("duo",field("开始日",inputDate("verifyFrom",start)),field("结束日 · 含当日",inputDate("verifyTo",start))),
                '<small id="coverageInfo"></small>',
                row(fetchBtn("verifyFrom","verifyTo","补齐区间行情",r.zone),busy("运行逐分钟检验",async ok=>{
                    const x=await request("verify",{rule:r.id,from:val("verifyFrom"),to:val("verifyTo")});
                    if(!ok())return;persist(x);report(x);
                },"primary","play")),
                small("仅获取 OKX 公开行情。模拟结果不影响订单或钱包。")))}
            ${card("本版检验记录",reportRows(reports))}
            ${explain("分钟内成交与结算规则","信号仅使用已收盘的分钟线。回调单触价后按挂单价成交，触发当根只计止损。后续跳空穿过止损按开盘价，穿过止盈按目标价。同根双触且开盘未越界时按止损。缺线中断或到期未完结的交易不计入收益。")}
            </div><div class="stack">
            ${card("冻结条件",(r.thesis?`<p class="lab-text">${esc(r.thesis)}</p>`:"")+preview(r.params)+
                `<p>手续费 + 滑点</p><p>${esc(rateLine(r.rates))}</p>`)}
            ${card("对照规则",`<p>${against?esc(label(against)+" · "+describe(against.params)):"15 分钟区间中点顺向，无额外确认，强度门槛为零。其他执行参数相同。"}</p><p>两组均使用本版冻结费率。</p>`)}
            </div></div>`,()=>grid("row",back(home,"策略研究"),btn("派生版本",()=>compose({parent:r}),"","plus")));
        for(const id of ["verifyFrom","verifyTo"])$("#"+id).min=minimum;
        $("#verifyFrom").onchange=()=>{if(val("verifyFrom")>val("verifyTo"))$("#verifyTo").value=val("verifyFrom");};
        ui.coverageFields("verifyFrom","verifyTo",r.zone);
    }
    function curve(rows,z){
        if(!rows.length)return empty("该段没有完整成交。检查行情、信号门槛和挂单有效期。");
        let total=0,peak=0;
        const points=[{y:0,dd:0,label:"起点",tip:"0 R"}];
        rows.forEach((row,i)=>{
            total+=+row.r;peak=Math.max(peak,total);
            points.push({y:total,dd:peak-total,label:"#"+(i+1),tip:localAt(row.end,z)+" · 第 "+(i+1)+" 笔\n累计 "+sign(total)+" R\n回撤 "+fmt(peak-total)+" R"});
        });
        return chart([{name:"累计净 R",a:points}],{drawdown:"R",width:890,height:298});
    }
    function attribution(x,time){
        const a=x.attribution;if(!a)return "";
        const rowOf=(label,obj)=>tr([label,obj.n,metricText(obj.wins,obj.wins),rText(obj.total),rText(obj.winners)]);
        return card("信号差异",table(["按信号分钟分组","笔数","其中盈利","净 R","盈利单合计"],
            rowOf("两版都有 · 本版",a.overlapMain)+rowOf("两版都有 · 对照",a.overlapBase)+
            rowOf("本版独有",a.extra)+rowOf("对照独有",a.missed))+
            `<p>同一分钟发出信号且两边都有完整成交路径的共 ${a.both} 次，其中方向相反 ${a.opposite} 次。时点不同时各自计入独有，持仓互斥也会改变后续可用机会。</p>`+
            (a.examples.length?`<details class="lab-info"><summary>对照独有的机会 · 按净 R 排列</summary>${table(["时间","方向","离场原因","净 R"],a.examples.map(y=>tr([time(y.time),actionBadge(y.side>0?"挂多":"挂空"),esc(y.reason),rText(y.r)])).join(""))}</details>`:""));
    }
    async function replayReport(x,i){
        const epoch=state.epoch;
        try{
            const {row:trade,bars,zone}=await request("report-chart",{id:x.id,index:i});
            if(epoch!==state.epoch)return;
            const stamp=t=>localAt(t,zone),size=x.main.rows.length;
            const order={start:trade.time,end:trade.end,entry_price:trade.entry,stop_loss:trade.stop,take_profit:trade.target,
                exit_price:trade.exit,exc:{fill:trade.fill,exit:trade.end}};
            ui.openOverlay("模拟路径 · 第 "+(i+1)+" / "+size+" 笔",()=>grid("stack",
                row(grid("row",actionBadge(trade.side>0?"挂多":"挂空"),small(esc(symbol(x.inst))+" · "+zone),rText(trade.r)),
                    grid("row",i?btn("上一笔",()=>replayReport(x,i-1)):"",i+1<size?btn("下一笔",()=>replayReport(x,i+1)):"")),
                '<div id="reportChart"></div>',
                stats(stat("触发",stamp(trade.time).slice(-5),stamp(trade.time).slice(0,10)),
                    stat("成交 "+stamp(trade.fill).slice(-5),marketPrice(trade.entry),"数量 "+fmt(+trade.quantity,6)),
                    stat(esc(trade.reason)+" "+stamp(trade.end).slice(-5),marketPrice(trade.exit),"成本 "+fmt(+trade.cost,4)+" R",-trade.cost),
                    stat("净 R",rText(trade.r),"毛值 "+sign(+trade.gross)+" R",+trade.gross)),
                `<p>${trade.ambiguous?"本笔存在触价先后歧义，按保守成交假设计算。":""}此处使用检验时封存的分钟线，截止离场所在分钟。图上依次标出信号、成交与离场。</p>`));
            ui.overlayChart("#reportChart",{trade:order,bars,mode:1,onLayout:null,local:stamp,until:trade.end,
                risk:Math.abs(+trade.entry- +trade.stop),span:Math.min(380,Math.max(72,Math.ceil((trade.end-trade.time)/60000)+22))});
        }catch(err){if(epoch===state.epoch)toast(err.message);}
    }
    function report(x){
        Object.assign(state.context,{draft:null,report:x.id,rule:x.rule});
        const r=ruleOf(x.rule),m=x.main,b=x.baseline;
        const time=t=>localAt(t,x.zone);
        const drawdown=v=>metricText(-v,fmt(+v)+" R");
        const summary=(label,y)=>tr([label,y.n,rText(y.total),rText(y.average),winRate(y.n?y.wins/y.n:null),drawdown(y.drawdown),rText(y.double)]);
        function guard(fn){return ()=>{if(!state.dirty||confirm("尚未保存本轮结论，仍然离开？"))fn();};}
        const note=[
            x.repeated?`与 ${x.repeated} 份报告日期重叠，重复比较仅供探索。`:"",
            x.familiar||x.practiced?`该区间已有 ${x.familiar||0} 笔原单、${x.practiced||0} 轮跟练。原单不参与模拟，可能存在熟悉度偏差。`:"",
            x.missing?.length?"缺线日期 "+x.missing.slice(0,5).map(v=>time(v.time).slice(0,10)+"（"+v.count+" 根）").join("、"):"",
            m.n<30?"成交样本较少，结果容易受个别订单影响。":"",
            x.present!==x.expected||m.broken?"行情不完整。中断的机会未计收益，需要补齐后再检验。":"",
            m.ambiguous?`${m.ambiguous} 笔存在分钟内触价顺序不确定。`:"",
            m.unfinished?`${m.unfinished} 次机会在结束时尚未完成。`:""
        ].filter(Boolean);
        render(label(r)+" · 检验报告",`${symbol(x.inst)}  ·  ${time(x.start).slice(0,10)} 至 ${time(x.end-1).slice(0,10)}  ·  ${x.zone}`,()=>
            stats(stat("累计净 R",rText(m.total),m.n+" 笔已完成"),stat("最大回撤",drawdown(m.drawdown),"按结算顺序"),
                stat("相对对照",rText(+m.total- +b.total),"两组净 R 之差"),stat("成本加倍",rText(m.double),"手续费与滑点同时加倍"))+
            (note.length?`<div class="lab-warning">${esc(note.join(" "))}</div>`:"")+
            `<div class="lab-rule-layout"><div class="stack">
            ${card("推演净值",curve(m.rows,x.zone),pill("模拟 · 单笔风险 1R"))}
            ${card("同一区间对照",table(["规则","笔数","净 R","平均 R","胜率","回撤","双倍成本"],summary("本版",m)+summary("对照",b))+
                `<p>对照采用${x.against?"前一版本":"固定位置基线"}。${esc(describe(x.control))}</p>`)}
            </div><div class="stack">
            ${card("从信号到结算",line("分钟线覆盖",x.present+" / "+x.expected)+line("可观察时点",m.slots)+line("触发信号",m.signals)+
                line("挂单未成交",m.unfilled)+line("日内停手跳过",m.stopped||0)+line("缺线中断 / 跳过",m.broken)+line("期末未完成",m.unfinished)+line("顺序不明",m.ambiguous)+line("成本合计",metricText(-m.cost,fmt(+m.cost)+" R")))}
            <div data-guard>${card("本轮结论",grid("stack",
                f("reportVerdict","判断",["证据不足","继续观察","保留","否决"],x.verdict||"证据不足"),
                field("结论依据",textArea("reportComment",x.comment,"记录关键指标和后续计划",3,2000)),
                busy("保存结论",async ok=>{
                    const result=await request("verdict",{...idOf(x),verdict:val("reportVerdict"),comment:val("reportComment")});
                    if(!ok())return;
                    Object.assign(x,result);persist(x);state.dirty=false;toast("结论已保存");
                })))}</div></div></div>`+
            attribution(x,time)+
            card("逐笔模拟",m.rows.length?table(["信号时间","方向","成交","入场价","止损","目标","离场","离场价","原因","净 R","毛 R","手续费 R","滑点 R","数量 / 1U 风险"],
                m.rows.map((y,index)=>tr([time(y.time),actionBadge(y.side>0?"挂多":"挂空"),time(y.fill).slice(5),marketPrice(y.entry),metricText(-y.stop,marketPrice(y.stop)),
                    metricText(+y.target,marketPrice(y.target)),time(y.end).slice(5),marketPrice(y.exit),esc(y.reason)+(y.ambiguous?" *":""),rText(y.r),rText(y.gross),
                    adverse(+y.fees,4),adverse(+y.slippage,4),fmt(+y.quantity,6)],()=>replayReport(x,index))).join("")):
                empty("无完整路径"),small("点行回放 · * 分钟内路径有歧义"))+
            explain("检验范围与限制","缺线中断只记录次数，不跨缺口伪造成交。回撤按固定风险单位的已结算净 R 计算。未模型化资金费、盘口排队、仓位规模或市场冲击。此结果仅用于比较历史假设。"),
            ()=>grid("row",back(guard(()=>rulePage(r)),"冻结规则"),btn("派生版本",guard(()=>compose({parent:r})),"","plus")));
    }
    async function resume(){
        const {draft,rule,report:id}=state.context;
        if(draft)return compose(draft);
        const current=ruleOf(rule);
        if(!current)return home();
        if(!id||!listOf("report").some(row=>row.id===id))return rulePage(current);
        const epoch=state.epoch;
        const saved=await request("read",{id});
        if(epoch===state.epoch)report(saved);
    }
    return {resume};
};
