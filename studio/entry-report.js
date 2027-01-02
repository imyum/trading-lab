"use strict";

// A running fit belongs to its tab and selected contract. Never apply a late
// result to a different tab, even if the same symbol is selected again.
globalThis.EntryReports=(()=>{
    const stamp=(ms,z)=>{
        const m=z.match(/([+-])(\d+)(?::(\d+))?/);
        const shift=m?(m[1]==="-"?-1:1)*(+m[2]*60+Number(m[3]||0))*60000:0;
        return new Date(ms+shift).toISOString().slice(0,16).replace("T"," ");
    };
    const interval=(start,end,z)=>stamp(start,z).slice(0,10)+" 至 "+stamp(end-1,z).slice(0,10);
    const amount=v=>v==null?"—":num(+v," R");
    const tone=x=>x.exploratory?"观察项":x.passed?"训练通过":"训练未通过";
    const request=(op,params)=>api("entry-study",{op,...params});
    const visible=t=>view==="entry"&&entrySection==="策略拟合"&&desktopTabs.context.entry?.research===t;
    let bindAction;
    function activate(state,inst,period){
        const t={inst,period,orders:all,hours:entryHours,progress:"正在核对分钟线…",page:1,history:[],error:"",notice:""};
        state.research=t;
        void prepare(t,()=>state.research===t&&t.orders===all);
        return t;
    }
    async function prepare(t,active){
        try{
            const history=await request("history");
            t.archives=uniq(history.map(r=>r.inst));
            t.inst||=t.archives[0];
            t.history=history.filter(r=>r.inst===t.inst);
            if(!t.inst||!t.orders.some(x=>x.instrument===t.inst))return;
            t.periods=await request("periods",{inst:t.inst});
            if(!active())return;
            if(!t.periods.some(p=>p.start===t.period))t.period=t.periods[0]?.start;
            const params={inst:t.inst,hours:t.hours,period:t.period};
            if(visible(t))draw();
            try{
                const sync=await EntryUI.complete(params,active);
                if(sync?.errors.length)t.notice="行情未补全 · "+sync.errors[0];
            }catch(error){t.notice=error.message;}
            if(!active())return;
            t.progress="正在比较训练区间的入场与退出条件…";
            if(visible(t))draw();
            t.model=await request("fit",params);
        }catch(error){t.error=error.message;}
        finally{t.progress="";if(visible(t))draw();}
    }
    async function loadReport(t,data){
        if(t.reading||t.saving)return;
        const verify=data.op==="verify";
        t.saving=verify;t.reading=true;t.readError="";
        if(visible(t))draw();
        try{
            t.report=await api("entry-study",data);
            t.page=1;
            if(verify){
                try{t.history=(await request("history")).filter(r=>r.inst===t.inst);}
                catch{t.notice="已保存报告，历史列表刷新失败。";}
            }
        }catch(e){t.readError=e.message;}
        finally{
            t.saving=t.reading=false;
            if(visible(t)){
                draw();
                if(t.report)window.scrollTo(0,0);
            }
        }
    }
    function feeText(c){
        const fees=c.rates;
        return ["maker","taker"].map(k=>
            (k==="maker"?"Maker":"Taker")+" "+fmt(+fees[k+"_fee"]*100,3)+"% + "+fmt(+fees[k+"_slippage"]*100,3)+"%").join("　·　");
    }
    function rules(c){
        return grid("entry-rule",'<div><small>入场</small><p>'+esc(c.entry)+'</p></div>',
            '<div><small>退出</small><p>'+esc(c.exit)+'</p></div>',
            '<div><small>成本</small><p>'+feeText(c)+'</p></div>');
    }
    const stats=(label,s)=>tr([label,s.n,amount(s.netR),amount(s.avgR),pct(s.winRate),
        s.n?adverse(+s.drawdownR,2," R"):"—",amount(s.doubleR)]);
    const statsTable=body=>table(["区间 / 规则","成交","净 R","单笔期望","胜率","最大回撤","双倍成本净 R"],body);
    function segmentsOf(stats,z){
        return stats.segments.map(s=>[interval(s.start,s.end,z),s]);
    }
    function support(c,openOrder){
        const ids=new Set(c.ids);
        const orders=all.filter(x=>ids.has(x.id)).sort((x,y)=>x.start-y.start);
        modal("入选的训练订单",()=>grid("stack",
            '<p>'+esc(c.conditions.join("，"))+'</p>',
            table(["订单","挂单时间","标的","方向","方式","初始止盈 / 止损"],orders.map(x=>tr([
                btn("#"+x.serial,()=>openOrder(x,orders),"flat entry-link"),local(x.start),esc(x.symbol),esc(x.direction),
                esc(x.entry_method),esc(x.take_profit)+" / "+esc(x.stop_loss)])).join(""))));
    }
    async function frozenSupport(t){
        const r=t.report;
        const data=await request("report-evidence",{id:r.id});
        if(!visible(t)||r!==t.report||panel.open)return;
        modal("冻结时的训练订单",()=>grid("stack",
            '<small>'+esc(r.inst)+"　·　"+esc(data.zone)+"　·　"+data.rows.length+" 笔　·　后续订单编辑不改变本表</small>",
            table(["挂单时间","方向","方式","入场价","止盈 / 止损","风险 U","判定","实际净 R","计划净 R"],
                data.rows.map(x=>{
                    const i=x.inputs;
                    return tr([stamp(x.start,data.zone),esc(i.direction),esc(i.entry_method),esc(i.entry_price),
                        esc(i.take_profit)+" / "+esc(i.stop_loss),esc(i.risk),esc(x.reason),amount(x.actualR),amount(x.plannedR)]);
                }).join(""))),{className:"wide"});
    }
    function evidence(c,z){
        return '<details class="entry-evidence"><summary>训练依据与分段表现</summary>'+
            table(["训练订单","入选 / 可判","覆盖率","先触止盈率","高于训练组"],
                c.segments.map(s=>tr([interval(s.start,s.end,z),s.n+" / "+s.total,pct(s.coverage),pct(s.hitRate),
                    fmt(s.lift*100,1)+" 个百分点"])).join(""))+
            statsTable(segmentsOf(c.train,z).map(pair=>stats(...pair)).join(""))+
            '<p>训练模拟按连续行情找机会。预热缺线 '+c.train.missingHistory+' 次，信号后缺线 '+(c.train.broken-c.train.missingHistory)+' 次，歧义 '+c.train.ambiguous+
            ' 次，未成交 '+c.train.unfilled+' 次，未完成 '+c.train.unfinished+' 次。</p></details>';
    }
    function candidate(t,c,index,openOrder){
        const title=pill(tone(c),c.passed?"pos":"notice")+'　'+esc(c.conditions.join(" ＋ "));
        const metrics=grid("row entry-rule-metrics",
            btn("入选 "+c.n+" 笔 ↗",()=>support(c,openOrder),"flat entry-link"),
            '<span>覆盖 '+pct(c.coverage)+'</span>','<span>达标 '+pct(c.hitRate)+'</span>',
            '<span>提高 '+fmt(c.lift*100,1)+' 个百分点</span>');
        const verify=()=>loadReport(t,{op:"verify",inst:t.inst,hours:t.hours,period:t.period,token:t.model.token,index});
        const freeze=btn(t.saving?"验证中…":"冻结并验证",verify,index===0?"primary":"", "strategies")
            .replace("<button",t.reading?"<button disabled":"<button");
        return card(title,metrics+rules(c)+statsTable(stats("训练行情",c.train))+
            (c.reason?'<p>'+esc(c.reason)+'</p>':"")+evidence(c,t.model.zone),freeze);
    }
    function history(t){
        if(!t.history.length)return "";
        return card("验证记录",table(["冻结条件","检验区间","成交","净 R","区间状态","操作"],
            t.history.map(r=>tr([esc(r.title),interval(r.start,r.end,r.zone),r.n,amount(r.netR),
                r.repeated?pill("有重叠","notice"):pill("首次"),
                btn("查看报告",()=>loadReport(t,{op:"read",id:r.id}),"flat entry-link")])).join("")));
    }
    function fitting(t,tools){
        const m=t.model;
        if(!t.inst)return empty("尚无可识别合约的订单。");
        if(!m)return t.history.length?'<p>原订单已移除，以下为冻结时保存的报告。</p>':"";
        if(!m.cut)return empty(esc(m.reason));
        const dates=interval(m.start,m.cut,m.zone),later=interval(m.cut,m.end,m.zone);
        const excluded=Object.entries(m.excluded).map(([reason,n])=>reason+" "+n+" 笔").join("，");
        const summary=grid("entry-split",
            '<div><small>训练 · '+m.trainDays+' 天</small><h3>'+dates+'</h3><p>'+m.n+' 笔可判定 · '+m.positive+' 笔达标 · '+m.negative+' 笔先触止损</p></div>'+
            '<div><small>独立检验 · '+m.testDays+' 天</small><h3>'+later+'</h3><p>冻结参数后，单独用分钟线产生交易信号</p></div>');
        const note=(excluded?"训练排除　"+excluded+"。":"")+"训练行情 "+m.present+"/"+m.expected+
            " 分钟，预热缺 "+m.warmup+" 根。按挂单日所在自然日切分，训练时不读取检验区间的 K 线。"+
            "方向条件取自盘面，挂单方式取入选订单多数，止损距离和目标倍数取初始计划中位数。"+
            "训练段比较 60 分钟与 240 分钟期限，按分段表现与回撤选取。检验结果不参与筛选。";
        const kinds=m.candidates.filter(c=>c.passed).length;
        const heading=kinds?kinds+" 项训练通过":m.candidates.some(c=>c.exploratory)?"无优选 · "+m.candidates.length+" 个观察项":"无通过项";
        return card("时间切分",summary+methodNote("样本和提炼口径",note)+
            methodNote("候选门槛","至少 2 个训练日、12 笔样本且两类各至少 4 笔。条件至少覆盖 6 笔和训练样本的 20%，前后两段各至少 2 笔且达标率均有提升。总体提升至少 10 个百分点才进入优选，仍须核对行情模拟。若没有严格候选，仅提供分段均有提升的观察项。"),pill(heading))+
            (m.reason?empty(esc(m.reason)):"")+
            m.candidates.map((c,i)=>candidate(t,c,i,tools.openOrder)).join("");
    }
    async function chartOf(t,index){
        const r=t.report,origin=page.firstElementChild;
        const data=await request("report-chart",{id:r.id,index});
        if(!visible(t)||r!==t.report||!origin.isConnected||panel.open)return;
        const x=data.row,z=data.zone;
        const trade={start:x.time,end:x.end,entry_price:x.entry,exit_price:x.exit,stop_loss:x.stop,take_profit:x.target,
            exc:{fill:x.fill,exit:x.end}};
        modal("独立模拟 · "+(x.side===1?"做多":"做空")+" · "+stamp(x.time,z),()=>grid("stack",
            row(pill(x.reason),amount(x.r)),'<div id="entry-sim-chart"></div>',
            '<small>'+esc(r.inst)+"　"+esc(z)+"　·　成交 "+stamp(x.fill,z)+"　离场 "+stamp(x.end,z)+
            "　·　封存行情，仅供复核</small>"),{className:"wide entry-chart-dialog"});
        const viewer=new LabChart($("#entry-sim-chart"),{...chartPrefs(),trade,bars:data.bars,until:x.end,
            local:v=>stamp(v,z),risk:Math.abs(+x.entry-x.stop)});
        panel.addEventListener("close",()=>viewer.destroy(),{once:true});
    }
    function trades(t){
        const r=t.report,rows=r.main.rows,z=r.zone;
        if(!rows.length)return empty("未产生可结算的模拟交易。");
        let sum=0,peak=0;
        const series=[{y:0,dd:0,label:"起点"},...rows.map((row,i)=>{
            sum+=+row.r;peak=Math.max(peak,sum);
            return {y:sum,label:"#"+(i+1),dd:peak-sum,tip:stamp(row.end,z)+"　"+row.reason+"　"+sign(+row.r)+" R\n累计 "+sign(sum)+" R"};
        })];
        const size=20,pages=Math.ceil(rows.length/size);
        const jump=i=>{t.page=i;draw();$("#entry-verification")?.scrollIntoView({block:"start"});};
        const controls=pages>1?grid("row",t.page>1?btn("上一页",()=>jump(t.page-1),"flat"):"",
            '<small>'+t.page+" / "+pages+'</small>',t.page<pages?btn("下一页",()=>jump(t.page+1),"flat"):""):"";
        const first=(t.page-1)*size;
        const body=rows.slice(first,first+size).map((x,i)=>tr([
            btn("#"+(i+first+1),()=>chartOf(t,i+first),"flat entry-link"),stamp(x.time,z),x.side===1?"做多":"做空",
            stamp(x.fill,z).slice(5),stamp(x.end,z).slice(5),marketPrice(x.entry),marketPrice(x.exit),
            esc(x.reason),amount(x.r),fmt(+x.cost)])).join("");
        return card("累计净 R",chart([{name:"累计净 R",a:series}],{width:1050,height:240,drawdown:"R"}))+
            '<section id="entry-verification">'+card("逐笔模拟",table(["回放","信号","方向","成交","离场","入场价","离场价","退出","净 R","成本 R"],body),controls)+'</section>';
    }
    function report(t){
        const r=t.report,m=r.main,c=r.candidate,z=r.zone;
        const dates=interval(r.start,r.end,z);
        const counts=s=>"观察时点 "+s.slots+"　·　预热缺线 "+s.missingHistory+"　·　信号 "+s.signals+
            "　·　未成交 "+s.unfilled+"　·　歧义 "+s.ambiguous+"　·　信号后缺线 "+(s.broken-s.missingHistory)+"　·　未完成 "+s.unfinished;
        const history=r.reused?"复用已存报告　":"";
        const label=r.repeated?"与 "+r.repeated+" 次既有检验重叠":"本档案首次检验该区间";
        return card("独立检验　"+pill(tone(c))+"　"+esc(r.title),
            '<p>'+esc(r.inst)+"　"+dates+"　"+esc(z)+"　·　"+history+label+'</p>'+
            '<p>训练 '+interval(r.trainStart,r.start,z)+"　·　训练样本 "+r.trainN+" 笔　·　离场后追踪 "+r.hours+" 小时</p>"+
            rules(c)+statsTable(stats("候选",m)+stats("基准",r.baseline))+
            (r.reason?'<p class="entry-warning">'+esc(r.reason)+'</p>':"")+
            '<p>'+esc(r.control)+'</p>'+
            methodNote("行情与成交范围","封存 "+r.present+"/"+r.expected+" 分钟，预热缺 "+r.warmup+" 根。冻结时区间内原有 "+r.familiar+
            " 笔挂单，未用于产生模拟信号。候选　"+counts(m)+"。基准　"+counts(r.baseline)+"。只计可判定交易，双倍成本只重算同一路径。")+
            evidence(c,z),grid("row",btn("封存订单",()=>frozenSupport(t),"flat"),btn("返回候选",()=>{t.report=null;draw();},"flat")))+
            card("检验分段",statsTable(segmentsOf(m,z).map(pair=>stats(...pair)).join("")))+trades(t);
    }
    function show(state,tools){
        let t=state.research;
        const instruments=uniq([...all.map(x=>x.instrument),...(t?.archives||[])]);
        if(!t||t.orders!==all||t.hours!==entryHours){
            t=activate(state,instruments.includes(t?.inst)?t.inst:instruments[0],t?.period);
        }
        const options=instruments.map(id=>[id,id.replace("-USDT-SWAP","USDT.P")]);
        const chooser=options.length?choiceField("entry-inst",options,t.inst,"拟合合约"):"";
        const dates=t.periods?.length>1?choiceField("entry-period",t.periods.map(p=>[String(p.start),
            interval(p.start,p.end,db.settings.time_zone)]),String(t.period),"研究区间"):"";
        const reload=()=>{activate(state,t.inst,t.period);draw();};
        bindAction=()=>{
            const select=$("#entry-inst");
            if(select)select.onchange=()=>{activate(state,select.value);draw();};
            const range=$("#entry-period");
            if(range)range.onchange=()=>{activate(state,t.inst,+range.value);draw();};
        };
        const progress=t.progress|| (t.saving?"正在冻结条件并检验…":t.reading?"正在读取封存报告…":"");
        const controls=grid("between entry-model-head",grid("row",chooser,dates,
            '<small>每段最多 180 个完整自然日 · '+(t.hours===168?"7 天":t.hours+" 小时")+'追踪</small>'),
            progress?'<small role="status">'+esc(progress)+'</small>':t.report?"":btn("补线并重新提炼",reload,"flat","sync"));
        const warnings=[t.notice,t.error,t.readError].filter(Boolean).map(x=>'<p class="entry-warning">'+esc(x)+'</p>').join("");
        return controls+warnings+(t.report?report(t):(t.progress?empty(esc(t.progress)):fitting(t,tools))+history(t));
    }
    return {show,bind:()=>bindAction?.()};
})();
