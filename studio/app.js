"use strict";
const $=s=>document.querySelector(s), page=$("#page"), panel=$("#panel"), zoom=$("#zoom");
const esc=s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const fmt=(v,n=2)=>v==null||Number.isNaN(v)?"—":v===Infinity?"∞":v.toLocaleString("en-US",{minimumFractionDigits:n,maximumFractionDigits:n});
const positionText=(x,key)=>fmt(x[key],key==="positionCoin"?6:2)+(x.entry_status&&x[key]!=null?" 计划":"");
const sign=v=>(v>0?"+":"")+fmt(v), pct=v=>v==null?"—":fmt(v*100,1)+"%";
const color=v=>v>0?"pos":v<0?"neg":"";
const num=(v,s="")=>'<strong class="'+color(v)+'">'+sign(v)+s+'</strong>';
// Direction controls the colour only. Drawdown and costs are stored as magnitudes.
function metricText(value,text=fmt(value)){
    const cls=color(value);
    return cls?'<span class="'+cls+'">'+text+'</span>':text;
}
const adverse=(v,digits=2,suffix="")=>metricText(-v,fmt(v,digits)+suffix);
const winRate=v=>metricText(v,pct(v));
const directionClass=v=>v==="做多"?"pos":v==="做空"?"neg":"";
const money=()=>esc(db.settings.currency);
const stamp=t=>t?t.slice(0,16).replace("T"," "):"—";
const uniq=a=>[...new Set(a.filter(Boolean))];
let db, all=[], filtered=[], valid=[], matched=[], markets=new Map(), barCount=0, view="new", filters={}, offset=0;
let ladderReverse=false,entryHours=24,entrySection="入场样本";
let scope="page",seq=0,actions={page:new Map(),comparison:new Map(),panel:new Map(),zoom:new Map()};
function act(fn){const id=scope+"-"+(++seq);actions[scope].set(id,fn);return 'data-act="'+id+'"';}
const {icon,btn,segments,choiceField,sel,suggest,field,dateField,inp,area,pageHeading}=createControls({act,esc,uniq});
const {row,card,empty,pill,tile,kpis,grid,line,story,table,tr}=createWorkspace({act,esc});
const methodNote=(title,text)=>'<details class="method-note"><summary>'+esc(title)+'</summary><p>'+esc(text)+'</p></details>';
const LabDialogs=createDialogs({esc,icon});

function dateContext(id,paired,label){
    const el=$("#"+id);
    el.context=()=>{
        const closing=id==="exit_time"||(id!=="entry_time"&&$("#basis")?.value==="平仓");
        const days=uniq(all.map(x=>closing?x.close:x.day)).sort();
        return {dates:new Set(days),recent:days.at(-1),today:local(Date.now()).slice(0,10),
            base:$("#"+paired).value,baseLabel:label};
    };
}
function endAfter(minutes){
    const start=$("#entry_time");
    if(!start.checkValidity()||!start.value)return toast("请先填写完整挂单时间");
    $("#exit_time").value=LabDates.addMinutes(start.value,minutes);
}
const val=id=>(panel.open&&panel.querySelector("#"+id)||$("#"+id)).value;
function renderDialog(target,title,content,options){
    LabPickers.close();
    const previous=scope;
    scope=target.id;
    actions[scope].clear();
    try{
        LabDialogs.open(target,title,content,options);
        $("#tip").style.display="none";
    }finally{scope=previous;}
}
function modal(title,content,options){
    clearReplay();
    refreshMarketPanel=null;
    panel.onpaste=null;
    renderDialog(panel,title,content,options);
}
const cancelDialog=()=>btn("取消",()=>panel.close(),"flat");
const toastEl=$("#toast");
let toastTimer,playTimer;
function toast(text){
    const el=toastEl;(zoom.open?zoom:panel.open?panel:document.body).append(el);
    el.textContent=text;el.style.display="block";
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.style.display="none";document.body.append(el);},3500);
}
let activeWrites=0;
function api(path,body){
    if(path==="entry-study"&&body?.op!=="verify")return requestJSON(path,body);
    const writing=body&&!(path==="sync"||path==="study"&&["index","get-marks","read","pair","neighbors","profile","coverage","fetch","report-chart","draft"].includes(body.op));
    if(!writing)return requestJSON(path,body);
    activeWrites++;
    return requestJSON(path,body).finally(()=>activeWrites--);
}
window.workbenchClose=async skipSession=>{
    if(!skipSession&&desktopTabs&&!await desktopTabs.flush())return "session-failed";
    if(activeWrites)return "saving";
    if(!ResearchUI.closeReady())return "failed";
    return window.diaryClose?.()??"ready";
};
async function requestJSON(path,body){
    const res=await fetch(path,body?{method:"POST",headers:{"Content-Type":"application/json","X-Trading-Lab":"studio"},body:JSON.stringify(body)}:{});
    let data;
    try{data=await res.json();}
    catch{throw Error("本地服务响应异常（"+path+" · HTTP "+res.status+"），请重新打开 Trading Lab");}
    if(!res.ok)throw Error(data?.error||"读取失败（HTTP "+res.status+"）");return data;
}
document.addEventListener("click",async e=>{
    const target=e.target.closest("[data-act]");if(!target||target.disabled)return;
    const id=target.dataset.act,fn=actions[id.split("-")[0]].get(id);
    if(fn)try{await fn(e);}catch(err){toast(err.message);console.error(err);}
});
panel.onclose=()=>{
    if(panel.open)return;
    refreshMarketPanel=panel.onpaste=null;
    actions.panel.clear();clearReplay();
    if(panel.contains(toastEl))document.body.append(toastEl);
    panel.replaceChildren();
};
const views={home,market:marketPage,compare,behavior,risk,lab,calendar,gallery,orders:ledger,wallet:walletPage};
let unit="净 R", mode="累计收益", sortKey="start",descending=true,month="",selectedStart="",reviewMode="全部";
function updateExcursion(x){
    x.exc=excursion(x,markets.get(x.instrument)||new Map());
    x.hold=x.exc.minutes??null;
}
function prepare(){
    all=db.orders.map(normalize);

    const parts=db.settings.time_zone.match(/([+-])(\d+)(?::(\d+))?/);
    offset=parts?(parts[1]==="-"?-1:1)*(+parts[2]*60+Number(parts[3]||0))*MIN:0;
    const ordered=[...all].sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)||chronologyByCreation(a,b));
    ordered.forEach((x,i)=>{
        const meta=db.wallet.details[x.id];
        x.serial=i+1;updateExcursion(x);
        x.tier=meta.tier;x.ruleVersion=meta.version;x.sequence=meta.sequence;
        x.issuedKnown=meta.issuedKnown;
        for(const k of ["cumNet","cumR","balance"])x[k]=meta[k]==null?null:+meta[k];
    });
    simulate(all.filter(x=>x.valid),{},true);
}
const MARKET_DAY=1440*MIN;
function setMarket({series,days}){
    // A partial reply replaces whole local days, including empty windows.
    if(!days)markets=new Map();
    else for(const [inst,start] of days){
        const index=markets.get(inst);
        if(index)for(let t=start;t<start+MARKET_DAY;t+=MIN)index.delete(t);
    }
    for(const [inst,rows] of Object.entries(series)){
        const index=markets.get(inst)||new Map();
        for(const bar of rows)index.set(bar[0],bar);
        markets.set(inst,index);
    }
    barCount=0;
    for(const index of markets.values())barCount+=index.size;
    return days && new Set(Object.keys(series));
}
function applyAppearance(prefs){
    const root=document.documentElement.style;
    for(const [name,value] of [["--rise",prefs.riseColor],["--fall",prefs.fallColor]]){
        if(typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value))root.setProperty(name,value);
        else root.removeProperty(name);
    }
}
// Serialize snapshot refreshes. An older, slower market read must not
// overwrite a later order edit or a newly synced contract list.
let refreshQueue=Promise.resolve();
function enqueueRefresh(refresh){
    const next=refreshQueue.then(refresh);
    refreshQueue=next.catch(()=>{});
    return next;
}
function load(redraw=true){
    return enqueueRefresh(()=>loadSnapshot(redraw));
}
function refreshMarket(rows,base){
    // Only local reads and commits queue here. Network downloads run independently.
    return enqueueRefresh(async()=>{
        const changed=setMarket(rows&&base===markets?rows:await api("market"));
        EntryUI.invalidate();
        // A day can also supply bars for the half hour after an earlier trade.
        for(const x of all)if(!changed||changed.has(x.instrument))updateExcursion(x);
    });
}
async function loadSnapshot(redraw){
    const first=!db;
    const next=await api("snapshot");
    if(!db||JSON.stringify(next.days)!==JSON.stringify(db.days)){
        setMarket(await api("market"));
        if(!syncing)syncStatus="";
    }
    db=next;
    applyAppearance(db.preferences);
    if(first)db.preferences.light=document.documentElement.classList.contains("light");
    prepare();
    if(redraw&&(first||!ResearchUI.handles(view)))draw();
    if(first)autoSyncMarket(all);
}
// The write has already committed. A failed read must not invite a second
// submission, and a late response must not replace a different open dialog.
async function refreshOrder(message,button,id){
    const current=()=>panel.open&&button.isConnected;
    try{await load();}
    catch(error){
        if(current())panel.close();
        toast(message+"，刷新失败。请重新打开工作台。"+error.message);
        return;
    }
    if(current()){
        const order=id&&all.find(item=>item.id===id);
        if(order)detail(order,all);
        else panel.close();
    }
    toast(message);
}
// Serialize theme changes even if a second toggle arrives while the journal is busy.
let themeWrite=Promise.resolve();
function saveTheme(light){
    themeWrite=themeWrite.catch(()=>{}).then(()=>api("preferences",{light})).then(()=>{
        if(db)db.preferences.light=light;
    });
    return themeWrite;
}
document.addEventListener("splash-theme",event=>{
    saveTheme(event.detail).catch(err=>toast(err.message));
});
// Filter objects are replaced on apply, and order arrays on snapshot refresh.
// Reuse the selection across redraws, but always read the latest market matches.
let sample;
function selectOrders(f){
    if(sample?.orders===all && sample.filters===f)return sample;
    const query=f.q?.toLowerCase();
    const filtered=all.filter(x=>{
        const date=f.basis==="平仓"?x.close:x.day;
        return (!f.from||date>=f.from)&&(!f.to||(date&&date<=f.to))&&
          ["symbol","entry_method","direction","exit_reason","status"].every(k=>!f[k]||x[k]===f[k])&&
          ["grade","mistake"].every(k=>!f[k]||f[k].includes(x[k].trim()))&&
          (!f.tag||x.tags.includes(f.tag))&&(!f.untagged||!x.tags.length)&&
          (!query||[x.id,...x.tags,x.note,x.grade,x.mistake].join(" ").toLowerCase().includes(query));
    });
    const valid=filtered.filter(x=>x.valid);
    let first,last;
    for(const {day} of valid){
        if(!day)continue;
        if(!first||day<first)first=day;
        if(!last||day>last)last=day;
    }
    sample={orders:all,filters:f,filtered,valid,range:first?first+"　—　"+last+"　 / 　":""};
    return sample;
}
function draw(){
    cancelLedgerDrag?.();
    LabPickers.close();scope="page";actions.page.clear();actions.comparison.clear();
    if(desktopTabs.render()){desktopTabs.showHome();return;}
    if(view==="homepage"){
        $("main > header").replaceChildren();
        const home=page.querySelector("trading-home");
        if(home)home.updateFeedLabel?.();
        else page.replaceChildren(document.createElement("trading-home"));
        return;
    }
    if(ResearchUI.handles(view)){ResearchUI.mount(view);return;}
    if(view==="diary"){DiaryUI.show();return;}
    if(view==="contracts"){contractPage();return;}
    if(view==="ladder"){
        pageHeading(nav.ladder,"模拟钱包 · 按结算顺序 · "+db.settings.time_zone,
            btn("钱包记录",()=>desktopTabs.openPage("wallet"),"flat","wallet"));
        page.innerHTML=grid("grid",ladderPage());bindLadder();return;
    }
    if(view==="wallet"){
        pageHeading(nav.wallet,"本地模拟 · "+db.settings.time_zone,
            btn("阶梯履历",()=>desktopTabs.openPage("ladder"),"flat","ladder")+
            btn("模拟出金",()=>transferDialog("withdraw"))+btn("模拟充值",()=>transferDialog("deposit"),"primary","plus"));

        page.innerHTML=grid("grid",walletPage());return;
    }
    let range;
    ({filtered,valid,range}=selectOrders(filters));
    matched=valid.filter(x=>x.exc.match);
    if(view==="lab")checkSearch();
    const active=Object.values(filters).some(Boolean);
    if(view==="entry"){EntryUI.show(active);return;}
    pageHeading(nav[view],range+valid.length+" 笔有效交易　·　"+db.settings.time_zone,
        (active?btn("清除筛选",()=>{filters={};ledgerPage=1;draw();},"flat"):"")+
        btn("筛选"+(active?" · "+filtered.length:""),filterPanel,active?"emphasis":"","filter")+
        btn("新增订单",()=>edit(),"primary","plus"));

    page.innerHTML='<div class="grid">'+(valid.length||["home","orders","gallery","market","calendar"].includes(view)?views[view]():empty("暂无有效交易。检查筛选，或从订单管理补录成交信息。"))+'</div>';
    if(view==="compare"&&valid.length)bindComparison();
    if(view==="orders"){bindPager();bindLedgerDrag();}
    if(view==="calendar")bindCalendar();
}
const grades=["A · 按计划","B · 有偏差","C · 未执行"];
const mistakes=["过早离场","追价","忽视止损","重复交易","偏离计划"];
function reviewFilter(key,title,defaults){
    const chosen=filters[key]||[];
    const values=["",...uniq([...defaults,...all.map(x=>x[key].trim()),...chosen])];
    return '<fieldset class="review-filter" id="filter-'+key+'"><legend>'+title+' · 多选</legend><div>'+
        values.map(v=>'<label><input type="checkbox" value="'+esc(v)+'"'+(chosen.includes(v)?" checked":"")+
            '><span>'+esc(v||"未填写")+'</span></label>').join("")+'</div></fieldset>';
}
function filterPanel(){
    const f=filters, keys={symbol:"标的",direction:"方向",entry_method:"入场方式",exit_reason:"出场原因",status:"状态"};
    modal("筛选 · "+nav[view],()=>grid("form",
        field("日期依据",sel("basis",["挂单","平仓"],f.basis)),field("搜索复盘、标签、订单 ID",inp("q",f.q)),
        dateField("from","起始日",f.from),dateField("to","截止日",f.to),
        grid("row full",...["全部日期","最近交易日","近 7 天","近 30 天"].map((label,i)=>btn(label,()=>{
            const end=$("#to").context().recent;
            if(i&&!end)return toast("当前日期依据下暂无记录");
            $("#from").value=i?LabDates.shift(end,0,1-[0,1,7,30][i]):"";
            $("#to").value=i?end:"";
        },"chip")),'<small>以最近一笔记录为截止日</small>'),
        ...Object.entries(keys).map(([k,l])=>field(l,sel(k,uniq(all.map(x=>x[k])),f[k],"全部"))),
        field("标签",sel("tag",uniq(all.flatMap(x=>x.tags)),f.tag,"全部")),
        reviewFilter("grade","执行评级",grades),reviewFilter("mistake","失误类型",mistakes),
        '<small class="full">同项多选匹配任一值，评级和失误需同时匹配。留空不限。</small>'),{
        className:"filters-dialog",
        footer:()=>'<label class="dialog-check">'+inp("untagged","","checkbox",f.untagged?"checked":"")+'仅无标签</label>'+
        cancelDialog()+
        btn("应用筛选",()=>{
            if(!$("#from").checkValidity()||!$("#to").checkValidity())return;
            const next=Object.fromEntries([...Object.keys(keys),"tag","from","to","q"].map(k=>[k,val(k)]));
            for(const key of ["grade","mistake"]){
                const values=Array.from(panel.querySelectorAll("#filter-"+key+" input:checked"),el=>el.value);
                if(values.length)next[key]=values;
            }
            if(next.to&&next.from>next.to)return toast("结束日期早于起始日期");
            next.untagged=$("#untagged").checked;if(next.untagged)next.tag="";
            if(val("basis")==="平仓")next.basis="平仓";
            filters=next;ledgerPage=1;panel.close();draw();
        },"primary")
    });
    dateContext("from","to","同截止日");
    dateContext("to","from","同起始日");
}

// A hard stop on the zero line keeps mixed returns in the two exact market colours.
const marketInk=v=>v>0?"var(--rise)":v<0?"var(--fall)":"var(--muted)";
function returnStroke(min,max,zero){
    if(min>=0||max<=0)return {defs:"",stroke:marketInk(min<0?min:max)};
    const id="returns"+(++seq);
    const defs='<defs><linearGradient id="'+id+'" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="'+(zero-1)+'" y2="'+(zero+1)+'">'+
        '<stop offset=".5" stop-color="var(--rise)"/><stop offset=".5" stop-color="var(--fall)"/></linearGradient></defs>';
    return {defs,stroke:"url(#"+id+")"};
}
function spark(values,stroke){
    if(values.length<2)return "";
    const lo=Math.min(...values),hi=Math.max(...values),y=v=>32-28*(v-lo)/(hi-lo||1);
    const ink=stroke?{defs:"",stroke}:returnStroke(lo,hi,y(0));
    return '<svg class="spark" viewBox="0 0 90 36" preserveAspectRatio="none">'+ink.defs+'<polyline points="'+
        values.map((v,i)=>i*90/(values.length-1)+","+y(v)).join(" ")+'" fill="none" stroke="'+ink.stroke+'" stroke-width="1.7"/></svg>';
}
function chart(series,opts={}){
    const width=opts.width||760,height=opts.height||282,left=opts.wallet?85:62,right=width-24;
    const axis=height-28,bottom=opts.drawdown?axis-74:axis;
    if(!series[0].a.length)return empty("缺少平仓时间");
    const vals=series.flatMap(s=>s.a.map(p=>p.y)),min=Math.min(...vals),max=Math.max(...vals),pad=Math.max(1,(max-min)*.07);
    const lo=opts.wallet?min-pad:Math.min(0,min);
    const hi=opts.wallet?max+pad:Math.max(0,max)||(lo===0?1:0);
    const digits=Math.max(1,Math.min(8,1-Math.floor(Math.log10(hi-lo))));
    function tick(v,precision=digits){
        if(!v)return "0";
        if(Math.abs(v)>=1e5||Math.abs(v)<10**-precision)return v.toExponential(1);
        return v.toLocaleString("en-US",{maximumFractionDigits:precision});
    }
    const y=v=>bottom-(bottom-13)*(v-lo)/(hi-lo||1),n=series[0].a.length;
    const X=i=>left+(right-left)*i/Math.max(1,n-1);
    let svg='';
    for(let i=0;i<=4;i++){
        const v=lo+(hi-lo)*i/4;
        svg+='<path class="tick" d="M'+left+' '+y(v)+'H'+right+'"/><text x="'+(left-9)+'" y="'+(y(v)+4)+'" text-anchor="end">'+tick(v)+'</text>';
    }
    if(!opts.wallet)svg+='<path stroke="currentColor" opacity=".45" stroke-dasharray="4 5" d="M'+left+' '+y(0)+'H'+right+'"/>';
    for(const s of series){
        if(opts.bar){
            svg+=s.a.map((p,i)=>'<rect x="'+(X(i)-Math.min(6,300/n))+'" width="'+Math.min(12,600/n)+'" y="'+Math.min(y(p.y),y(0))+'" height="'+Math.abs(y(p.y)-y(0))+'" fill="'+marketInk(p.y)+'"/>').join("");
            continue;
        }
        const points=s.a.map((p,i)=>X(i)+","+y(p.y)),last=s.a.at(-1);
        if(opts.wallet){
            // Cash transfers change balance but are not trading returns.
            for(let i=1;i<n;i++){
                svg+='<path d="M'+points[i-1]+' L'+points[i]+'" stroke="'+marketInk(s.a[i].pnl)+'" stroke-width="2.5" stroke-linecap="round"/>';
            }
        }else{
            const ink=s.color?{defs:"",stroke:s.color}:returnStroke(min,max,y(0));
            svg+=ink.defs+'<polyline points="'+points.join(" ")+'" fill="none" stroke="'+ink.stroke+'" stroke-linejoin="round" stroke-width="2.5"/>';
        }
        svg+='<circle cx="'+X(n-1)+'" cy="'+y(last.y)+'" r="4" fill="'+(s.color||marketInk(opts.wallet?last.pnl:last.y))+'"/>';
    }
    if(opts.drawdown){
        const top=bottom+21,depth=Math.max(...series[0].a.map(p=>p.dd));
        const points=series[0].a.map((p,i)=>X(i)+","+(top+(axis-top)*p.dd/(depth||1))).join(" ");
        svg+='<g class="drawdown"><path class="tick" d="M'+left+' '+top+'H'+right+' M'+left+' '+axis+'H'+right+'"/>'+
            '<text x="'+(left-9)+'" y="'+(top+4)+'" text-anchor="end">回撤</text>'+
            '<text x="'+(left-9)+'" y="'+axis+'" text-anchor="end">'+tick(-depth,2)+'</text>'+
            '<polyline points="'+points+'" fill="none" stroke="var(--fall)" stroke-width="1.6" stroke-linejoin="round"/>'+
            (depth?'':'<text x="'+(left+10)+'" y="'+(top+31)+'">暂无回撤</text>')+'</g>';
    }
    const step=Math.max(1,Math.ceil((n-1)/6));
    series[0].a.forEach((p,i)=>{
        if(i%step===0||i===n-1&&i%step>=step*.6)svg+='<text x="'+X(i)+'" y="'+(axis+20)+'" text-anchor="middle">'+(p.label||p.x?.close.slice(5)||"起点")+'</text>';
        const text=p.tip||((p.x?stamp(p.x.endText)+"　#"+(p.x.serial??i):"起点")+"\n"+
            series.map(s=>s.name+"  "+sign(s.a[i].y)).join("\n")+
            (opts.drawdown?"\n回撤  "+fmt(-p.dd||0)+" "+opts.drawdown:""));
        const w=(right-left)/Math.max(n-1,1),start=i?X(i)-w/2:left,stop=i===n-1?right:X(i)+w/2;
        svg+='<rect data-point="'+esc(text)+'" '+(p.x?act(()=>detail(p.x,series[0].a.map(p=>p.x).filter(Boolean))):"")+' x="'+start+'" width="'+(stop-start)+'" height="'+axis+'" fill="transparent"/>';
    });
    return '<svg class="chart" viewBox="0 0 '+width+' '+height+'">'+svg+'</svg>';
}
document.addEventListener("pointermove",e=>{
    const el=e.target.closest("[data-point]"),tip=$("#tip");
    if(!el||panel.open){tip.style.display="none";return;}
    tip.textContent=el.dataset.point;tip.style.display="block";
    tip.style.top=Math.max(5,e.clientY-tip.offsetHeight-12)+"px";
    tip.style.left=Math.min(innerWidth-tip.offsetWidth-10,e.clientX+12)+"px";
});
const duration=v=>v==null?"—":fmt(v,Number.isInteger(v)?0:1)+" 分";
function holdLine(rows,title="",click=true){
    const trades=rows.filter(x=>x.valid),s=holding(trades);
    const sum=s.sumHold==null?"—":Math.floor(s.sumHold/60)+" 小时 "+s.sumHold%60+" 分";
    return '<div class="hold-summary" '+(click?act(()=>list(title||"持仓时长",trades.filter(x=>x.exc.match))):"")+'>'+
        (title?'<strong>'+esc(title)+'</strong>':"")+
        '<span>平均持仓时长 <b>'+duration(s.avgHold)+'</b></span><span>中位 '+duration(s.midHold)+'</span>'+
        '<span>累计 '+sum+'</span><small>估算覆盖 '+s.holdN+' / '+trades.length+' 笔</small></div>';
}
function rank(rows,dim){
    const data=split(rows,dim).sort((a,b)=>b.r-a.r);
    return rankedLines(data);
}
function rankedLines(data){
    const max=Math.max(.01,...data.map(g=>Math.abs(g.r)));
    return data.map(g=>'<div class="line" '+act(()=>list(g.name,g.rows))+'>'+row(esc(g.name)+' <small>'+g.n+' 笔 · 平均持仓 '+duration(g.avgHold)+'</small>',num(g.r," R"))+
    '<div class="bar" style="margin-top:8px"><i class="'+color(g.r)+'" style="width:'+Math.abs(g.r)/max*100+'%"></i></div></div>').join("");
}
function tradeSummary(s,extra){
    const {value:sharpe,days}=annualSharpe(valid,db.wallet.previousCloses);
    const help="年化夏普比率 · "+days+" 个自然日\n衡量每单位收益波动对应的平均超额收益。\n从筛选内首次到末次平仓，日收益率按当日净盈亏除以期初余额计算。出入金不算盈亏，无平仓日记 0。\n日均收益率 ÷ 日收益率样本标准差 × √365，无风险利率取 0。"+
        (sharpe==null?"\n平仓日期不足两天、期初余额无效或收益无波动时显示 —。":"");
    const detail='<span class="return-stats"><span>单笔期望 '+metricText(s.avg,sign(s.avg))+' R</span>'+
        '<span class="sharpe" data-point="'+esc(help)+'" aria-label="'+esc("年化夏普比率 "+fmt(sharpe)+"。"+help)+'">夏普比率 <strong>'+metricText(sharpe)+'</strong></span></span>';
    const balance=btn('<small>钱包余额 · USDT</small><b>'+fmt(+db.wallet.balance)+'</b><small>'+(Object.values(filters).some(Boolean)?"筛选内":"交易")+'净收益 <span class="'+color(s.net)+'">'+sign(s.net)+'&nbsp;U</span></small>',()=>desktopTabs.openPage("wallet"),"kpi balance-tile");
    const cumulative=tile("累计净 R",num(s.r," R"),detail,()=>list("有效订单",valid),spark(s.points.map(p=>p.sum)));
    const wins=tile("胜率",winRate(s.wr),metricText(s.w,s.w+" 盈")+" · "+metricText(-s.l,s.l+" 亏")+" · "+(s.n-s.w-s.l)+" 平",()=>list("盈利订单",valid.filter(x=>x.r>0)));
    const hold=tile("平均持仓时长",duration(s.avgHold),"中位 "+duration(s.midHold)+" · "+s.holdN+"/"+s.n+" 笔",()=>list("持仓时长",matched));
    return view==="home"?grid("kpis trade-summary home-summary",cumulative,extra,wins,hold,balance):
        grid("kpis trade-summary",balance,cumulative,wins,hold,extra);
}
function homeCosts(){
    const {fees,slip,total:cost,feeShare:share,gross,net}=costSummary(valid),suffix=" USDT";
    return card("交易成本",
        '<div class="cost-total"><small>总成本</small><b>'+adverse(cost,2,suffix)+'</b></div>'+
        '<div class="bar cost-bar"><i style="width:'+(share??0)*100+'%"></i><i style="width:'+(cost>0?1-share:0)*100+'%"></i></div>'+
        line('<i class="fee-key"></i>手续费<small>'+pct(share)+'</small>',num(-fees||0,suffix))+
        line('<i class="slip-key"></i>滑点<small>'+pct(share==null?null:1-share)+'</small>',num(-slip||0,suffix))+
        '<div class="cost-result">'+line("毛收益",num(gross,suffix))+
        line("净收益",num(net,suffix))+'</div>',
        btn("回撤&成本",()=>desktopTabs.openPage("risk"),"flat","arrow"));
}
const balanceAmount=v=>v==null?"—":fmt(v)+" U";
const cashDelta=v=>num(Math.abs(v)<.005?0:v," U");
function rangeNotes(d){
    if(d.status==="reordered")return "钱包顺序不同";
    if(d.status==="missing")return "缺少余额记录";
    return [d.deposits?"充值 "+balanceAmount(d.deposits):"",d.withdrawals?"出金 "+balanceAmount(d.withdrawals):"",
        Math.abs(d.otherNet)>=.005?"其他交易 "+num(d.otherNet," U"):""].filter(Boolean).join(" · ");
}
function rangeTile(label,value,a,d,drawdown,extra=""){
    const rows=a.slice(d.start,d.end),note=rangeNotes(d);
    const balances=balanceAmount(d.before)+(d.status==="ok"?" → ":" / ")+balanceAmount(d.after);
    const summary='<span class="range-value">'+metricText(drawdown?-1:d.r,value)+' '+cashDelta(d.net)+'</span>';
    const detail='<span class="balances"><span>'+balances+'</span>'+(drawdown?' <span>'+rows.length+' 笔</span>':'')+'</span>';
    const netLabel=Object.values(filters).some(Boolean)?"筛选内净盈亏":"区间净盈亏";
    const info='<p>'+esc(stamp(rows[0].endText))+' 至 '+esc(stamp(rows.at(-1).endText))+'　'+num(d.r," R")+'　'+
        netLabel+' '+cashDelta(d.net)+'　全账户余额 '+balances+(note?'　<span class="notice">'+note+'</span>':'')+'</p>';
    return tile(label,summary,detail,()=>list(label+(drawdown?"区间":""),rows,info),extra);
}
function drawdownTile(a,index,d,depth,current=false,extra=""){
    const label=current?"当前回撤":"最大回撤";
    if(!d)return tile(label,depth==null?"—":'<span class="range-value">0.00 R '+cashDelta(0)+'</span>',
        depth==null?"暂无平仓记录":"当前处于高点",null,extra);
    const range=rangeSummary(index,d.start,current?a.length:d.low);
    return rangeTile(label,fmt(depth)+" R",a,range,true,extra);
}
function home(){
    const s=stats(valid),a=timed(valid),path=curve(valid,unit==="净 R"?"r":"net");
    const maxTile=drawdownTile(a,walletIndex(a,db.wallet.entries),s.episodes[0],s.dd,false,spark(s.points.map(p=>-p.dd),"var(--fall)"));
    const summary=tradeSummary(s,maxTile);
    if(!s.n)return summary+empty("暂无有效交易。检查筛选，或从订单管理补录成交信息。");
    const best=[...valid].sort((x,y)=>y.r-x.r).slice(0,3);
    const win=valid.filter(x=>x.r>0), losers=valid.filter(x=>x.r<0);
    const gave=matched.filter(x=>x.exc.gap>=1),reversed=matched.filter(x=>x.exc.mfe>=1&&x.r<=0);
    let values=path.points.map(p=>({...p,y:mode==="回撤"?-p.dd:p.sum}));
    if(mode==="逐笔")values=values.slice(1).map(p=>({...p,y:unit==="净 R"?p.x.r:p.x.net}));
    if(mode==="滚动 20 笔") values=values.slice(20).map((p,i)=>({...p,y:(p.sum-path.points[i].sum)/20}));
    const tips=story("浮盈后转亏或保本","估算毛浮盈 ≥ 1R，净收益 ≤ 0",pill(reversed.length+" 笔",color(-reversed.length)),()=>list("先浮盈 ≥ 1R 后转亏或保本",reversed))+
        story("回吐 ≥ 1R","相对持仓最优价，含全程亏损单",pill(gave.length+" 笔",color(-gave.length)),()=>list("回吐 ≥ 1R",gave))+
        story("剔除净 R 最高的 "+best.length+" 笔","其余交易累计净 R",num(s.r-total(best,x=>x.r)," R"),()=>list("净 R 最高的订单",best));
    const cumulative=mode==="累计收益",suffix=unit==="净 R"?"R":money();
    const plot=mode==="滚动 20 笔"&&a.length<20?empty("至少需要 20 笔有平仓时间的交易"):
        chart([{name:mode+" · "+suffix,color:mode==="回撤"?"var(--fall)":null,a:a.length?values:[]}],
            {bar:mode==="逐笔",drawdown:cumulative?suffix:null});
    return summary+grid("grid home-panels",
        card(cumulative?"收益与回撤":"收益轨迹",plot+
            row(segments(["累计收益","回撤","逐笔","滚动 20 笔"],mode,v=>{mode=v;draw();}),'<small>按平仓时间 · '+a.length+' 笔</small>'),
            segments(["净 R","金额"],unit,v=>{unit=v;draw();})),
        homeCosts(),
        card("盈亏结构",grid("stack",
            '<div class="bar" style="height:13px"><i class="pos" style="width:'+s.w/s.n*100+'%"></i><i class="neg" style="width:'+s.l/s.n*100+'%"></i></div>',
            line("平均盈利",num(s.aw," R"),()=>list("盈利订单",win)),line("平均亏损",num(s.al," R"),()=>list("亏损订单",losers)),
            line("单笔期望 / 中位数",num(s.avg)+" / "+num(s.mid," R"),()=>desktopTabs.openPage("compare")),
            line("实际盈亏比",fmt(s.payoff)),line("盈利因子 · R",fmt(s.pf)))),
        card("出场原因 · 累计净 R",rank(valid,"出场原因"),btn("全部分组",()=>desktopTabs.openPage("compare"),"flat","arrow")),
        card("重点复盘",tips,btn("行情回放",()=>desktopTabs.openPage("market"),"flat","arrow")))+
        methodNote("行情覆盖 "+matched.length+" / "+valid.length+" 笔 · 统计口径",
            "1R 为每笔交易的初始风险金额。按首次触价估算成交，首尾分钟只取成交价。缺少平仓时间的交易不计入回撤和曲线。");
}
function orderTable(rows,cols,fn){
    if(!rows.length)return empty();
    return table(cols.map(c=>c[0]),rows.map(x=>tr(cols.map(c=>c[1](x)),()=>fn?fn(x):detail(x,rows))).join(""));
}
const standard=[["挂单时间",x=>stamp(x.openText)],["标的",x=>esc(x.symbol)],["方向",x=>pill(x.direction||"—",directionClass(x.direction))],["入场",x=>esc(x.entry_method)],["结果",x=>pill(x.status,color(x.r))],["净 R",x=>num(x.r)],["净收益",x=>num(x.net)],["出场",x=>esc(x.exit_reason||"—")]];
const excursionCols=[["等候 min",x=>fmt(x.exc.wait,0)],["持仓 min",x=>fmt(x.exc.minutes,0)],["MFE",x=>num(x.exc.mfe)],["MAE",x=>num(x.exc.mae==null?null:-x.exc.mae)],["回吐 R",x=>adverse(x.exc.gap)],["离场位置",x=>pct(x.exc.position)],["行情",x=>pill(x.exc.match||x.exc.reason,x.exc.match?"":"notice")]];
function list(title,rows,info=""){
    autoSyncMarket(rows);
    modal(title+" · "+rows.length+" 笔",()=>info+holdLine(rows,"",false)+orderTable(rows,[...standard,...excursionCols]),{className:"wide"});
    if(syncing&&rows.some(x=>x.exc.missingAt!=null))refreshMarketPanel=()=>list(title,rows,info);
}
function hitOrders(t,rows,result="全部",direction="全部方向"){
    const shown=rows.filter(x=>(result==="全部"||(result==="盈利"?x.r>0:x.r<=0))&&
        (direction==="全部方向"||x.direction===direction));
    modal("毛浮盈达到 "+t+"R 的订单",()=>grid("stack",
        grid("row",field("平仓结果",sel("hitResult",["全部","盈利","未盈利"],result)),
            field("交易方向",sel("hitDirection",["全部方向","做多","做空"],direction)),
            '<small>显示 '+shown.length+' / '+rows.length+' 笔 · 未盈利含保本和亏损</small>'),
        holdLine(shown,"",false),orderTable(shown,[...standard,...excursionCols])),{className:"wide"});
    $("#hitResult").onchange=$("#hitDirection").onchange=()=>hitOrders(t,rows,val("hitResult"),val("hitDirection"));
}
let contractGroup="全部";
const contractGroups=()=>uniq(Object.values(db.contracts));
let syncingWatchlist=false,watchlistNotice="";
function configureWatchlist(){
    modal("设置 TradingView 自选表",()=>grid("stack",
        field("公开自选表分享链接",inp("watchlistUrl",db.watchlistUrl,"url",'autocomplete="off"')),
        '<p>仅同步公开自选表中的 OKX USDT 永续合约及分组。校验通过后立即保存，移除已取消的合约，保留 BTC、默认标的、手动添加和有订单的合约。</p>',
        '<div id="watchlistError" role="alert" class="notice"></div>'),{
        className:"small-dialog",
        footer:()=>cancelDialog()+btn("校验并同步",()=>syncWatchlist(val("watchlistUrl")),"primary","sync")
    });
}
async function syncWatchlist(url){
    if(syncingWatchlist)return;
    const message=$("#watchlistError");
    if(message){
        message.textContent="正在校验并同步…";
        panel.querySelectorAll("input,button").forEach(el=>el.disabled=true);
    }
    syncingWatchlist=true;watchlistNotice="正在读取 TradingView 自选表…";draw();
    let result;
    try{
        result=await api("sync-watchlist",url===undefined?{}:{url});
        if(message?.isConnected)panel.close();
        contractGroup="全部";
        await load(false);
        const changes=[["新增",result.added],["移除",result.removed],["调整分组",result.moved],["额外保留",result.kept]];
        const summary=changes.map(([label,codes])=>label+" "+codes.length).join(" · ");
        const details=changes.filter(([,codes])=>codes.length).map(([label,codes])=>label+"　"+codes.join("、"));
        if(result.skipped)details.push("跳过 "+result.skipped+" 个不支持的标的");
        watchlistNotice=!details.length?"同步完成 · 共 "+result.count+" 个合约，无变动":'<details class="watchlist-result" '+(result.added.length+result.removed.length+result.moved.length?"open":"")+
            '><summary>同步完成 · 共 '+result.count+' 个合约　'+summary+(result.skipped?" · 跳过 "+result.skipped:"")+'</summary>'+
            details.map(text=>"<p>"+esc(text)+"</p>").join("")+"</details>";
    }catch(err){
        if(message?.isConnected){
            message.textContent=err.message;
            panel.querySelectorAll("input,button").forEach(el=>el.disabled=false);
        }
        watchlistNotice='<span class="notice">'+(result?"同步已保存，请重新打开工作台刷新列表。":"")+esc(err.message)+'</span>';
    }finally{
        syncingWatchlist=false;
        if(view==="contracts")draw();
        else toast("自选表同步"+(result?"完成":"失败")+"，可在合约管理查看结果");
    }
}
function contractPage(){
    const items=Object.entries(db.contracts),groupsInList=contractGroups();
    if(!groupsInList.includes(contractGroup))contractGroup="全部";
    const link=(url,label)=>'<a class="contract-link" target="_blank" rel="noopener noreferrer" href="'+url+'">'+label+' ↗</a>';
    pageHeading(nav.contracts,"OKX 永续 · "+items.length,
        [db.watchlistUrl?link(esc(db.watchlistUrl),"打开自选表"):"",
            syncingWatchlist?"":btn("设置链接",configureWatchlist,"flat","settings"),
            syncingWatchlist?'<button disabled>同步中…</button>':db.watchlistUrl?btn("同步 TradingView 自选表",()=>syncWatchlist(),"","sync"):"",
            btn("添加合约",()=>contractDialog(),"primary","plus")].join(""));
    const orders=groups(all,x=>x.instrument);
    const body=items.filter(([,group])=>contractGroup==="全部"||group===contractGroup).map(([code,group])=>{
        const inst=code+"-USDT-SWAP",symbol=code+"USDT.P",n=orders.get(inst)?.length||0;
        return tr(['<strong>'+symbol+'</strong>',pill(group),inst,n+" 笔",
            (markets.get(inst)?.size||0).toLocaleString(),
            link("https://cn.tradingview.com/chart/?symbol=OKX%3A"+symbol,"TradingView")+"　"+
            link("https://www.okx.com/zh-hans/trade-swap/"+inst.toLowerCase(),"OKX"),
            btn("记一笔",()=>edit(null,symbol),"flat emphasis")+btn("管理",()=>contractDialog(code,group,!n&&code!=="BTC"&&symbol!==db.settings.default_symbol),"flat")]);
    }).join("");
    page.innerHTML=card("自选合约",'<p>默认标的 '+esc(db.settings.default_symbol)+' · 新订单沿用上一笔标的</p>'+
        (db.watchlistUrl?'<p>同步会移除已取消的合约，保留 BTC、默认标的、手动添加和有订单的合约。</p>':"")+
        '<div id="watchlistStatus" role="status">'+watchlistNotice+'</div>'+
        table(["标的","分组","OKX 合约 ID","订单","分钟线","行情链接","操作"],body),
        segments(["全部",...groupsInList],contractGroup,g=>{contractGroup=g;draw();}));
}
function contractDialog(code="",group=contractGroups()[0],removable=false){
    async function save(remove){
        await api("contracts",{code:code||val("contractCode"),group:val("contractGroup"),remove});
        contractGroup="全部";watchlistNotice="";panel.close();await load();
    }
    modal(code?"管理合约":"添加合约",()=>grid("stack",
        field("标的简称或 OKX 永续代码",inp("contractCode",code,"text",code?"readonly":'placeholder="例如 ETH 或 ETHUSDT.P"')),
        field("分组",sel("contractGroup",contractGroups(),group)),
        removable?"":"<small>BTC、默认标的和已有订单的合约保留在列表中</small>"),{
        className:"small-dialog",
        footer:()=>(removable?btn("移除合约",()=>save(true),"flat notice"):"")+cancelDialog()+btn("保存合约",()=>save(false),"primary")
    });
}
function marketPage(){
    const missing=valid.filter(x=>!x.exc.match),waited=matched.filter(x=>x.exc.wait>0),near=matched.filter(x=>x.exc.best-x.grossR<1e-8);
    const samples={"全部有效":[...valid].sort((a,b)=>a.start-b.start),"有行情":matched,"待核对":missing,"接近极值":matched.filter(x=>x.exc.position>=.9),"回吐最多":[...matched].sort((a,b)=>b.exc.gap-a.exc.gap),"撤单触价":filtered.filter(x=>x.entry_status&&x.exc.fill!=null)};
    const rows=samples[marketMode];
    return card("行情缓存　"+pill("OKX 永续 · "+markets.size+" 个合约","emphasis"),
            methodNote(barCount.toLocaleString()+" 根分钟线 · 同步范围与成交估算",
                "按全部订单的合约和日期同步全天行情（"+db.settings.time_zone+"），单笔最长 7 天。入场按首次触价估算，平仓优先匹配记录所在分钟，整分记录也检查前一分钟。"),
            grid("row",'<small role="status" id="syncStatus">'+esc(syncStatus)+'</small>',
                btn(syncing?"同步中…":"同步 OKX 行情",()=>syncMarket(),"","sync").replace("<button",syncing?"<button disabled":"<button")))+
        kpis(tile("可分析 / 全部",matched.length+" / "+valid.length,missing.length+" 笔未纳入行情统计",()=>list("待核对",missing)),
        tile("平均最大有利波动",metricText(mean(matched,x=>x.exc.mfe))+" R","MFE · 保守下限",()=>list("有利波动",matched)),
        tile("平均最大不利波动",adverse(mean(matched,x=>x.exc.mae))+" R","MAE · 幅度下限",()=>list("不利波动",matched)),
        tile("离场价触及区间最优价",near.length+" 笔","含首尾分钟 · 保守范围内 "+matched.filter(x=>x.exc.gap<1e-8).length+" 笔",()=>list("区间极值离场",near)))+
        card("离场质量",holdLine(rows,"",false)+orderTable(rows,[...standard.slice(0,3),standard[5],...excursionCols.filter(([key])=>key!=="行情")])+
        '<p>等候超过 0 分钟 '+waited.length+' 笔 · 接近极值为离场位置 ≥ 90%。撤单触价不代表成交。</p>'+
        methodNote("离场位置与波动估算","离场位置 =（毛 R + MAE）÷（MFE + MAE）。100% 表示估算范围内最优，无法证明真实逐笔极值。MFE、MAE 和回吐按完整中间分钟和两端成交价估算，均未扣除成本。"),
        segments(Object.keys(samples),marketMode,v=>{marketMode=v;draw();})) + excursionReport();
}
let syncing=false,syncStatus="",marketMode="全部有效",refreshMarketPanel=null;
const retryAfter=new Map();
let checkAfterSync=false;
function autoSyncMarket(rows){
    const now=Date.now(),last=floorMin(now)-MIN,needed=new Map();
    for(const x of rows){
        if(x.exc.missingAt==null||x.exc.missingAt>last)continue;
        const index=markets.get(x.instrument);
        for(let t=x.exc.missingAt;t<=Math.min(last,x.end);t+=MIN){
            if(index?.has(t))continue;
            const day=Math.floor((t+offset)/MARKET_DAY)*MARKET_DAY-offset;
            const key=x.instrument+":"+day;
            if((retryAfter.get(key)??0)<=now)needed.set(key,[x.instrument,day]);
            t=day+MARKET_DAY-MIN;
        }
    }
    if(!needed.size)return;
    if(syncing){checkAfterSync=true;return;}
    void syncMarket([...needed.values()]);
}
async function syncMarket(requested){
    if(syncing)return;
    const base=markets;
    if(!db.days.length)return toast("暂无可同步的订单，请检查合约管理、订单日期和跨度");
    const targets=requested||db.days;
    syncing=true;syncStatus=requested?"正在自动补齐分钟线":"正在检查本地缓存";
    if(view==="market")draw();
    let timer,done=false;
    async function progress(){
        try{
            const p=await api("progress");
            if(!done&&p){
                syncStatus="正在同步 "+p;
                if($("#syncStatus"))$("#syncStatus").textContent=syncStatus;
            }
        }catch{/* The sync request reports the final result. */}
        if(!done)timer=setTimeout(progress,2000);
    }
    timer=setTimeout(progress,1000);
    try{
        const rows=await api("sync",requested?{days:requested,partial:true}:{});
        // Reload if orders, the time zone or research changed the cache during download.
        const incomplete=rows.days && (rows.days.length!==targets.length || rows.errors.length);
        await refreshMarket(incomplete?null:rows,base);
        const gaps=targets.filter(([inst,start])=>{
            if(start+MARKET_DAY>Date.now())return false;
            const index=markets.get(inst);
            for(let t=start;t<start+MARKET_DAY;t+=MIN)if(!index?.has(t))return true;
            return false;
        });
        syncStatus="已缓存 "+barCount.toLocaleString()+" 根";
        if(rows.errors.length)syncStatus+=" · "+rows.errors.length+" 项失败："+rows.errors[0];
        else if(gaps.length)syncStatus+=" · "+gaps.length+" 项缺线："+gaps[0][0]+" "+local(gaps[0][1]).slice(0,10);
        else if(!barCount)syncStatus="未取得已完成的分钟线，请核对订单日期";
    }catch(err){
        syncStatus=err.message;
        try{await refreshMarket();}catch{/* Keep the last usable candles. */}
    }finally{
        done=true;clearTimeout(timer);syncing=false;
        for(const [inst,day] of targets)retryAfter.set(inst+":"+day,Date.now()+MIN);
        if(checkAfterSync){checkAfterSync=false;autoSyncMarket(all);}
        if(["market","home","compare","behavior","contracts","calendar","orders","new","entry"].includes(view))draw();
        if(panel.open)refreshMarketPanel?.();
        if(!requested&&(view!=="market"||panel.open))toast(syncStatus);
    }
}

let replay=null,replayChart=null;
function clearReplay(){stopPlay();replayChart?.destroy();replayChart=null;replay=null;}
function chartPrefs(){
    return {mode:db.preferences.chartMode??5,ma:db.preferences.chartMA===true,onLayout:changes=>{
        Object.assign(db.preferences,changes);
        api("preferences",changes).catch(err=>toast(err.message));
    }};
}
function local(t){return t==null?"—":new Date(t+offset).toISOString().slice(0,16).replace("T"," ");}
function stopPlay(){
    clearInterval(playTimer);playTimer=null;
    const b=$("#play");if(b)b.innerHTML=icon("play")+"播放";
}
function startPlay(){
    stopPlay();
    const end=Math.min(replay.max,Math.max(floorMin(replay.x.end),replay.researchAt??0));
    if(replay.until>=end)seek(replay.min);
    if(replay.until>=end)return toast("此段只有一分钟，暂无下一根 K 线");
    $("#play").textContent="暂停";
    playTimer=setInterval(()=>{
        seek(replay.until+MIN);
        if(replay.until>=end)stopPlay();
    },+val("speed"));
}
const marketPrice=v=>Number(v).toLocaleString("en-US",{maximumSignificantDigits:8});
function paintReplay(){
    if(!replay||!$("#candles"))return;
    const {x,until}=replay;
    const current=replay.index.get(until);
    const active=x.valid&&x.exc.fill!=null&&until>=x.exc.fill&&until<(x.exc.exit??floorMin(x.end));
    const floating=active&&current?(current[4]-x.entry_price)*(x.direction==="做多"?1:-1)/x.price_risk:null;
    $("#running").innerHTML=!current?"此分钟缺少行情":floating!=null?"估算浮动 "+num(floating," R"):until<floorMin(x.end)?"等待 / 未确认":"回看";
    panel.classList.toggle("playing",until<floorMin(x.end));
    $("#cursor").textContent=local(until);$("#scrub").value=until;
    paintTimeline();
    replayChart?.update({until});
}
function paintTimeline(){
    const box=$("#decisionTimeline");if(!replay||!box)return;
    const {x,min,until}=replay,orders=replay.entries||[];
    const events=[{time:min,label:"挂单"},{time:x.exc.fill,label:"估算触价"},
        {time:replay.researchAt,label:replay.researchLabel},
        ...orders.map((s,i)=>({time:s.time,label:(s.stage||"观察")+" · "+s.action,index:i})),
        {time:floorMin(x.end),label:x.entry_status?"撤单":"记录离场"}].filter(s=>s.time!=null&&s.time<=until).sort((a,b)=>a.time-b.time);
    box.innerHTML=events.map((s,i)=>`<button type="button" data-go="${i}" class="${s.index!=null?"authored":""}"><b>${local(s.time).slice(11)}</b> ${esc(s.label)}</button>`).join("");
    box.onclick=ev=>{
        const hit=ev.target.closest("[data-go]");if(!hit)return;
        const s=events[+hit.dataset.go];stopPlay();
        if(s.index!=null)ResearchUI.quick(x,orders[s.index]);else seek(s.time);
    };
    const list=$("#orderDecisions");
    if(list)for(const b of list.querySelectorAll("[data-idx]"))b.hidden=orders[+b.dataset.idx]?.time>until;
}
function seek(t){
    if(!replay)return;
    replay.until=Math.max(replay.min,Math.min(replay.max,t));paintReplay();
    if(replay.until===replay.max)stopPlay();
}
function detailMarket(x,study){
    stopPlay();replay=null;
    const e=x.exc;
    const index=study?.index??markets.get(x.instrument);
    const path=study?.outcome;
    const researchAt=path?.touch??path?.ambiguousAt;
    const researchLabel=path?.first==="TP"?"先触止盈":path?.first==="SL"?"先触止损":"顺序待核";
    const has=x.start!=null&&x.end!=null&&x.end>=x.start&&index?.has(floorMin(x.start))&&x.end-x.start<=7*MARKET_DAY;
    if(has){
        const min=floorMin(x.start),end=floorMin(x.end);
        // Scan the chart window in time order, independent of cache size and insertion order.
        const windowBars=[];
        const last=study?.bars.at(-1)?.[0]??end+60*MIN;
        for(let t=min-401*60*MIN;t<=last;t+=MIN){
            const bar=index.get(t);
            if(bar)windowBars.push(bar);
        }
        const max=windowBars.at(-1)[0];
        replay={x,min,max,index,until:Math.min(study?.focus??end,max),bars:windowBars,researchAt,researchLabel};
    }
    function jump(t){
        stopPlay();seek(t);
        if(t>replay.max)toast("本地行情只到 "+local(replay.max));
    }
    const tool=has?grid("stack replay-main",
            '<div id="orderChart"></div>',
            '<div class="controls">'+btn("挂单",()=>jump(replay.min))+btn("−1m",()=>jump(replay.until-MIN))+
            btn("播放",()=>playTimer?stopPlay():startPlay(),"primary","play").replace("<button",'<button id="play"')+
            btn("+1m",()=>jump(replay.until+MIN))+inp("scrub",replay.until,"range",'min="'+replay.min+'" max="'+replay.max+'" step="60000" aria-label="回放位置"')+
            choiceField("speed",[["750","1×"],["250","3×"],["90","8×"]],"750","播放速度")+
            btn("离场",()=>jump(study?.outcome?.exit??floorMin(x.end)))+btn("+30m",()=>jump(floorMin(x.end)+30*MIN))+
            (researchAt!=null?btn(researchLabel,()=>jump(researchAt),"emphasis"):"")+'</div>',
            '<div class="decision-timeline" id="decisionTimeline" aria-label="决策时间线"></div>',
            row('<div class="row"><strong id="cursor"></strong><small>'+esc(db.settings.time_zone)+'</small><span id="running"></span></div>',
                '<details class="lc-help"><summary>图表操作与成交口径</summary><p>滚轮缩放，拖动平移。拖动价格轴调节纵向比例，双击复位。点击图表后用左右键步进。趋势线和量距各点两次。圆点标出区间有利与不利极值，竖线标出挂单、首次触价和离场，无标记的灰色竖虚线表示分钟缺口。浮动未扣成本，每步显示该分钟收盘后的行情，1h 按 UTC 整点聚合。画线仅在本机保留。</p></details>')):"";
    let reason=e.reason;
    if(e.missingAt!=null){
        if(e.missingAt>=floorMin(Date.now()))reason="等待分钟线收盘";
        else reason=syncing?"正在自动补齐分钟线…":"已尝试同步，分钟线仍不完整";
    }
    return row('<small>挂单 '+stamp(x.openText)+'<span class="outcome">　 ·　估算触价 '+local(e.fill)+'　 ·　平仓 / 撤单 '+stamp(x.endText)+'</span></small>',
                '<span class="outcome">'+pill(e.match?"平仓匹配 · "+e.match:reason,e.match?"emphasis":"notice")+'</span>')+tool+
            (path?grid("entry-path outcome",pill(path.reason,path.first==="TP"?"pos":path.first==="SL"?"neg":""),
                researchAt==null?"":'<small>'+local(researchAt)+'</small>',
                path.plannedR==null?"":'<span>初始计划 '+num(+path.plannedR," R")+'　实际差额 '+num(+path.deltaR," R")+'</span>'):"")+
            (!has?empty("暂时无法回放。"+esc(reason||"请检查挂单时间与本地行情。")):"")+
            (e.match?'<div class="outcome">'+kpis(tile("MFE · 最大有利波动",metricText(e.mfe,fmt(e.mfe)+" R"),"区间上限 "+metricText(e.best)+" R · "+local(e.peakTime).slice(11)+" @ "+marketPrice(e.bestPrice)),
                tile("MAE · 最大不利波动",adverse(e.mae,2," R"),"区间上限 "+adverse(e.worst)+" R · "+local(e.troughTime).slice(11)+" @ "+marketPrice(e.worstPrice)),
                tile("离场位置",pct(e.position),"从最优价回吐 "+adverse(e.gap)+"–"+adverse(e.best-x.grossR)+" R"),
                tile("离场后 30 分钟",num(e.after," R"),"基于原方向 · 相对出场价"))+'</div>':"");
}
function detail(x,rows=valid,study=null){
    if(study?.bars.length){
        study.index=new Map(study.bars.map(bar=>[bar[0],bar]));
        x={...x,exc:excursion(x,study.index),entryTouch:study.outcome?.touch,firstLevel:study.outcome?.first};
    }else{
        study=null;updateExcursion(x);
        autoSyncMarket([x]);
    }
    const navigate=study?.open??detail;
    const review=reviewEditor(x.inputs);
    if(!rows.some(r=>r.id===x.id))rows=[x];
    const i=rows.findIndex(r=>r.id===x.id);
    const togglePlan=async ev=>{
        const b=ev.target.closest("button"),hidePlan=!panel.classList.contains("plan-hidden");
        db.preferences=await api("preferences",{hidePlan});
        if(!b.isConnected)return;
        panel.classList.toggle("plan-hidden",hidePlan);b.textContent=hidePlan?"展开计划":"收起计划";
    };
    const duration=()=>line("等待 / 估算持仓",fmt(x.exc.wait,0)+" / "+fmt(x.exc.minutes,0)+" 分");
    const plan=()=>card("挂单计划",line("入场",esc(x.entry_price||"—"))+
        line("初始止损",metricText(-Number(x.stop_loss),esc(x.stop_loss||"—")))+line("初始止盈",metricText(Number(x.take_profit),esc(x.take_profit||"—")))+
        line("计划盈亏比 / 止损幅度",fmt(x.planned_rr)+" / "+pct(x.stop_ratio))+
        line("风险金额",fmt(x.risk)+" "+money())+
        '<div class="decision-short" id="orderDecisions"></div>',
        x.instrument?btn("记决策",()=>ResearchUI.quick(x),"flat","plus"):"");
    const accounting=()=>card("订单与成交",
        line("入场 / 离场",esc(x.entry_price||"—")+" / "+esc(x.exit_price||"—"))+
        line("止损 / 止盈",metricText(-Number(x.stop_loss),esc(x.stop_loss||"—"))+" / "+metricText(Number(x.take_profit),esc(x.take_profit||"—")))+
        (x.issuedKnown===false?line("订单 #"+x.serial,"开单档位与版本未留存"):
            line("订单 #"+x.serial+" · 规则 V"+x.ruleVersion,x.tier?tierName(x.tier):"历史风险"))+
        line(columns.positionCoin,positionText(x,"positionCoin"))+line(columns.positionU,positionText(x,"positionU"))+
        line("毛收益 / 净收益",num(x.gross)+" / "+num(x.net))+
        line("手续费 / 滑点 (USDT)",adverse(x.fees,4)+" / "+adverse(x.slippage,4))+
        '<div id="detailDuration">'+duration()+'</div>'+
        '<details><summary>费率快照与成交明细</summary>'+Object.entries(x.rates).map(([k,v])=>line(k,esc(v))).join("")+
        line("入场 / 出场类型",esc(x.entry_type)+" / "+esc(x.exit_type))+line("名义价值",fmt(x.entry_value)+" / "+fmt(x.exit_value))+
        line("开仓 / 平仓手续费 (USDT)",adverse(x.entry_fee,4)+" / "+adverse(x.exit_fee,4))+line("开仓 / 平仓滑点 (USDT)",adverse(x.entry_slippage,4)+" / "+adverse(x.exit_slippage,4))+'</details>'+
        '<p class="notice">'+esc(x.errors.join(" "))+'</p>');
    const save=async ev=>{
        const button=ev.target.closest("button");
        button.disabled=true;
        try{
            const saved=await api("journal",{id:x.id,revision:x.updated_at,inputs:review.read()});
            Object.assign(x.inputs,saved.review);Object.assign(x,saved.review,{updated_at:saved.revision});
            try{await load();}
            catch(error){return toast("复盘已保存，刷新失败。"+error.message);}
            toast("已保存复盘");
        }finally{button.disabled=false;}
    };
    const reconsider=event=>{
        if(review.changed()&&!confirm("复盘记录有未保存的更改。放弃更改，重新判断？"))return;
        return ResearchUI.single(x,event.target.closest("button"));
    };
    modal("#"+x.serial+"　"+(x.symbol||"未填标的")+"　"+x.direction+" · "+x.entry_method,()=>{
        return grid("stack",row(grid("row",btn("‹ 上一笔",()=>navigate(rows[(i-1+rows.length)%rows.length],rows)),(i+1)+" / "+rows.length,btn("下一笔 ›",()=>navigate(rows[(i+1)%rows.length],rows)),
                '<span class="outcome">'+pill(x.status,color(x.r))+" "+num(x.r," R")+'</span>'),
            grid("row",x.instrument&&x.start!=null?btn("重新判断",reconsider,"","training"):"",
                x.instrument?btn("找相似",()=>ResearchUI.related(x),"","compare"):"",
                btn(db.preferences.hidePlan?"展开计划":"收起计划",togglePlan,"flat"),
                btn("编辑",()=>edit(x)),btn("删除",()=>removeOrder(x),"flat notice"))),
            '<div class="order-workspace"><div id="detailMarket" class="stack">'+detailMarket(x,study)+'</div>'+
            '<div class="order-review stack">'+plan()+'<div class="outcome">'+
            card("复盘记录",grid("stack",review.fields,btn("保存复盘",save,"primary")))+'</div></div></div>',
            grid("outcome duo account-rail",accounting(),
                x.screenshots.length?card("原始截图",grid("detail-shots",...x.screenshots.map((src,j)=>'<div class="shot" '+act(()=>photo(x,j))+'><img alt="截图无法读取" src="thumb/'+esc(src)+'"></div>'))):""));
    },{className:"wide order-detail"});
    panel.classList.toggle("plan-hidden",!!db.preferences.hidePlan);
    review.bind();bindReplay();
    ResearchUI.orderDecisions(x);
    // Keep typed review values and the currently selected order during a price refresh.
    if(!study&&x.exc.missingAt!=null)refreshMarketPanel=()=>{
        updateExcursion(x);
        scope="panel";clearReplay();
        $("#detailMarket").innerHTML=detailMarket(x);
        scope="page";
        $("#detailDuration").innerHTML=duration();
        bindReplay();
        ResearchUI.orderDecisions(x);
        if(x.exc.missingAt==null)refreshMarketPanel=null;
    };
}
function bindReplay(){
    if(!replay)return;
    const {x,bars,until}=replay;
    const el=$("#orderChart");
    let rev=0,loading=true,broken=false;
    let chain=api("study",{op:"get-marks",order:x.id}).then(saved=>{
        rev=saved.rev;
        if(el.isConnected&&saved.symbol===x.inputs.symbol&&saved.entry===x.inputs.entry_time){
            chart.lines=saved.lines;chart.paint();
        }
        loading=false;
    }).catch(err=>{broken=true;toast(err.message);});
    const chart=replayChart=new LabChart(el,{...chartPrefs(),trade:x,local,until,bars,risk:+x.price_risk,
        chartId:"candles",seek:n=>{stopPlay();seek(replay.until+n*MIN);},
        onMarks:lines=>{
            if(loading||broken){toast("画线未保存，请重新打开此订单。");return;}
            chart.busy=true;
            chain=chain.then(async()=>{
                if(broken)return;
                const saved=await api("study",{op:"marks",order:x.id,lines,rev});
                rev=saved.rev;
            }).catch(err=>{broken=true;toast(err.message);}).finally(()=>{chart.busy=false;chart.penStatus();});
        }});
    paintReplay();$("#scrub").oninput=()=>{stopPlay();seek(+val("scrub"));};
    $("#speed").onchange=()=>{if(playTimer)startPlay();};
}
function photo(x,j){
    const src=x.screenshots[j],count=x.screenshots.length;
    renderDialog(zoom,"交易截图",()=>'<div id="photo"><img draggable="false" alt="截图不存在" src="image/'+esc(src)+'"></div>',{
        className:"photo-viewer",
        toolbar:()=>grid("row",btn("上一张",()=>photo(x,(j+count-1)%count)),(j+1)+" / "+count,
            btn("下一张",()=>photo(x,(j+1)%count)),btn("原始尺寸",()=>resize(1)),btn("适应窗口",()=>photo(x,j)))
    });
    zoom.onclose=()=>{
        if(zoom.open)return;
        actions.zoom.clear();zoom.replaceChildren();zoom.onclose=null;
    };
    const box=$("#photo"),img=box.firstChild;
    function resize(z){img.style.cssText="max-width:none;max-height:none;width:"+img.naturalWidth*Math.min(6,Math.max(.1,z))+"px";}
    box.onwheel=e=>{e.preventDefault();resize(img.clientWidth/img.naturalWidth*(e.deltaY<0?1.18:.85));};
    box.onpointerdown=e=>box.setPointerCapture(e.pointerId);
    box.onpointermove=e=>{if(e.buttons){box.scrollBy(-e.movementX,-e.movementY);}};
}

let hourStep=4;
const metrics={"平均 R":"avg","累计 R":"r","胜率":"wr","笔数":"n","最大回撤 R":"dd","平均成本 R":"avgCost","平均持仓时长":"avgHold"};
function compare(){
    const {first,second,minimum,rankBy}=desktopTabs.context.grouping??={first:"入场方式",second:"交易方向",minimum:1,rankBy:"avg"};
    const dimensionsList=Object.keys(dimensions);
    return card("分组条件",grid("quad",field("主维度",sel("first",dimensionsList,first)),field("交叉维度",sel("second",dimensionsList.filter(v=>v!==first),second,"不拆分")),
        field("最少样本",inp("min",minimum,"number",'min="1" step="1" required')),field("降序排列",sel("rank",Object.keys(metrics),Object.keys(metrics).find(k=>metrics[k]===rankBy)))),
        btn("重置条件",()=>{delete desktopTabs.context.grouping;draw();},"flat"))+
        '<div class="grid" id="comparison"></div>';
}
function bindComparison(){
    const group=desktopTabs.context.grouping;
    const input=$("#min"),results=$("#comparison");
    function update(focus){
        actions.comparison.clear();
        scope="comparison";
        try{results.innerHTML=input.validity.valid?comparisonResults(group):empty("最少样本请填写大于零的整数");}
        finally{scope="page";}
        if(focus)$("#"+focus+" .tl-select")?.focus({preventScroll:true});
    }
    input.oninput=()=>{if(input.validity.valid)group.minimum=input.valueAsNumber;update();};
    for(const id of ["first","second","rank"]){
        $("#"+id).onchange=()=>{
            group.first=val("first");
            group.second=val("second")===group.first?"":val("second");
            group.rankBy=metrics[val("rank")];group.baseA=group.baseB="";
            draw();$("#"+id+" .tl-select").focus({preventScroll:true});
        };
    }
    results.onchange=e=>{
        const id=e.target.id;
        if(id!=="pickA"&&id!=="pickB")return;
        const a=val("pickA"),b=val("pickB");
        [group.baseA,group.baseB]=a===b?[group.baseB,group.baseA]:[a,b];
        update(id);
    };
    update();
}
function comparisonResults(group){
    const {first,second,minimum,rankBy,baseA,baseB}=group;
    const buckets=compareGroups(valid,first,second,minimum,rankBy);
    if(!buckets.length)return empty("没有达到 "+minimum+" 笔的分组，请降低最少样本或选择不拆分");
    const options=buckets.map(x=>[x.key,x.name]);
    const a=buckets.find(g=>g.key===baseA)||buckets[0];
    const b=buckets.find(g=>g.key===baseB&&g!==a)||buckets.findLast(g=>g!==a);
    group.baseA=a.key;group.baseB=b?.key||"";
    const duel=[["样本","n"],["单笔期望 R","avg"],["胜率","wr"],["净 R 中位数","mid"],["最大回撤 R","dd"],["盈利因子","pf"]];
    function side(g,id){
        const label=id==="pickA"?"A 组":"B 组";
        return grid("stack",row(grid("row",pill(label),choiceField(id,options,g.key,label)),btn(g.n+" 笔明细",()=>list(g.name,g.rows),"flat","arrow")),
            '<div><small>累计净 R</small><div class="big">'+num(g.r," R")+'</div></div>',...duel.map(([label,key])=>{
                const v=g[key];
                if(key==="wr")return line(label,winRate(v));
                if(key==="dd")return line(label,adverse(v));
                return line(label,["avg","mid"].includes(key)?metricText(v):fmt(v,key==="n"?0:2));
            }),
            line("平均持仓时长",duration(g.avgHold)+" · "+g.holdN+"/"+g.n+" 笔",()=>list(g.name,g.rows)),
            '<details><summary>按盈亏查看持仓时长</summary>'+line("盈利单",duration(g.winHold))+line("亏损单",duration(g.lossHold))+'</details>');
    }
    const duelCard=b?card("两组对照",grid("duo",side(a,"pickA"),side(b,"pickB")),btn("交换 A / B",()=>{
        [group.baseA,group.baseB]=[group.baseB,group.baseA];draw();
    })):empty("仅 1 组符合条件，可调整维度或降低最少样本。");
    return duelCard+card("所有分组 · "+buckets.length+" 组",table(["分组","笔数","平均持仓时长","覆盖","均盈持仓","均亏持仓","平均 R","累计 R","胜率","盈利因子","均盈 R","均亏 R","最大回撤 R","平均成本 R","净收益","平均 MFE","平均 MAE"].map(h=>metrics[h]===rankBy?h+" ↓":h),
            buckets.map(g=>tr([esc(g.name)+(g.n<5?" ◇":""),g.n,duration(g.avgHold),g.holdN+"/"+g.n,duration(g.winHold),duration(g.lossHold),num(g.avg),num(g.r),winRate(g.wr),fmt(g.pf),metricText(g.aw),metricText(g.al),adverse(g.dd),adverse(g.avgCost),num(g.net),
                ...["mfe","mae"].map(k=>(k==="mfe"?metricText:adverse)(mean(g.rows.filter(x=>x.exc.match),x=>x.exc[k])))],()=>list(g.name,g.rows))).join(""))+
            '<p>◇ 少于 5 笔 · 多标签订单可跨组计数 · 区间含下限、不含上限</p>'+
            methodNote("持仓时长与波动口径","持仓时长从首次触价算至匹配的平仓分钟。MFE / MAE 只统计行情匹配的订单。"));
}
function behavior(){
    const rows=valid.filter(x=>x.day),hours=Array.from({length:24/hourStep},(_,i)=>i*hourStep);
    const boxes=[...weekdays.slice(1),weekdays[0]].map(day=>hours.map(h=>rows.filter(x=>x.weekday===day&&x.hour>=h&&x.hour<h+hourStep)));
    const max=Math.max(.01,...boxes.flat().map(a=>Math.abs(mean(a,x=>x.r))));
    const heat='<div class="heat" style="grid-template-columns:44px repeat('+hours.length+',1fr)"><small></small>'+hours.map(h=>'<small>'+h+'时</small>').join("")+
        boxes.map((line,i)=>'<small>'+weekdays[(i+1)%7]+'</small>'+line.map(a=>{
            if(!a.length)return '<div style="background:var(--inner)">·</div>';
            const v=mean(a,x=>x.r);
            return '<div '+act(()=>list("该时段订单",a))+'>'+num(v)+'<small>'+a.length+' 笔</small><small>'+duration(holding(a).avgHold)+'</small>'+
                '<i aria-hidden="true" class="'+color(v)+'" style="width:'+Math.abs(v)/max*90+'%"></i></div>';
        }).join("")).join("")+'</div>';
    const wait=valid.filter(x=>x.exc.wait!=null);
    const loss=valid.filter(x=>x.precedingLosses>=2);
    const prior=valid.filter(x=>x.prior==="亏损"&&x.gap<=15);
    const withPrior=valid.filter(x=>x.gap!=null);
    const panel=(dimension,sample,sortBy,title=dimension)=>{
        const data=split(sample,dimension);
        if(!data.length)return card(title,empty("暂无可比较的订单"),pill("本笔胜率"));
        if(sortBy)data.sort((a,b)=>sortBy(a)-sortBy(b));
        return card(title,data.map(g=>
        '<div class="line" '+act(()=>list(title+" · "+g.name,g.rows))+'>'+
        row('<strong>'+esc(g.name)+'</strong>','<span>盈利 '+metricText(g.w,g.w)+' / '+g.n+' 笔　<strong>'+winRate(g.wr)+'</strong></span>')+
        '<div class="bar win-rate"><i class="pos" style="width:'+g.wr*100+'%"></i></div>'+
        row('<small>平均持仓 '+duration(g.avgHold)+'</small>',num(g.r," R"))+'</div>').join(""),pill("本笔胜率"));
    };
    return kpis(tile("连亏 ≥ 2 笔后挂单",num(mean(loss,x=>x.r)," R"),loss.length+" 笔 · 平均持仓 "+duration(holding(loss).avgHold),()=>list("连亏后挂单",loss)),
        tile("亏损后 15 分钟内",num(mean(prior,x=>x.r)," R"),prior.length+" 笔 · 平均持仓 "+duration(holding(prior).avgHold),()=>list("亏损后快速再挂单",prior)),
        tile("等待触价中位数",fmt(median(wait.map(x=>x.exc.wait)),1)+" 分","首次触价估算",()=>list("等候成交",wait)),
        tile("估算持仓中位数",fmt(median(matched.map(x=>x.exc.minutes)),1)+" 分",matched.length+" 笔行情匹配",()=>list("持仓时间",matched)))+
        holdLine(valid)+card("挂单时段 · 单笔期望 R",heat+'<p>每格显示期望 R、笔数和平均持仓时长 · '+esc(db.settings.time_zone)+'</p>',segments([2,4,6],hourStep,v=>{hourStep=v;draw();}))+
        grid("trio",
            panel("前笔结果",withPrior),
            panel("当日第几笔",valid,g=>g.rows[0].nth??Infinity,"当日挂单顺序"),
            panel("距前次平仓",withPrior,g=>g.rows[0].gap))+
        methodNote("胜率与挂单顺序","胜率 = 盈利笔数 ÷ 有效笔数（含保本）。前笔取本次挂单前最近一笔已平仓交易。无前笔时不计入结果与间隔统计。当日序号按全库有效挂单时间排列。");
}
let costBandUnit="USDT";
function risk(){
    const a=timed(valid),s=stats(valid),points=s.points.slice(1),index=walletIndex(a,db.wallet.entries);
    const current=s.episodes.find(d=>d.recovered==null),streak=streakRanges(a),totals=costSummary(valid);
    const streakTile=(label,span)=>{
        if(!span)return tile(label,"0 笔","—");
        const {start,end}=span,d=rangeSummary(index,start,end,"streak");
        return rangeTile(label,(end-start)+" 笔",a,d,false);
    };
    const flips=valid.filter(x=>x.gross>0&&x.net<=0);
    const dist=groups(valid,x=>bin(x.r,[-1,0,1,2,3],["< −1","−1 至 0","0 至 1","1 至 2","2 至 3","≥ 3"]));
    const cost=x=>x.fees+x.slippage, costs=[...valid].sort((a,b)=>cost(b)-cost(a));
    const explain="按实际平仓价计算，毛收益大于 0，扣除开平仓手续费和滑点后净收益小于或等于 0。\n持仓期间曾有浮盈、平仓时毛收益已不为正的订单不计入。";
    const info='<span class="info" role="img" aria-label="'+esc(explain)+'" data-point="'+esc(explain)+'">i</span>';
    const breakdown=(title,rows)=>modal(title+" · "+rows.length+" 笔",()=>orderTable(rows,[
        ...standard.slice(0,3),["毛收益 (USDT)",x=>num(x.gross)],["手续费 (USDT)",x=>adverse(x.fees,4)],["滑点 (USDT)",x=>adverse(x.slippage,4)],
        ["总成本 (USDT)",x=>adverse(cost(x),4)],["净收益 (USDT)",x=>num(x.net)],standard[4]]),{className:"wide"});
    const episodes=s.episodes.map(d=>{
        const range=rangeSummary(index,d.start,d.low),note=rangeNotes(range);
        return tr([(d.start?stamp(a[d.start-1].endText):"起始")+"<br>"+balanceAmount(range.before),
            stamp(a[d.low-1].endText)+"<br>"+balanceAmount(range.after),num(-d.depth),cashDelta(range.net)+(note?'<br><small>'+note+'</small>':""),
            d.low-d.start,d.recovered?stamp(a[d.recovered-1].endText):"未修复",d.recovered?(d.recovered-d.low)+" 笔":"—",
            duration(holding(a.slice(d.start,d.recovered)).avgHold)],()=>list("回撤至修复",a.slice(d.start,d.recovered)));
    }).join("");
    return grid("kpis risk-summary",drawdownTile(a,index,current,points.at(-1)?.dd,true),
        streakTile("最长连盈",streak.win),streakTile("最长连亏",streak.loss),
        tile("总成本",adverse(totals.total,2," USDT"),"手续费 "+adverse(totals.fees)+"　滑点 "+adverse(totals.slip),()=>breakdown("按总成本降序",costs)),
        tile("毛盈转平或亏损 "+info,flips.length+" 笔","扣费后净收益 ≤ 0",()=>breakdown("毛盈转平或亏损",flips)))+
        grid("dash",card("回撤轨迹",chart([{name:"回撤 R",color:"var(--fall)",a:points.map(p=>({x:p.x,y:-p.dd}))}])),
        card("逐笔净 R 分布",[...dist].sort((a,b)=>a[1][0].r-b[1][0].r).map(([k,b])=>line(k+' R　<small>'+b.length+' 笔</small>',num(total(b,x=>x.r)," R"),()=>list(k,b))).join("")))+
        card("回撤与修复",'<p>峰谷按累计净 R 确定。余额取全账户快照，净盈亏仅计筛选内峰值之后至谷底的交易。</p>'+
            table(["起点 · 余额","谷底 · 余额","回撤 R","区间净盈亏 (U)","下行笔数","恢复时间","谷底至修复","平均持仓时长"],episodes))+
        grid("duo",card("止损幅度 · 累计净 R",rank(valid,"止损幅度")),card("成本区间 · 累计净 R",rankedLines(costBands(valid,costBandUnit)),
            segments(["USDT","R"],costBandUnit,v=>{costBandUnit=v;draw();})));
}
let rules={cap:0,loss:0,streak:0,pause:60,minPlan:0,cost:1,method:""};
const searchLab={mode:"手动模拟",rank:"收益",locked:false,worker:null,result:null,done:0,key:"",notice:""};
function searchRows(){
    return valid.map(({id,start,end,created_at,day,close,entry_method,planned_rr,r,net,cost,risk})=>
        ({id,start,end,created_at,day,close,entry_method,planned_rr,r,net,cost,risk}));
}
function clearSearch(notice=""){
    searchLab.worker?.terminate();
    Object.assign(searchLab,{worker:null,result:null,done:0,key:"",notice});
}
function checkSearch(){
    if(searchLab.key&&searchLab.key!==JSON.stringify([filters,searchRows()]))
        clearSearch("样本或筛选已变化，请重新寻优。");
}
function updateProgress(){
    const progress=$("#search-progress");
    if(!progress)return;
    progress.value=searchLab.done;
    $("#search-count").textContent=fmt(searchLab.done,0)+" / "+fmt(progress.max,0)+" 组";
}
function beginSearch(){
    clearSearch();
    const rows=searchRows();
    searchLab.key=JSON.stringify([filters,rows]);
    searchLab.rank="收益";
    const finish=(result,notice)=>{
        searchLab.worker?.terminate();
        Object.assign(searchLab,{worker:null,result,notice});
        if(view==="lab"&&searchLab.mode==="自动寻优")draw();
        else{
            $("#search-running")?.remove();
            toast(notice||(view==="lab"?"自动寻优已完成，点击自动寻优查看":"自动寻优已完成，返回规则实验查看"));
        }
    };
    try{
        const worker=searchLab.worker=new Worker("optimizer.js");
        worker.onerror=()=>{if(worker===searchLab.worker)finish(null,"计算中断，请重试或缩小筛选范围。");};
        worker.onmessage=({data})=>{
            if(worker!==searchLab.worker)return;
            if(data.error||data.result)return finish(data.result,data.error||"");
            searchLab.done=data.done;updateProgress();
        };
        worker.postMessage({rows,locked:searchLab.locked});
        draw();
    }catch{finish(null,"无法启动本地计算，请重新打开 Trading Lab。");}
}
function applyCandidate(p){
    panel.close();rules={...p};searchLab.mode="手动模拟";draw();window.scrollTo(0,0);
    toast("已应用到模拟，原始订单未改变");
}
function describeRules(p){
    return [p.cap&&"日限 "+p.cap+" 笔",p.loss&&"日亏 "+p.loss+" R",
        p.streak&&"连亏 "+p.streak+" 停 "+p.pause+" 分",p.minPlan&&"计划 ≥ "+p.minPlan,p.method]
        .filter(Boolean).join(" · ")||"不限制";
}
function showSensitivity(p){
    const {plans,baseline}=searchLab.result;
    modal("最低计划盈亏比对照",()=>grid("stack",
        "<p>固定其余条件，按原始精度逐档重算。表格中的 3.00 可能是四舍五入后的显示值。</p>",
        "<strong>"+esc(describeRules({...p,minPlan:0}))+"　·　成本 × 1</strong>",
        table(["计划门槛","保留","净 R","较原始 R","回撤 R","胜率",""],plans.map(minPlan=>{
            const candidate={...p,minPlan};
            const s=stats(simulate(valid,candidate).kept);
            return tr([(minPlan||"不限")+(minPlan===p.minPlan?"　当前":""),s.n,s.n?num(s.r):"—",
                s.n?num(s.r-baseline.r):"—",adverse(s.dd),winRate(s.wr),s.n?btn("应用",()=>applyCandidate(candidate),"chip"):""]);
        }).join(""))));
}
function validationCard(out){
    const {validation:v,periods,baseline:b}=out;
    if(!v)return card("时间检验","<p>需要至少 8 个有交易的挂单日，且前段有符合条件的已平仓交易。当前仅展示可计算的排名。</p>");
    const hit=v.winner;
    const complete=periods.every(t=>t.winner);
    const delta=complete?periods.reduce((sum,t,i)=>sum+t.winner.test.r-b.slices[i+1].r,0):null;
    return card("时间检验",grid("stack",
        row('<div><small>'+v.start+' 前已平仓 '+v.train.n+' 笔选出的收益第一名</small><h3>'+esc(describeRules(hit.p))+'</h3></div>',
            btn("应用前段参数",()=>applyCandidate(hit.p),"chip")),
        grid("check-stats",...[
            ["前段净 R",num(hit.r)],["后段原始净 R",num(v.tail)],["后段模拟净 R",num(hit.tail)],
            ["后段差额",num(hit.tail-v.tail," R")]
        ].map(([title,value])=>'<div><small>'+title+'</small><b>'+value+'</b></div>')),
        '<p>仅用前约 65% 交易日已平仓的结果选参，再比较 '+v.start+' 起新挂的 '+v.n+' 笔。跨期 '+(b.n-v.n-v.train.n)+' 笔仅计入全期，模拟状态连续。'+
        (v.n<30||v.train.n<30?'样本较少，结果容易被单笔交易左右。':'')+'</p>',
        '<details><summary>四段滚动检验　'+(complete?"合计 "+num(delta," R"):"部分区间样本不足")+'</summary>'+
        '<p>每段开始前重新选出当时净 R 最高的规则，按该规则回放此前状态。各段与上方后段有重叠，不能相加。</p>'+
        table(["挂单区间","前段胜出参数","原始 R","模拟 R","差额 R"],periods.map(({start,end,winner},i)=>{
            const orig=b.slices[i+1];
            return tr([start+(end?" 至 "+LabDates.shift(end,0,-1):" 起"),winner?esc(describeRules(winner.p)):"样本不足",
                num(orig.r),winner?num(winner.test.r):"—",winner?num(winner.test.r-orig.r):"—"]);
        }).join(""))+"</details>"),pill("先选参，再验证"));
}
function rankCard(out){
    const {rankings,baseline:b}=out, rank=searchLab.rank, list=rankings[rank];
    const note={
        "收益":"按全期净 R 从高到低，至少保留 1 笔。",
        "回撤":"按最大回撤从小到大，至少保留 60%。",
        "均衡":"按净 R 减最大回撤从高到低，至少保留 60%。",
        "稳定性":"将挂单日分成五段，按最差一段相对原始的净 R 差额从高到低，至少保留 60%。"
    };
    const last=rank==="稳定性"?"最差段 ΔR":rank==="均衡"?"均衡分":"后段 ΔR";
    const body=list.length?table(["组合条件","保留","净 R","较原始 R","回撤 R","胜率",last,""],list.map((s,i)=>{
        const extra=rank==="稳定性"?s.floor:rank==="均衡"?s.r-s.dd:out.validation?s.tail-b.tail:null;
        return tr(['<div class="search-name"><span>'+(i+1)+'</span>'+esc(describeRules(s.p))+'</div>',
            s.n,num(s.r),num(s.r-b.r),adverse(s.dd),winRate(s.wr),extra==null?"—":num(extra),
            btn("档位",()=>showSensitivity(s.p),"flat")+btn("应用到模拟",()=>applyCandidate(s.p),i?"chip":"primary chip")]);
    }).join("")):empty(rank==="稳定性"&&!out.periods.length?"至少需要 8 个有交易的挂单日。":"没有满足保留要求的组合，请放宽条件。");
    return card("候选组合",grid("search-ranking",
        '<p>'+note[rank]+' 按保留订单去重，最多 8 组。</p>',body,
        '<small>全期排名存在过拟合风险。'+(last==="后段 ΔR"&&out.validation?"后段 ΔR 为 "+out.validation.start+" 起新挂订单相对原始的变化，仅供对照。":"")+'</small>'),
        segments(Object.keys(rankings),rank,r=>{searchLab.rank=r;draw();}));
}
function autoLab(s){
    const {locked,worker,result,notice,done}=searchLab,totalRuns=locked?6240:62400;
    const run=worker?btn("停止计算",()=>{clearSearch("已停止，可重新开始。");draw();},"","close"):
        btn(result?"重新寻优":"开始寻优",beginSearch,"primary","play");
    const choice=worker?pill(locked?"锁定 2.5":"全部档位"):
        segments(["全部档位","锁定 2.5"],locked?"锁定 2.5":"全部档位",v=>{
            if(locked===(v==="锁定 2.5"))return;
            clearSearch();searchLab.locked=!locked;draw();
        });
    const details='<details class="search-options"><summary>搜索范围与计算口径</summary>'+
        '<p>每日上限 2–8、10、12 笔，当日亏损 1、1.5、2、2.5、3、4、5 R，连亏 1–5 笔暂停 15、30、60、120、240 分钟。计划盈亏比 1 至 5，每 0.5 一档，入场方式为回调挂单或趋势追单。除锁定项外均含不限制。</p>'+
        '<p>仅模拟筛选内的有效交易，按挂单顺序、挂单前已平仓的保留单更新限制。成本固定 1 倍，缺时间排除 '+(valid.length-s.n)+' 笔。无法重建未成交订单、替代成交或资金限制。</p></details>';
    const progress=worker?'<div class="search-progress">'+row('<small>正在本机计算，切换页面后仍会继续</small>','<strong id="search-count">'+fmt(done,0)+' / '+fmt(totalRuns,0)+' 组</strong>')+
        '<progress id="search-progress" max="'+totalRuns+'" value="'+done+'" aria-label="自动寻优进度"></progress></div>':"";
    const title=result?"已计算 "+fmt(result.total,0)+" 组 · 去重后 "+fmt(result.distinct,0)+" 组":"遍历 "+fmt(totalRuns,0)+" 组规则";
    const setup=card(title,grid("stack",progress,notice?'<p class="notice" role="status">'+esc(notice)+'</p>':"",
        filters.status||filters.exit_reason||filters.tag||filters.q||filters.untagged||filters.grade||filters.mistake?'<p class="notice">当前筛选可能包含成交后才知道的信息，排名仅供复盘。</p>':"",
        details),grid("row","<small>最低计划盈亏比</small>",choice,run));
    if(result)return setup+rankCard(result)+validationCard(result);
    return setup+card("原始收益与回撤",chart([{name:"原始",a:s.points.map(p=>({x:p.x,y:p.sum,dd:p.dd}))}],{width:1080,drawdown:true})+
        "<p>寻优仅模拟历史交易，原始订单保持不变。</p>");
}
function lab(){
    const manual=searchLab.mode==="手动模拟"?simulate(valid,rules):null;
    const summary=stats(manual?.ordered??entryOrder(valid));
    const bar=row(segments(["手动模拟","自动寻优"],searchLab.mode,v=>{searchLab.mode=v;draw();}),
        grid("row",searchLab.worker&&searchLab.mode==="手动模拟"?'<span id="search-running" class="pill">后台计算中</span>':"",
            "<small>原始 "+summary.n+" 笔　净收益 "+num(summary.r)+" R　最大回撤 "+adverse(summary.dd)+" R</small>"));
    return bar+(manual?manualLab(manual,summary):autoLab(summary));
}
function manualLab({ordered,kept,skipped},before){
    const after=stats(kept);
    const map=new Map(kept.map(x=>[x.id,x]));
    const path=a=>curve(timed(ordered).map(x=>({...x,test:a?map.get(x.id)?.r??0:x.r})),"test").points.map(p=>({x:p.x,y:p.sum}));
    const params=[["cap","每日挂单上限"],["loss","当日已实现亏损 R"],["streak","连亏多少笔暂停"],["pause","暂停分钟数"],["minPlan","最低计划盈亏比"],["cost","原成本倍数"]];
    return card("模拟参数",grid("quad",...params.map(([k,label])=>field(label,inp(k,rules[k],"number",'min="0" step="any"'))),
        field("仅保留",sel("method",["回调挂单","趋势追单"],rules.method,"所有入场方式")),btn("重新计算",()=>{
            for(const [k] of params)if(val(k)===""||+val(k)<0||(["cap","streak"].includes(k)&&!Number.isInteger(+val(k))))return toast("请填写非负数，笔数需为整数");
            rules=Object.fromEntries(params.map(([k])=>[k,+val(k)]));rules.method=val("method");draw();
        },"primary","lab"))+
        '<p>上限、亏损、连亏及最低盈亏比填 0 表示不限。成本倍数 1 为原值，0 为不计成本。</p>'+
        methodNote("模拟范围 · 缺少时间排除 "+(valid.length-ordered.length)+" 笔","按筛选内挂单顺序重算，仅使用挂单前已平仓的保留单。每日上限只计有效交易。"),
        btn("恢复原始",()=>{rules={cap:0,loss:0,streak:0,pause:60,minPlan:0,cost:1,method:""};draw();},"flat"))+
        kpis(tile("保留交易",kept.length+" 笔","原始 "+ordered.length+" 笔",()=>list("保留的原始订单",ordered.filter(x=>map.has(x.id)))),
        tile("模拟净 R",num(after.r),"原始 "+num(before.r)),tile("差额",num(after.r-before.r," R"),"胜率 "+winRate(before.wr)+" → "+winRate(after.wr)),
        tile("模拟最大回撤",adverse(after.dd,2," R"),"原始 "+adverse(before.dd,2," R")))+
        holdLine(ordered.filter(x=>map.has(x.id)),"保留组")+holdLine(skipped,"排除组")+
        card("同一平仓序列对照",chart([{name:"原始",color:"var(--muted)",a:path(false)},{name:"模拟",a:path(true)}],{width:1080})+
        '<p>排除订单在模拟曲线中记为 0。历史模拟未重建替代成交、资金限制或市场冲击。</p>',grid("row",pill("原始"),pill("模拟","emphasis")))+
        card("排除订单",skipped.length?orderTable(skipped,[...standard,["排除原因",x=>x.why]]):empty("没有排除订单"));
}

function reviewEditor(item){
    const tags=[...(item.tags||[])];
    const fields=grid("stack",
        grid("form",field("执行评级",sel("grade",uniq([...grades,item.grade]),item.grade,"未评")),
            field("失误类型",suggest("mistake",[...mistakes,...all.map(x=>x.mistake)],item.mistake,"失误类型","例如 过早离场"))),
        field("标签 · 按 Enter 添加",suggest("tagInput",all.flatMap(t=>t.tags),"","标签","输入新标签或选择已有标签")),
        '<div class="row" id="tagline"></div>',
        field("复盘笔记",area("note",item.note)));
    function renderTags(){
        $("#tagline").innerHTML=tags.map((t,i)=>'<button type="button" data-index="'+i+'">'+esc(t)+' ×</button>').join("");
    }
    function addTag(){
        const t=val("tagInput").trim();
        if(t&&!tags.includes(t))tags.push(t);
        $("#tagInput").value="";renderTags();
    }
    function bind(){
        renderTags();
        $("#tagline").onclick=e=>{if(e.target.dataset.index!=null){tags.splice(+e.target.dataset.index,1);renderTags();}};
        $("#tagInput").onchange=e=>{if(e.target.id==="tagInput")addTag();};
        $("#tagInput").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();addTag();}};
    }
    function read(){
        addTag();
        return {tags,grade:val("grade"),mistake:val("mistake").trim(),note:val("note")};
    }
    function changed(){
        return val("note")!==(item.note||"")||val("grade")!==(item.grade||"")||
            val("mistake").trim()!==(item.mistake||"")||!!val("tagInput").trim()||
            JSON.stringify(tags)!==JSON.stringify(item.tags||[]);
    }
    return {fields,bind,read,changed};
}
let calendarPeriod="日",calendarAll=false;
function calendarCash(){
    return db.wallet.entries.filter(e=>e.time&&(e.kind==="withdraw"||e.kind==="deposit")).map(e=>{
        const end=Date.parse(e.time);
        return {...e,end,close:local(end).slice(0,10)};
    }).filter(e=>(!filters.from||e.close>=filters.from)&&(!filters.to||e.close<=filters.to));
}
function seal(v,withdraw){
    const word=withdraw?"出金":"充值",angle=withdraw?-21:-15;
    v=String(+v.toFixed(8));
    const size=Math.min(36,108/v.length);
    return '<svg class="seal '+(withdraw?"withdraw":"deposit")+'" viewBox="0 0 100 100" aria-label="'+word+v+' U"><g transform="rotate('+angle+' 50 50)" ><g filter="url(#ink)" fill="none" stroke="currentColor"><circle cx="50" cy="50" r="45.5" stroke-width="4.8" stroke-dasharray="26 2 13 5 38 1 5 2 27 5 46 3 17 2 4 3 26 6 43 2 12 3"/><circle cx="50" cy="50" r="39.7" stroke-width="1.9" stroke-dasharray="15 2 43 4 46 2 13 4 68 2 16 3 31 2"/><path d="M30 27h40M30 73h40 '+(withdraw?'M44 21l12-12m-12 0h12v12':'M56 9L44 21m12 0H44V9')+'" stroke-width="3.3"/></g><g fill="currentColor" text-anchor="middle" font-weight="800" opacity=".92"><text x="50" y="'+(50+size*.35)+'" font-family="Arial" font-size="'+size+'" font-weight="900" letter-spacing=".45" stroke="currentColor" stroke-width="1.3">'+v+'</text></g></g></svg>'
}
function periodStats(trades){
    const h=holding(trades);
    const box=(label,sample,value,extra,detail)=>grid("period-stat",
        row("<small>"+label+"</small>","<small>"+sample+"</small>"),
        row("<b>"+value+"</b>",extra),detail);
    const side=name=>{
        const s=sideSummary(trades,name);
        const sample=s.n+" 笔"+(s.n?" · "+s.w+" 盈 "+s.l+" 亏 "+s.flat+" 平":"");
        const amounts=s.n?'<span class="period-amounts" aria-label="盈利 '+sign(s.gain)+' U，亏损 '+sign(s.loss)+' U">'+
            cashDelta(s.gain)+" "+cashDelta(s.loss)+"</span>":"";
        return box(name+"胜率",sample,winRate(s.wr),amounts,row("净盈亏",s.n?cashDelta(s.net):"—"));
    };
    const sum=h.sumHold==null?"—":Math.floor(h.sumHold/60)+" 小时 "+h.sumHold%60+" 分";
    const coverage='<span title="可估算持仓时长的笔数 / 有效平仓笔数">估算覆盖 '+h.holdN+' / '+trades.length+' 笔</span>';
    return grid("period-stats",box("平均持仓时长",coverage,duration(h.avgHold),"",
        row("<span>中位 <strong>"+duration(h.midHold)+"</strong></span>","<span>累计 <strong>"+sum+"</strong></span>")),
        side("做多"),side("做空"));
}
function calendarDetails(p){
    const trades=p.trades,cash=p.cash,stats=periodStats(trades);
    const rows=[...trades,...cash].sort((a,b)=>a.end-b.end||a.sequence-b.sequence);
    if(!rows.length)return stats+empty("本期没有平仓或出入金记录");
    const body=rows.map(x=>{
        const time=x.kind?walletTime(x):local(x.end);
        if(x.kind){
            const out=x.kind==="withdraw";
            return tr([time,pill(out?"↗ 出金":"↙ 充值"),esc(x.note||"—"),"—","—","—","—","—",
                '<strong>'+sign(+x.amount)+'</strong>']);
        }
        return tr([time,pill("平仓"),esc(x.symbol),...standard.slice(2,6).map(c=>c[1](x)),num(x.net),"—"],
            ()=>detail(x,trades));
    }).join("");
    return stats+table(["时间","类型","标的 / 备注","方向","入场","结果","净 R","净盈亏 (U)","资金变动 (U)"],body);
}
function cashSummary(p){
    return grid("row calendar-summary",'<span>净盈亏 '+num(p.net," U")+'</span>',
        '<span>出金 <b>'+units(p.out)+'</b></span>',
        '<span>充值 <b>'+units(p.dep)+'</b></span>');
}
function bindCalendar(){
    if(!$("#calendarPeriod"))return;
    $("#calendarPeriod").onchange=e=>{calendarPeriod=e.currentTarget.value;selectedStart="";draw();};
    $("#month").onchange=e=>{
        const value=e.currentTarget.value;
        calendarAll=value==="all";
        if(!calendarAll)month=calendarPeriod==="月"?[...timed(valid),...calendarCash()].map(x=>x.close.slice(0,7)).filter(m=>m.startsWith(value)).sort().at(-1):value;
        selectedStart="";draw();
    };
}
function dailyOverview(months,periods,renderPeriod,weekdaysHtml){
    const byDate=new Map(periods.map(p=>[p.start,p]));
    // Zero cards are visual placeholders only, never part of the trade totals.
    const zeroCard=date=>'<div class="period no-trades" data-date="'+date+'" title="'+date+' · 无平仓交易">'+
        '<span class="period-label">'+Number(date.slice(-2))+'</span><small>0 笔</small>'+
        '<strong>0 U</strong><span class="period-rate">0%</span><small class="period-r">0 R</small></div>';
    const sections=months.map(m=>{
        const dates=LabDates.cells(m+"-01").map(d=>d?.startsWith(m)?d:null);
        const last=dates.findLastIndex(d=>byDate.has(d));
        let cards="",previousWeek=null;
        for(let i=0;i<=last;i+=7){
            const week=dates.slice(i,i+7);
            if(!week.some(d=>byDate.has(d)))continue;
            if(previousWeek!==null&&i-previousWeek>7){
                cards+='<small class="week-gap">No Data</small>';
            }
            previousWeek=i;
            cards+=week.map((d,col)=>{
                if(!d||i+col>last)return '<div aria-hidden="true"></div>';
                return byDate.has(d)?renderPeriod(byDate.get(d)):zeroCard(d);
            }).join("");
        }
        return '<section><h3>'+m.slice(0,4)+' 年 '+Number(m.slice(5))+' 月</h3>'+
            grid("calendar by-day",cards)+'</section>';
    }).join("");
    return grid("overview daily-overview",grid("calendar by-day calendar-weekdays",weekdaysHtml),sections);
}
function calendar(){
    const rows=timed(valid),cash=calendarCash();
    const datesWithActivity=uniq([...rows,...cash].map(x=>x.close)).sort();
    const months=uniq(datesWithActivity.map(d=>d.slice(0,7)));
    if(!months.length)return empty("暂无平仓或出入金记录");
    if(!months.includes(month))month=months.at(-1);
    const monthly=calendarPeriod==="月",weekly=calendarPeriod==="周",daily=calendarPeriod==="日";
    const dates=monthly?uniq(months.map(m=>m.slice(0,4))):months;
    const active=calendarAll?"all":monthly?month.slice(0,4):month;
    const controls=grid("row calendar-controls",
        choiceField("calendarPeriod",["日","周","月"].map(v=>[v,v]),calendarPeriod,"时间周期"),
        choiceField("month",[["all","总览"],...dates.map(d=>[d,monthly?d+" 年":d])],active,monthly?"年份":"月份"));
    // The first day of a period is the same key used by the wallet's previous closes.
    const buckets=groups(rows,x=>LabDates.periodStart(x.close,calendarPeriod));
    const cashBuckets=groups(cash,e=>LabDates.periodStart(e.close,calendarPeriod));
    const spans=calendarAll?uniq([...buckets.keys(),...cashBuckets.keys()]).sort().map(start=>({
        start,end:weekly?LabDates.shift(start,0,6):start,label:monthly?start.slice(0,7):weekly?start+" 至 "+LabDates.shift(start,0,6):start
    })):LabDates.periods(month,calendarPeriod);
    const periods=spans.map(p=>{
        const flows=cashBuckets.get(p.start)||[];
        const sum=kind=>total(flows.filter(e=>e.kind===kind),e=>Math.abs(+e.amount));
        return {...p,...calendarTotals(buckets.get(p.start)||[],db.wallet.previousCloses,p.start),
            cash:flows,out:sum("withdraw"),dep:sum("deposit")};
    });
    const scopeRows=calendarAll?rows:rows.filter(x=>x.close.startsWith(monthly?month.slice(0,4):month));
    const activePeriod=p=>p.trades.length||p.cash.length;
    const selected=periods.find(p=>p.start===selectedStart&&activePeriod(p))||
        periods.findLast(activePeriod);
    selectedStart=selected.start;
    const basis=daily?"前日收盘":weekly?"上周末":"上月末";
    const rateText=p=>p.rate==null?"—":sign(p.rate)+"%";
    const heading=daily?"每日盈亏":weekly?"每周盈亏":"每月盈亏";
    const weekdaysHtml=daily?[...weekdays.slice(1),weekdays[0]].map(d=>'<small>'+d+'</small>').join(""):"";
    const renderPeriod=p=>{
        const n=p.trades.length;
        const hint=n?(p.base>0?basis+"余额 "+units(p.base):"期初余额非正，涨跌幅不可用")+" · 净 "+sign(p.r)+" R":"无平仓交易";
        const choose=()=>{
            selectedStart=p.start;
            if(monthly&&!calendarAll)month=p.start.slice(0,7);
            draw();
            if(calendarAll)scrollToPeriod($("#period-detail"));
        };
        const signal=p.rate?'<i aria-hidden="true" class="period-signal '+color(p.rate)+'" style="width:'+Math.min(85,Math.abs(p.rate)*5)+'%"></i>':"";
        const label=daily&&calendarAll?Number(p.start.slice(-2)):p.label;
        const stamps=p.cash.length?'<span class="marks '+(p.out&&p.dep?"pair":"")+'">'+
            (p.out?seal(p.out,true):"")+(p.dep?seal(p.dep,false):"")+'</span>':"";
        const tip=hint+(p.out?" · 出金 "+units(p.out):"")+(p.dep?" · 充值 "+units(p.dep):"");
        return '<button type="button" class="period '+(selected===p?"chosen":"")+(stamps?" has-cash":"")+
            '" data-date="'+p.start+'" title="'+(daily&&calendarAll?p.start+" · ":"")+tip+'" '+
            (!n&&!stamps?"disabled":act(choose))+'>'+stamps+signal+
            '<span class="period-label">'+label+'</span>'+
            (n?'<small>'+n+' 笔</small>'+num(p.net," U")+'<span class="period-rate '+color(p.rate)+'">'+rateText(p)+'</span>'+
            '<span class="period-win '+color(p.wr)+'">'+Number((p.wr*100).toFixed(1))+'%</span>'+
            '<small class="period-r '+color(p.r)+'" aria-label="净 '+sign(p.r)+' R">'+fmt(Math.abs(p.r))+' R</small>':
            (stamps?'<small>0 笔</small><span class="no-close">无平仓交易</span>':daily?"":'<small>无交易</small>'))+'</button>';
    };
    const note='<span>↗ 出金</span>　<span class="muted">↙ 充值</span>　印章为全账户金额（U），不计入盈亏和胜率。'+(weekly?"周一至周日，跨月周计入完整一周。":"按平仓日统计。")+
        '涨跌幅 = '+(Object.values(filters).some(Boolean)?"筛选内":"期间")+'净盈亏 ÷ 全账户'+basis+'余额。净 R 按逐笔风险折算后相加。';
    const range=calendarAll?"总览":monthly?"本年":"本月";
    const summary=heading+'　<small>'+range+' '+scopeRows.length+' 笔 · '+num(total(scopeRows,x=>x.net)," U")+'</small>';
    const layout="calendar "+(daily?"by-day":weekly?"by-week":"by-month")+(calendarAll?" overview":"");
    const offset=daily&&!calendarAll?LabDates.cells(month+"-01").indexOf(month+"-01"):0;
    const content=daily&&calendarAll?dailyOverview(months,periods,renderPeriod,weekdaysHtml):
        grid(layout,weekdaysHtml,'<div></div>'.repeat(offset),periods.map(renderPeriod).join(""));
    const overview=card(summary,content+'<p>'+note+'</p>',controls);
    const header=holdLine(scopeRows,calendarAll?"总览":monthly?month.slice(0,4)+" 年":month,false);
    const title=weekly?selected.start+" 至 "+selected.end:monthly?selected.start.slice(0,7):selected.start;
    const showDays=()=>{
        const last=[...selected.trades,...selected.cash].map(x=>x.close).sort().at(-1);
        month=last.slice(0,7);selectedStart=last;calendarPeriod="日";calendarAll=false;draw();
    };
    const detail=daily?"":card(title,line(basis+"余额",Number.isFinite(selected.base)?units(selected.base):"—")+
        line("净盈亏",num(selected.net," U"))+line("净 R",num(selected.r," R"))+
        line("涨跌幅",'<strong class="'+color(selected.rate)+'">'+rateText(selected)+'</strong>')+
        line("盈利 / 亏损",selected.trades.filter(x=>x.net>0).length+" / "+selected.trades.filter(x=>x.net<0).length+" 笔")+
        btn("展开每日记录",showDays,"flat","arrow"));
    const back=calendarAll?btn("返回所选周期",()=>scrollToPeriod($(".calendar .chosen")),"flat"):"";
    return header+(daily?overview:grid("dash period-layout",overview,detail))+
        '<section id="period-detail" tabindex="-1">'+card("交易明细　<small>"+title+"</small>",calendarDetails(selected),
            grid("row",cashSummary(selected),back))+'</section>';
}
function scrollToPeriod(target){
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
}
function gallery(){
    const options={"全部":filtered,"待复盘":filtered.filter(x=>!x.note.trim()&&!x.grade&&!x.mistake),"有失误":filtered.filter(x=>x.mistake),
        "未成交":filtered.filter(x=>x.entry_status),"亏损":filtered.filter(x=>x.r<0),"盈利":filtered.filter(x=>x.r>0)};
    const rows=options[reviewMode].slice().sort((a,b)=>b.start-a.start);
    return row('<h2>'+rows.length+' 笔 · 点图打开逐笔回放</h2>',segments(Object.keys(options),reviewMode,v=>{reviewMode=v;draw();}))+
        holdLine(rows)+grid("gallery",...rows.map(x=>'<div class="shot" '+act(()=>detail(x,rows))+'>'+
            (x.screenshots.length?'<img loading="lazy" src="thumb/'+esc(x.screenshots[0])+'" alt="截图不可用">':empty("无截图"))+
            '<article>'+row('<strong>'+esc(x.symbol)+" · "+esc(x.direction)+'</strong>',x.valid?num(x.r," R"):pill(x.status))+
            '<small>'+stamp(x.openText)+" · "+esc(x.entry_method)+" · "+x.screenshots.length+' 张</small><p>'+esc(x.note||"尚未填写笔记")+'</p>'+
            pill(x.grade||"未评")+pill(x.mistake||x.exit_reason||"—")+x.tags.map(t=>pill(t)).join("")+'</article></div>'));
}
let ledgerPage=1;
const columns={serial:"订单号",start:"挂单时间",end:"平仓时间",symbol:"标的",direction:"方向",status:"状态",risk:"本笔风险 U",r:"净 R",cumR:"累计净 R",net:"净收益",cumNet:"累计净收益",balance:"平仓后余额",hold:"估算持仓 min",positionCoin:"持仓量.币",positionU:"持仓量.U",planned_rr:"计划盈亏比",entry_method:"入场方式",exit_reason:"出场原因",minutes:"挂单至平仓 min",entry_price:"入场价",exit_price:"平仓价",priceGap:"预期价差",stop_loss:"初始止损",take_profit:"初始止盈",tags:"标签",grade:"执行评级",mistake:"失误类型",id:"订单 ID"};
function priceGapText([reward,risk],colored=false){
    const part=(value,cls)=>value==null?"—":colored?'<span class="'+cls+'">'+esc(value)+'</span>':value;
    return part(reward,"pos")+" / "+part(risk,"neg");
}
// Canonical, nonnegative decimals: compare integer lengths before digits to retain full precision.
function compareReward(a,b){
    return a.split(".")[0].length-b.split(".")[0].length || (a<b?-1:a>b?1:0);
}
function columnDialog(shown){
    const allKeys=Object.keys(columns).filter(k=>k!=="serial");
    async function save(keys){
        const buttons=panel.querySelectorAll("button");
        buttons.forEach(b=>b.disabled=true);
        try{
            const selected=keys.length?["serial",...keys]:[];
            // Older column lists have never offered the choice to hide this column.
            if(keys.length&&!keys.includes("priceGap"))selected.push("hidePriceGap");
            await api("columns",{columns:selected});
            db.columns=selected;
            if(buttons[0].isConnected)panel.close();
            if(view==="orders")draw();
            toast(keys.length?"已保存显示列":"已恢复全部列");
        }finally{buttons.forEach(b=>b.disabled=false);}
    }
    modal("订单列",()=>grid("column-options",...allKeys.map(k=>
        '<label class="dialog-check">'+inp("col-"+k,"","checkbox",shown.includes(k)?"checked":"")+columns[k]+'</label>'),
        '<small class="full">应用后自动记住当前订单库的显示列。</small>'),{
        footer:()=>btn("恢复默认顺序",async()=>{if(await saveColumnOrder([]))toast("已恢复默认顺序");},"flat")+
        btn("恢复全部列",()=>save([]))+btn("应用",()=>{
            const keys=allKeys.filter(k=>$("#col-"+k).checked);
            if(!keys.length)return toast("请至少保留一列");
            return save(keys);
        },"primary")
    });
}
function pager(count,size){
    const pages=Math.max(1,Math.ceil(count/size));
    ledgerPage=Math.min(ledgerPage,pages);
    const button=(name,target,off)=>btn(name,()=>{ledgerPage=target;draw();},"chip").replace("<button",off?"<button disabled":"<button");
    return grid("pager",'<small>共 '+count+' 条</small>',
        '<select id="pageSize" aria-label="每页条数">'+[20,50,100].map(n=>'<option value="'+n+'" '+(size===n?"selected":"")+'>'+n+' 条/页</option>').join("")+'</select>',
        button("首页",1,ledgerPage===1),button("上一页",ledgerPage-1,ledgerPage===1),
        inp("pageNumber",ledgerPage,"number",'min="1" max="'+pages+'" aria-label="页码"'),'<small>/ '+pages+' 页</small>',
        button("下一页",ledgerPage+1,ledgerPage===pages),button("末页",pages,ledgerPage===pages));
}
function bindPager(){
    $("#pageSize").onchange=async e=>{
        const size=Number(e.target.value);
        try{db.preferences=await api("preferences",{size});ledgerPage=1;draw();}
        catch(err){toast(err.message);e.target.value=db.preferences.size||50;}
    };
    const input=$("#pageNumber");
    input.onchange=()=>{
        if(input.value&&input.checkValidity()){ledgerPage=input.valueAsNumber;draw();}
        else input.value=ledgerPage;
    };
    input.onkeydown=e=>{if(e.key==="Enter")input.blur();};
}
let cancelLedgerDrag=null,savingColumns=false;
function ledgerColumns(){
    const keys=Object.keys(columns),order=db.preferences.columnOrder;
    const known=Array.isArray(order)?order.filter(k=>keys.includes(k)):[];
    const all=[...new Set(["serial",...known,...keys])];
    const saved=all.filter(k=>db.columns?.includes(k)||
        (k==="priceGap"&&db.columns?.length&&!db.columns.includes("hidePriceGap"))||
        (db.columns?.includes("quantity")&&["positionCoin","positionU"].includes(k))||
        (db.columns?.length&&!db.columns.includes("serial")&&["serial","risk","r","cumR","cumNet","balance","hold"].includes(k)));
    return {all,shown:saved.length?saved:all};
}
async function saveColumnOrder(columnOrder){
    if(savingColumns)return false;
    savingColumns=true;
    const old=db.preferences.columnOrder;
    const redraw=()=>{
        if(view!=="orders")return;
        const {scrollLeft,scrollTop}=$(".ledger")||{};
        draw();
        const area=$(".ledger");
        if(area)area.scrollTo(scrollLeft||0,scrollTop||0);
    };
    try{
        db.preferences.columnOrder=columnOrder;
        redraw();
        const prefs=await api("preferences",{columnOrder});
        db.preferences.columnOrder=prefs.columnOrder;
        return true;
    }catch(err){
        db.preferences.columnOrder=old;
        redraw();toast("列顺序未保存 · "+err.message);
        return false;
    }finally{savingColumns=false;}
}
function bindLedgerDrag(){
    const area=$(".ledger");
    if(!area)return;
    const headers=[...area.querySelectorAll("th")],head=area.querySelector("thead");
    head.onpointerdown=e=>{
        const source=e.target.closest("th");
        if(!source||source===headers[0]||e.button!==0||savingColumns||cancelLedgerDrag)return;
        const {all,shown}=ledgerColumns(),from=headers.indexOf(source);
        let active=false,x=e.clientX,y=e.clientY,frame,target=null;
        const clear=()=>{target?.classList.remove("drop-before","drop-after");target=null;};
        function locate(){
            clear();
            const rect=area.getBoundingClientRect(),left=headers[0].getBoundingClientRect().right;
            if(x<left||x>rect.right||y<rect.top||y>rect.bottom)return;
            target=headers.slice(1).find(th=>th.getBoundingClientRect().right>x)||headers.at(-1);
            const r=target.getBoundingClientRect();
            target.classList.add(x<r.left+r.width/2?"drop-before":"drop-after");
            return x<left+32?-12:x>rect.right-32?12:0;
        }
        function scroll(){
            const dx=locate();
            if(dx){
                area.scrollLeft+=dx;
                frame=requestAnimationFrame(scroll);
            }else frame=null;
        }
        function move(ev){
            x=ev.clientX;y=ev.clientY;
            if(active){if(!frame)scroll();return;}
            if(Math.abs(x-e.clientX)<6)return;
            active=true;
            source.classList.add("moving");
            scroll();
        }
        function finish(commit=false){
            cancelAnimationFrame(frame);
            if(commit&&active)locate();
            const at=target?headers.indexOf(target)+Number(target.classList.contains("drop-after")):null;
            clear();source.classList.remove("moving");
            source.onpointermove=source.onpointerup=source.onlostpointercapture=null;
            document.removeEventListener("keydown",escape);
            cancelLedgerDrag=null;
            if(source.hasPointerCapture(e.pointerId))source.releasePointerCapture(e.pointerId);
            if(!active)return;
            // A captured pointer can still emit a sort click after dropping or cancelling.
            source.onclick=click=>{click.stopPropagation();source.onclick=null;};
            if(!commit||at==null||at===from||at===from+1)return;
            const visible=new Set(shown);
            const [key]=shown.splice(from,1);
            shown.splice(at>from?at-1:at,0,key);
            let i=0;
            saveColumnOrder(all.map(k=>visible.has(k)?shown[i++]:k));
        }
        function escape(ev){if(ev.key==="Escape")finish();}
        source.onclick=null;
        source.setPointerCapture(e.pointerId);
        source.onpointermove=move;
        source.onpointerup=ev=>{x=ev.clientX;y=ev.clientY;finish(true);};
        cancelLedgerDrag=source.onlostpointercapture=()=>finish();
        document.addEventListener("keydown",escape);
    };
}
function ledger(){
    const {shown}=ledgerColumns();
    const a=filtered.slice().sort((a,b)=>{
        let v=a[sortKey],u=b[sortKey];
        if(sortKey==="priceGap"){v=v[0];u=u[0];}
        if(v==null||u==null)return (v==null)-(u==null);
        if(sortKey==="priceGap")return descending?compareReward(u,v):compareReward(v,u);
        const cmp=typeof v==="number"||sortKey.endsWith("price")||["stop_loss","take_profit"].includes(sortKey)?v-u:String(v).localeCompare(String(u));
        return descending?-cmp:cmp;
    });
    const s=stats(valid);
    const size=db.preferences.size||50,controls=pager(a.length,size);
    return tradeSummary(s,tile("订单数",a.length,"有效 "+s.n+" · 未成交 "+a.filter(x=>x.entry_status).length))+
        card("全部订单",controls+(a.length?'<div class="scroll ledger"><table><thead><tr>'+shown.map(k=>'<th '+act(()=>{descending=k===sortKey?!descending:k!=="serial";sortKey=k;ledgerPage=1;draw();})+'>'+columns[k]+(k===sortKey?descending?" ↓":" ↑":"")+'</th>').join("")+'</tr></thead><tbody>'+
            a.slice((ledgerPage-1)*size,ledgerPage*size).map(x=>'<tr '+act(()=>detail(x,a))+'>'+shown.map(k=>{
                if(k==="priceGap")return '<td title="初始止盈价差 / 初始止损价差，按止盈价差排序">'+priceGapText(x.priceGap,true)+'</td>';
                let v=x[k],out=k==="serial"?"#"+v:k==="start"?stamp(x.openText):k==="end"?stamp(x.endText):["r","net","cumNet","cumR"].includes(k)?num(v):k==="hold"?fmt(v,0):k==="positionCoin"||k==="positionU"?positionText(x,k):typeof v==="number"?fmt(v):esc(v||"—");
                const cls=k==="direction"?directionClass(v):k==="status"?color(x.r):
                    k==="stop_loss"&&v?"neg":k==="take_profit"&&v?"pos":"";
                return '<td class="clip '+cls+'" title="'+esc(v)+'">'+out+'</td>';
            }).join("")+'</tr>').join("")+'</tbody></table></div>':empty()),grid("row",btn("显示列",()=>columnDialog(shown)),
                btn("导出分析 CSV",()=>exportCsv(a))))+'<p>单击列头排序，拖动调整列序，订单号固定。CSV 仅含筛选内分析数据，无法用于恢复档案。</p>';
}
function exportCsv(a){
    const cols={...columns,note:"复盘笔记",mfe:"MFE 下限 R",mae:"MAE 下限 R",gap:"回吐 R",position:"离场位置比例",match:"行情匹配",wait:"估算等待 min"};
    const quote=v=>'"'+(typeof v==="string"&&/^[=+@\-\t\r]/.test(v)?"'":"")+String(v??"").replaceAll('"','""')+'"';
    const text=[Object.values(cols),...a.map(x=>{
        const {mfe,mae,gap,position,match,wait}=x.exc;
        const values={...x,start:x.openText,end:x.endText,mfe,mae,gap,position,match,wait};
        values.priceGap=priceGapText(x.priceGap);
        if(x.positionU!=null)values.positionU=fmt(x.positionU).replaceAll(",","");
        return Object.keys(cols).map(k=>values[k]);
    })].map(line=>line.map(quote).join(",")).join("\r\n");
    const link=document.createElement("a");link.href=URL.createObjectURL(new Blob(["\uFEFF"+text],{type:"text/csv"}));link.download="TradingLab-review.csv";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function removeOrder(x){
    modal("删除订单",()=>grid("stack","确认删除 "+esc(x.symbol)+" · "+esc(x.id.slice(0,8))+"？","<p>原截图会保留，CSV 将先备份。</p>"),{
        className:"small-dialog",
        footer:()=>btn("取消",()=>detail(x,[x]),"flat")+btn("确认删除订单",async ev=>{
            const button=ev.target.closest("button");
            button.disabled=true;
            try{
                await api("delete",{id:x.id,revision:x.updated_at});
                await refreshOrder("订单已删除",button);
            }finally{button.disabled=false;}
        },"notice")
    });
}
function edit(x,symbol){
    const last=all.at(-1),preferred=last?.id===db.settings.default_after?null:last?.symbol;
    const d=x?.inputs||{symbol:symbol||preferred||db.settings.default_symbol||"BTCUSDT.P",entry_method:"回调挂单"},photos=[],removed=new Set();
    const fields={entry_price:"入场价",exit_price:"平仓价",stop_loss:"初始止损",take_profit:"初始止盈",risk:"本笔风险 (U) · 自动锁定"};
    const review=reviewEditor(d);
    const symbols=uniq([db.settings.default_symbol,...Object.keys(db.contracts).map(code=>code+"USDT.P"),...db.settings.used_symbols,...all.map(t=>t.symbol)]);
    modal(x?"编辑订单":"新增订单",()=>grid("stack",
        row('<label class="dialog-check">'+inp("pending","","checkbox",d.entry_status?"checked":"")+'挂单未成交</label>','<small>可留空 · 按 '+esc(db.settings.time_zone)+' 录入</small>'),
        grid("trio",field("交易标的",suggest("symbol",symbols,d.symbol,"交易标的")),
            field("方向",sel("direction",["做多","做空"],d.direction,"留空")),field("入场方式",sel("entry_method",["回调挂单","趋势追单"],d.entry_method,"留空"))),
        grid("form",dateField("entry_time","挂单时间",x?.openText,true),dateField("exit_time","平仓或撤单时间",x?.endText,true)),
        row("<small>快捷填写离场时间</small>",grid("row","<small>从挂单起</small>",
            ...[5,15,30,60].map(m=>btn("+"+m+" 分",()=>endAfter(m),"chip")))),
        grid("trio",...Object.entries(fields).map(([k,v])=>field(v,k==="risk"?inp(k,x?d.risk:db.wallet.risk,"text","readonly"):inp(k,d[k])))),
        '<div id="imageReadout" role="status" hidden></div>',
        LabDialogs.section("复盘记录",review.fields),
        LabDialogs.section("交易截图",field("上传或 Ctrl+V 粘贴 · 单张可识别未选中的仓位，识别时间需选中",inp("images","","file",'accept="image/*" multiple'))+
            '<div class="row" id="attachments"></div>',"每张 ≤ 10 MB")),{
        className:"order-dialog",
        footer:()=>cancelDialog()+btn("保存订单",async ev=>{
            if(photos.some(p=>!p.data))return toast("截图读取中");
            const b=ev.target.closest("button");b.disabled=true;
            try{
                const inputs=review.read();
                for(const k of ["symbol","direction","entry_method","entry_time","exit_time",...Object.keys(fields)])inputs[k]=val(k).trim();
                for(const k of ["entry_time","exit_time"]){
                    if(!$("#"+k).checkValidity())throw Error("请填写完整时间或清空");
                    if(x&&inputs[k]===(k==="entry_time"?x.openText:x.endText).slice(0,inputs[k].length)&&inputs[k])inputs[k]=k==="entry_time"?x.openText:x.endText;
                }
                inputs.entry_status=$("#pending").checked?"挂单未成交":"";
                const saved=await api("save",{inputs,walletRevision:db.wallet.revision,id:x?.id,revision:x?.updated_at,images:photos.map(p=>p.data.split(",")[1]),removed:[...removed]});
                await refreshOrder("订单已保存",b,saved.id);
            }finally{b.disabled=false;}
        },"primary")
    });
    const readout=$("#imageReadout"),pending=$("#pending"),exit=$("#exit_price");
    let defaultSymbol=!x&&!symbol,source,offer;
    const markSymbol=()=>{defaultSymbol=false;};
    $("#symbol").addEventListener("input",markSymbol);
    $("#symbol").addEventListener("change",markSymbol);
    function status(message){
        readout.hidden=!message;
        readout.innerHTML=message?"<small>"+esc(message)+"</small>":"";
        offer=null;
    }
    function showOffer(){
        if(offer)offer.hidden=pending.checked||!!exit.value.trim();
    }
    pending.addEventListener("change",showOffer);
    exit.addEventListener("input",showOffer);
    function applyImage({fields:values,warnings,exitCandidate,exitReason,timeZone}){
        if(values.symbol&&!defaultSymbol&&val("symbol").trim()&&val("symbol").trim()!==values.symbol){
            status("截图标的 "+values.symbol+" 与已填标的不同，已保留附件，未补入订单数据。");
            return;
        }
        if(timeZone&&values.entry_time){
            const shift=offset/MIN-Number(timeZone.slice(3))*60;
            for(const k of ["entry_time","exit_time"])values[k]=LabDates.addMinutes(values[k],shift);
            if(shift)warnings.push("时间已从 "+timeZone+" 换算至 "+db.settings.time_zone);
        }
        const filled=[],conflicts=[];
        const names={symbol:"标的",direction:"方向",entry_time:"挂单时间",exit_time:"平仓或撤单时间",...fields};
        for(const [k,v] of Object.entries(values)){
            const el=$("#"+k),old=el.value.trim();
            const partial=k.endsWith("_time")&&[...el.querySelectorAll("input")].some(i=>i.value.trim());
            if((!old&&!partial)||(k==="symbol"&&defaultSymbol)){
                if(old!==v){el.value=v;filled.push(names[k]);}
            }else if(old!==v&&!(k in fields&&Number(old)===Number(v)))conflicts.push(names[k]);
        }
        if(values.symbol)defaultSymbol=false;
        if(conflicts.length)warnings.unshift("已保留原值，请核对"+conflicts.join("、"));
        status([filled.length?"已补入"+filled.join("、"):"",...warnings].filter(Boolean).join("。")||"与已有字段一致");
        const visible=panel.querySelector(".dialog-body").getBoundingClientRect(),bounds=readout.getBoundingClientRect();
        if(bounds.bottom<visible.top||bounds.top>visible.bottom)readout.scrollIntoView({block:"center"});
        if(!exitCandidate||conflicts.length)return;
        const planKeys=["symbol","direction","entry_price","stop_loss","take_profit"];
        if(values.exit_time)planKeys.push("exit_time");
        const snapshot=planKeys.map(k=>val(k).trim());
        offer=document.createElement("button");
        offer.type="button";offer.className="emphasis";
        offer.textContent="采用平仓价 "+exitCandidate+" · "+exitReason+"，请核对";
        offer.onclick=()=>{
            if(planKeys.some((k,i)=>val(k).trim()!==snapshot[i])){
                toast("订单信息已修改，请手填平仓价");
                return;
            }
            if(!pending.checked&&!exit.value.trim()&&photos.includes(source))exit.value=exitCandidate;
            showOffer();
        };
        readout.append(offer);
        showOffer();
    }
    async function recognize(item){
        const current=()=>panel.open&&readout.isConnected&&photos.includes(item)&&source===item;
        try{
            const picture=new Image();
            picture.src=item.data;
            await picture.decode();
            if(!current())return;
            if(picture.naturalWidth*picture.naturalHeight>16000000)return status("图片过大，仅保留附件");
            const canvas=document.createElement("canvas");
            canvas.width=picture.naturalWidth;canvas.height=picture.naturalHeight;
            const ctx=canvas.getContext("2d");
            ctx.drawImage(picture,0,0);
            const data=ctx.getImageData(0,0,canvas.width,canvas.height);
            applyImage(LabTradeImage.read(data,symbols));
        }catch{
            if(current())status("无法识别这张截图，已保留附件，请手动填写。");
        }
    }
    function attachments(){
        $("#attachments").innerHTML=(x?.screenshots||[]).map((src,i)=>'<button data-old="'+i+'"><img width="85" src="thumb/'+esc(src)+'">'+(removed.has(src)?"撤销移除":"移除")+'</button>').join("")+
            photos.map((p,i)=>'<button data-new="'+i+'">'+(p.data?'<img width="85" src="'+p.data+'">':"读取中")+' ×</button>').join("");
    }
    $("#attachments").onclick=e=>{
        const el=e.target.closest("button");if(!el)return;
        if(el.dataset.old!=null){const src=x.screenshots[+el.dataset.old];if(removed.has(src))removed.delete(src);else removed.add(src);}
        else if(photos.splice(+el.dataset.new,1)[0]===source){
            source=null;status("已移除识别来源，表单中已填内容保留。");
        }
        attachments();
    };
    function addFiles(files){
        const single=!photos.length&&files.length===1;
        if(!photos.length&&!single)status("多张图片仅作附件。请单独粘贴一张订单图以自动识别。");
        for(const file of files){
            if(!file.type.startsWith("image/")||file.size>10485760){toast("请选择不超过 10 MB 的图片");continue;}
            const item={},reader=new FileReader();photos.push(item);
            if(single){source=item;status("正在本机识别仓位框…");}
            reader.onload=()=>{
                if(!readout.isConnected||!photos.includes(item))return;
                item.data=reader.result;attachments();
                if(item===source)recognize(item);
            };
            reader.onerror=()=>{
                if(!readout.isConnected||!photos.includes(item))return;
                photos.splice(photos.indexOf(item),1);
                if(source===item)status("图片读取失败");
                attachments();toast("图片读取失败");
            };
            reader.readAsDataURL(file);
        }
        attachments();
    }
    dateContext("entry_time","exit_time","同平仓日");
    dateContext("exit_time","entry_time","同挂单日");
    review.bind();attachments();
    $("#images").onchange=e=>{addFiles(e.target.files);e.target.value="";};
    panel.onpaste=e=>{if($("#images")&&e.clipboardData.files.length){e.preventDefault();addFiles(e.clipboardData.files);}};
}


// The sample is fixed across all excursion thresholds; a trade can satisfy several.
function excursionReport(){
    if(!matched.length)return "";
    const W=660,H=315,left=52,base=H-37,right=W-22;
    const mx=Math.max(1,...matched.map(x=>x.exc.mfe)),hi=Math.max(1,...matched.map(x=>x.r)),lo=Math.min(0,...matched.map(x=>x.r));
    const X=v=>left+(right-left)*v/mx,Y=v=>base-(base-15)*(v-lo)/(hi-lo);
    let svg='<rect x="'+X(1)+'" y="'+Y(0)+'" width="'+(right-X(1))+'" height="'+(base-Y(0))+'" fill="var(--inner)"/>';
    for(let i=0;i<5;i++){
        const v=lo+i*(hi-lo)/4,t=i*mx/4;
        svg+='<path class="tick" d="M'+left+' '+Y(v)+'H'+right+' M'+X(t)+' 15V'+base+'"/>'+
             '<text x="43" y="'+(Y(v)+4)+'" text-anchor="end">'+fmt(v,1)+'</text><text x="'+X(t)+'" y="'+(base+19)+'" text-anchor="middle">'+fmt(t,1)+'</text>';
    }
    svg+='<path stroke="var(--muted)" stroke-dasharray="4 3" d="M'+left+' '+Y(0)+'H'+right+' M'+X(1)+' 15V'+base+'"/>';
    for(const x of matched){
        const hint=stamp(x.openText)+" · "+x.direction+"\nMFE "+fmt(x.exc.mfe)+" R · 净收益 "+sign(x.r)+" R";
        svg+='<circle data-point="'+esc(hint)+'" '+act(()=>detail(x,matched))+' cx="'+X(x.exc.mfe)+'" cy="'+Y(x.r)+'" r="4.2" class="'+color(x.r)+'" fill="currentColor"/>';
    }
    const records=[.5,1,1.5,2,3].map(t=>{
        const hit=matched.filter(x=>x.exc.mfe>=t),lost=hit.filter(x=>x.r<=0);
        return tr(["≥ "+t+"R",hit.length,lost.length,pct(ratio(lost.length,hit.length)),num(mean(hit,x=>x.r))],()=>hitOrders(t,hit));
    }).join("");
    return grid("dash",card("最大浮盈与净收益",'<svg class="chart" viewBox="0 0 '+W+' '+H+'">'+svg+'</svg><p>横轴为最大毛浮盈 R，纵轴为实际净 R。阴影区内毛浮盈 ≥ 1R，平仓未盈利。</p>'),
        card("浮盈分档",table(["毛浮盈","触及","未盈利","未盈利率","均净 R"],records)+'<p>同一订单可计入多档。按持仓完整分钟和成交价估算。</p>'))+
        grid("duo",card("等候时长 · 累计净 R",rank(matched,"等待触价分钟")),card("估算持仓 · 累计净 R",rank(matched,"估算持仓分钟")));
}

let desktopTabs;
async function startDesktop(){
    const bridge=window.tradingLab;
    desktopTabs=createDesktop(bridge,await bridge?.readSession());
    await load();
    desktopTabs.ready();
    $("#splash")?.dispatchEvent(new Event("workbench-ready"));
}
startDesktop().catch(err=>{page.textContent="本地读取失败 · "+err.message;console.error(err);});
