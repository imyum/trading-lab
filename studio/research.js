"use strict";
globalThis.ResearchUI = (function ResearchUI(){
    const state={inst:"",context:{},index:[],epoch:0,charts:[],handle:null,dirty:false};
    const actionsList=["挂多","挂空","等待","放弃","风险受限","没注意","没看盘","记不清"];
    const handles=k=>["training","portrait","strategies"].includes(k);
    const request=(op,data={})=>api("study",{op,inst:state.inst,...data});
    const idOf=x=>({id:x.id,rev:x.rev});
    const listOf=kind=>state.index.filter(x=>x.kind===kind&&x.inst===state.inst);
    const orderBy=id=>all.find(v=>v.id===id);
    const symbol=inst=>inst.replace("-USDT-SWAP","USDT.P");
    const stampDate=v=>local(v).slice(0,10);
    const dayAfter=(date,n=1)=>new Date(Date.parse(date+"T00:00Z")+86400000*n).toISOString().slice(0,10);
    const toLocalTime=str=>Date.parse(str+"Z")-offset;
    const latest=()=>all.filter(x=>x.instrument===state.inst&&x.start!=null).map(x=>x.day).sort().at(-1)??dayAfter(stampDate(Date.now()),-2);
    const ratio=(a,b)=>b?pct(a/b):"—";
    const rText=v=>v==null?"—":num(+v," R");
    const actionClass=a=>a==="挂多"?"pos":a==="挂空"?"neg":"";
    const actionText=a=>`<span class="${actionClass(a)}">${esc(a||"未标注")}</span>`;
    const actionBadge=a=>pill(a||"未标注",actionClass(a));
    const small=s=>'<small>'+esc(s)+'</small>';
    const select=(id,values,current,aria="选择")=>`<select id="${id}" aria-label="${esc(aria)}">${values.map(item=>{
        const [v,t]=Array.isArray(item)?item:[item,item];return `<option value="${esc(v)}" ${String(v)===String(current)?"selected":""}>${esc(t)}</option>`;
    }).join("")}</select>`;
    const inputDate=(id,v)=>inp(id,v,"date",'min="1970-01-01" max="2199-12-31"');
    const textArea=(id,v,hint,rows=3,limit=800)=>`<textarea id="${id}" rows="${rows}" placeholder="${esc(hint)}" maxlength="${limit}">${esc(v)}</textarea>`;
    const back=(fn,label="返回")=>btn("‹ "+label,fn,"flat lab-back");
    const explain=(title,content)=>`<details class="lab-info"><summary>${esc(title)}</summary><p>${content}</p></details>`;
    const stat=(title,value,note="",noteTrend=0)=>`<div><small>${esc(title)}</small><strong>${value}</strong>${note?`<small>${metricText(noteTrend,esc(note))}</small>`:""}</div>`;
    const stats=(...items)=>grid("lab-stats",...items);
    const sources=()=>uniq([state.inst,...all.map(x=>x.instrument),...Object.keys(db.contracts).map(k=>k+"-USDT-SWAP")]);
    const pick=()=>select("studyInstrument",sources().map(v=>[v,symbol(v)]),state.inst,"研究合约");
    const heading=()=>pick()+btn("记决策",()=>quick(),"primary","plus");
    const origin=()=>`${symbol(state.inst)}  ·  ${db.settings.time_zone}  ·  独立于总览筛选`;
    const when=ms=>local(ms).slice(5);
    function cleanup(){
        state.epoch++;state.handle?.abort();state.handle=new AbortController();
        state.charts.forEach(c=>c.destroy());state.charts=[];state.dirty=false;
    }
    function listen(el,key,fn){
        el.addEventListener(key,fn,{signal:state.handle.signal});
    }
    function leave(){
        if(state.dirty&&!confirm("还有未保存的内容。离开并放弃这些更改？"))return false;
        cleanup();
        return true;
    }
    function closeReady(){
        if(!state.dirty&&!overlayDirty)return true;
        if(!confirm("还有尚未保存的决策或研究输入。放弃这些内容并退出 Trading Lab？"))return false;
        state.dirty=false;overlayDirty=false;return true;
    }
    function render(title,sub,body,top=heading,opts={}){
        cleanup();
        scope="page";actions.page.clear();
        pageHeading(title,sub,typeof top==="function"?top():top);
        page.innerHTML=`<div class="research ${opts.cls||""}">${body()}</div>`;
        const choice=$("#studyInstrument");
        if(choice)choice.onchange=()=>{
            if(!leave()){choice.value=state.inst;return;}
            Object.assign(state.context,{inst:choice.value,round:null,count:undefined,draft:null,rule:null,report:null});
            mount(view);
        };
        if(!opts.stay)window.scrollTo(0,0);
        listen(page,"input",ev=>{if(ev.target.closest("[data-guard]"))state.dirty=true;});
    }
    function chartAt(selector,options){
        const c=new LabChart($(selector),{...chartPrefs(),local,...options});
        state.charts.push(c);return c;
    }
    function busy(label,operation,cls="primary",iconKey=""){
        return btn(label,async ev=>{
            const b=ev.target.closest("button");if(b.disabled)return;
            const epoch=state.epoch;b.disabled=true;b.classList.add("lab-busy");
            try{await operation(()=>state.epoch===epoch);}
            catch(error){if(epoch===state.epoch)toast(error.message);}
            finally{b.disabled=false;b.classList.remove("lab-busy");}
        },cls,iconKey);
    }
    async function refresh(){
        const epoch=state.epoch;
        const items=await request("index");
        if(epoch!==state.epoch)return false;
        state.index=items;return true;
    }
    function openOrder(id){
        const x=orderBy(id);
        if(!x){toast("原订单已移除，保留本轮快照。");return;}
        if(zoom.open)zoom.close();
        detail(x,all.filter(o=>o.instrument===x.instrument).sort((a,b)=>a.start-b.start));
    }
    function orderBtn(id,label){
        const x=orderBy(id);return x?btn(esc(label||"#"+x.serial),()=>openOrder(id),"flat link"):small("已移除");
    }
    let overlayDirty=false;
    function openOverlay(title,content,footer){
        clearOverlayCharts();
        overlayDirty=false;
        const canClose=()=>!overlayDirty||confirm("放弃这次尚未保存的决策？");
        renderDialog(zoom,title,content,{className:"lab-overlay",canClose,footer});
        zoom.oninput=()=>{if(zoom.querySelector("#decReason"))overlayDirty=true;};
        zoom.onclose=()=>{
            if(zoom.open)return;clearOverlayCharts();zoom.classList.remove("lab-overlay","chart-overlay");zoom.innerHTML="";actions.zoom.clear();
            zoom.oninput=zoom.oncancel=zoom.onclose=null;overlayDirty=false;
        };
    }
    const overlayCharts=[];
    function clearOverlayCharts(){
        for(const chart of overlayCharts.splice(0))chart.destroy();
        zoom.classList.remove("chart-overlay");
    }
    function overlayChart(id,options){
        zoom.classList.add("chart-overlay");
        const c=new LabChart($(id),{...chartPrefs(),local,...options});
        overlayCharts.push(c);return c;
    }
    function linkPair(charts,cards){
        const [a,b]=charts;a.peer=b;b.peer=a;
        const sameScale=()=>{
            const values=cards.flatMap(c=>c.chart[a.mode]).flatMap(r=>[r[2],r[3]]);
            const range=[Math.min(...values),Math.max(...values)];
            charts.forEach(c=>c.update({range}));
        };
        charts.forEach(c=>c.opts.onLayout=()=>queueMicrotask(sameScale));sameScale();
    }
    function compareContext(cards){
        if(cards.length!==2||!cards.every(c=>c.x))return "";
        const [a,b]=cards;
        const fields=[5,15,60,240].flatMap((w,j)=>[
            {name:w+"m 动量",momentum:true,diff:Math.abs(a.x[2*j]-b.x[2*j]),left:a.x[2*j],right:b.x[2*j]},
            {name:w+"m 区间位置",diff:Math.abs(a.x[2*j+1]-b.x[2*j+1]),left:(1+a.x[2*j+1])/2,right:(1+b.x[2*j+1])/2}
        ]);
        const largest=fields.sort((u,v)=>v.diff-u.diff)[0];
        const value=(field,n)=>field.momentum?metricText(n,pct(n)):pct(n);
        return `<details class="lab-info pair-difference"><summary>最大标准化差异 · ${largest.name}　左 ${value(largest,largest.left)}　右 ${value(largest,largest.right)}</summary>
            ${table(["盘面条件","左图","右图"],fields.map(x=>tr([x.name,value(x,x.left),value(x,x.right)])).join(""))}
            <p>动量为净位移除以振幅，位置为收盘在区间中的百分位。按各自取值范围归一化后比较。差异只用来提出假设。</p></details>`;
    }
    async function orderDecisions(x){
        const root=$("#orderDecisions");if(!root)return;
        try{
            const items=(await request("index")).filter(item=>item.kind==="decision"&&item.order===x.id);
            if(!root.isConnected)return;
            root.innerHTML=items.map((item,i)=>`<button type="button" data-idx="${i}">${actionText(item.action)}　${esc(item.reason||item.condition||when(item.time))}</button>`).join("");
            root.onclick=e=>{const b=e.target.closest("[data-idx]");if(b)quick(x,items[+b.dataset.idx]);};
            if(replay?.x.id===x.id){replay.entries=items;paintTimeline();}
        }catch(err){if(root.isConnected)root.textContent=err.message;}
    }
    function quick(x=null,item=null){
        const inst=item?.inst||x?.instrument||state.inst;
        const t=item?.time??(x&&replay?.x.id===x.id?replay.until:null)??x?.start??toLocalTime(latest()+"T12:00");
        const chosen=item?.action||(x?(x.direction==="做多"?"挂多":"挂空"):"等待");
        openOverlay(item?"编辑决策":x?"记录订单决策":"新增决策",()=>grid("stack",
            row(small(symbol(inst)+" · "+db.settings.time_zone),small(x?"关联订单 #"+x.serial:"独立记录")),
            grid("duo",field("决策时间",inp("decTime",local(t).replace(" ","T"),"datetime-local")),
                field("当时的选择",select("decAction",actionsList,chosen,"当时的选择"))),
            grid("duo",field("事件",select("decStage",["观察","挂单","确认成交","移动止损","撤单","主动离场"],item?.stage||"观察","事件")),
                field("记录来源",select("decSource",["当时记录","回忆补录","揭晓后复盘"],item?.source||(x?"回忆补录":"当时记录"),"记录来源"))),
            grid("duo",field("观察方法 · 可选",inp("decMethod",item?.method||"","text",'maxlength="120"')),
                field("把握程度",select("decConfidence",[[0,"未评"],[1,"1 · 很低"],2,3,4,[5,"5 · 很高"]],item?.confidence||0,"把握程度"))),
            field("决策依据",textArea("decReason",item?.reason,"盘面信号或观望原因")),
            field("触发条件",textArea("decCondition",item?.condition,"例如，下一根 K 线收盘确认",2)),
            field("失效条件",textArea("decInvalid",item?.invalid,"可留空",2))),
            ()=>small("只存本机研究档案")+busy("保存决策",async ok=>{
                const time=toLocalTime(val("decTime"));
                if(!Number.isFinite(time))throw Error("请选择做决定的时间");
                const data=await request("record",{...(item?idOf(item):{}),inst,time,order:item?.order||x?.id||"",action:val("decAction"),
                    reason:val("decReason"),confidence:+val("decConfidence"),method:val("decMethod"),condition:val("decCondition"),invalid:val("decInvalid"),
                    source:val("decSource"),stage:val("decStage")});
                if(!ok())return;
                state.index=[data,...state.index.filter(d=>d.id!==data.id)];zoom.close();
                EntryUI.invalidate();
                if(view==="entry")draw();
                if(panel.open&&x)orderDecisions(x);
                else if(view==="training"&&state.context.tab==="decision"&&!state.dirty)practice.home();
                toast("决策已保存");
            }));
    }
    function coverageFields(a,b,timeZone=db.settings.time_zone){
        const target=$("#coverageInfo");if(!target)return;
        const date=t=>new Date(t+zoneOffset(timeZone)).toISOString().slice(0,10);
        let requestId=0;
        const update=async()=>{
            const token=++requestId;
            const start=val(a),end=val(b);
            if(!start||!end)return;
            try{
                const report=await request("coverage",{from:start,to:end,zone:timeZone});
                if(!target.isConnected||token!==requestId)return;
                const missing=report.missing.map(row=>date(row.time)+" 缺 "+row.count+" 根");
                const note=missing.length?missing.slice(0,5).join("，")+(missing.length>5?"，共 "+missing.length+" 天有缺口":""):"";
                target.classList.toggle("notice",!!(report.warmup||missing.length));
                target.textContent=["区间行情 "+report.present.toLocaleString()+" / "+report.expected.toLocaleString()+" 根",note,
                    report.warmup?"区间之前 240 分钟缺 "+report.warmup+" 根":""].filter(Boolean).join("　·　");
            }catch(err){if(target.isConnected&&token===requestId)target.textContent=err.message;}
        };
        target.refresh=update;
        for(const id of new Set([a,b]))listen($("#"+id),"change",update);
        update();
    }
    function zoneOffset(zone){
        const parts=zone.match(/([+-])(\d+)(?::(\d+))?/);
        return parts?(parts[1]==="-"?-1:1)*(+parts[2]*60+Number(parts[3]||0))*60000:0;
    }
    function fetchBtn(a,b,label="补齐行情",timeZone){
        return busy(label,async ok=>{
            const result=await request("fetch",{from:val(a),to:val(b),zone:timeZone||db.settings.time_zone});
            if(ok()){
                $("#coverageInfo")?.refresh?.();toast("本地已有 "+result.n.toLocaleString()+" 根分钟线");
                await refreshMarket();
            }
        },"","sync");
    }
    function persist(x){
        const item={...x};
        for(const key of ["chart","cards","answers","bars","slots","other","observations","main","baseline","bank"])delete item[key];
        if(x.kind==="report")Object.assign(item,{n:x.main.n,total:x.main.total});
        if(x.kind==="practice")Object.assign(item,{done:x.answers.length,size:x.size??x.cards.length});
        if(x.kind==="shadow")item.done=x.observations.length;
        state.index=[item,...state.index.filter(d=>d.id!==x.id)];
    }
    function removeBtn(row,done){
        return busy("删除",async ok=>{
            if(!confirm("删除这条本地研究记录？原订单和钱包不受影响。"))return;
            await request("remove",idOf(row));
            if(row.kind==="decision")EntryUI.invalidate();
            if(!ok())return;
            state.index=state.index.filter(r=>r.id!==row.id);done();
        },"flat notice");
    }
    // Confirm before creating a practice record or saving a reflection. An
    // ordinary tab visit never takes this path and never resets a task.
    function acceptTask(key,current,next){
        if(!handles(key))return true;
        const draft=current.draft, incoming=next.draft;
        const different=current.inst&&current.inst!==next.inst ||
            current.round&&current.round!==next.round || current.rule || current.report ||
            draft&&(!incoming || draft.manual || draft.parent ||
                ["thesis","source","until"].some(k=>(draft[k]||"")!==(incoming[k]||"")));
        return !different || confirm(nav[key]+"中已有其他任务。切换到新任务？");
    }
    async function single(x,button){
        if(!x.instrument||!x.start)return toast("这笔订单没有可用的合约或挂单时间。");
        if(view==="training"&&state.dirty)return toast("请先保存当前输入，再重新判断。");
        button.disabled=true;
        try{
            return await desktopTabs.openPage("training",{inst:x.instrument},{
                async prepare(context){
                    const round=await request("practice",{inst:x.instrument,order:x.id});
                    if(!panel.open||!button.isConnected||zoom.open)return false;
                    context.round=round.id;
                    panel.close();
                    return true;
                }
            });
        }finally{button.disabled=false;}
    }
    function research(thesis="",source="",until,prepare){
        return desktopTabs.openPage("strategies",{inst:state.inst,draft:{thesis,source,until}},{prepare});
    }
    function drill(){
        return desktopTabs.openPage("training",{inst:state.inst});
    }
    const ui={state,actionsList,request,idOf,persist,listOf,orderBy,symbol,stampDate,dayAfter,latest,ratio,rText,actionClass,actionText,actionBadge,small,select,
        inputDate,textArea,back,explain,stat,stats,pick,heading,origin,when,render,listen,chartAt,busy,openOrder,orderBtn,
        openOverlay,overlayChart,linkPair,compareContext,quick,fetchBtn,coverageFields,zoneOffset,removeBtn,research,drill};
    const practice=LabPractice(ui),portrait=LabPortrait(ui),strategies=LabStrategies(ui);
    async function mount(key){
        const context=desktopTabs.context, y=desktopTabs.scrollTop;
        state.context=context;
        state.inst=context.inst||state.inst;
        if(!state.inst||!db.contracts[state.inst.split("-")[0]]){
            const preferred=all.find(x=>x.symbol===db.settings.default_symbol&&x.instrument);
            state.inst=preferred?.instrument||all.find(x=>x.instrument)?.instrument||"BTC-USDT-SWAP";
        }
        context.inst=state.inst;
        render(nav[key],origin(),()=>empty("正在整理本地记录…"),()=>pick());
        const epoch=state.epoch;
        try{
            if(!await refresh())return;
            if(key==="training"){
                // Fetch the current revision, never retain charts in tab state.
                if(context.round&&state.index.some(item=>item.id===context.round)){
                    const round=await request("read",{id:context.round});
                    if(epoch!==state.epoch)return;
                    practice.open(round);
                }else practice.home();
            }else if(key==="portrait")await portrait.home(context.count);
            else await strategies.resume();
            if(y&&context===desktopTabs.context)window.scrollTo(0,y);
        }catch(err){
            if(epoch===state.epoch)render(nav[key],origin(),()=>card("无法打开研究档案",empty(esc(err.message)),btn("重试",()=>mount(key))));
        }
    }
    return {handles,leave,mount,single,acceptTask,related:portrait.related,quick,orderDecisions,closeReady};
})();
