/* Local OHLC renderer. The same transforms drive marks, rulers, zoom and linked cursors. */
(function(global){
"use strict";
const minute=60000, steps=[1,5,15,60], name=n=>n===60?"1h":n===0?"四图":n+"m";
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const candleColor=row=>row[4]>=row[1]?"rise":"fall";
const attr=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const shapes={
    cross:"M12 2v7m0 6v7M2 12h7m6 0h7M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    line:"M5.5 18.5l13-13M2 20a2 2 0 1 0 4 0 2 2 0 1 0-4 0M18 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    level:"M2 12h8m4 0h8M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    ruler:"M3 16 16 3l5 5L8 21zM7 12l3 3m0-6 2 2m1-5 3 3",
    undo:"M4 11h11a5 5 0 1 1 0 10h-4M9 6l-5 5 5 5",
    clear:"M4 7h16M9 4h6M6 7l1 14h10l1-14M10 11v6m4-6v6",
    focus:"M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6",
    restore:"M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6",
    home:"M4 4v6h6M4.5 9a8.5 8.5 0 1 1 0 7",
    in:"M5 12h14M12 5v14",out:"M5 12h14",
    levels:"M3 6h18M3 12h18M3 18h18M7 4v4m10 2v4M9 16v4"
};
const glyph=k=>'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[k]+'"/></svg>';
const tool=(k,label,body=glyph(k),on=null)=>'<button type="button" data-tool="'+k+'" title="'+label+'" aria-label="'+label+'"'+
    (on==null?"":' aria-pressed="'+on+'"')+'>'+body+'</button>';
const buttonNames=[["cross","十字线 · 拖动平移"],["line","趋势线 · 依次点两处"],["level","水平线 · 点选价格"],["ruler","量距 · 依次点两处"]];

function group(rows,step,until=Infinity) {
    const span=step*minute, result=[];
    for(const [t,o,h,l,c] of rows){
        if(t>until)break;
        const time=Math.floor(t/span)*span, prev=result.at(-1);
        if(!prev||prev[0]!==time)result.push([time,o,h,l,c]);
        else{prev[2]=Math.max(h,prev[2]);prev[3]=Math.min(l,prev[3]);prev[4]=c;}
    }
    return result;
}
function moving(data,n){
    let sum=0;
    return data.map((row,i)=>{
        sum+=row[4];if(i>=n)sum-=data[i-n][4];
        return i>=n-1?sum/n:null;
    });
}
function gap(value){
    const power=10**Math.floor(Math.log10(value)), v=value/power;
    return (v>5?10:v>2.5?5:v>2?2.5:v>1?2:1)*power;
}
function labelY(rows,top,end,space=18){
    const sort=rows.map(row=>({...row})).sort((a,b)=>a.y-b.y);
    sort.forEach((r,i)=>{r.axisY=Math.max(r.y,i?sort[i-1].axisY+space:top);});
    for(let i=sort.length-1;i>=0;i--)sort[i].axisY=Math.min(sort[i].axisY,i+1<sort.length?sort[i+1].axisY-space:end);
    return sort;
}
function fmtPrice(v,relative){
    if(relative)return (v>0?"+":"")+v.toFixed(3)+"%";
    return Number(v).toLocaleString("en-US",{maximumSignificantDigits:8});
}
function pref(k,fallback){
    try{const v=JSON.parse(localStorage.getItem("lab.chart."+k));return v??fallback;}catch{return fallback;}
}
function remember(k,v){try{localStorage.setItem("lab.chart."+k,JSON.stringify(v));}catch{/* Temporary view. */}}
let serial=0;
class LabChart {
    constructor(root,opts={}){
        this.id=++serial;this.root=root;this.opts=opts;
        this.mode=opts.mode??pref("mode",5);if(![...steps,0].includes(this.mode))this.mode=5;
        this.ma=opts.ma??!!pref("ma",false);this.levels=true;this.span=opts.span||82;
        this.tool="cross";this.pan=0;this.scale=1;this.shift=0;this.lines=[];this.plots=[];this.busy=false;
        this.last=null;this.abort=new AbortController();
        const listen=(el,key,fn,options={})=>el.addEventListener(key,fn,{...options,signal:this.abort.signal});
        root.classList.add("lc");
        root.innerHTML='<div class="lc-bar"></div><div class="lc-main"><div class="lc-pen"></div><div class="lc-panes" '+
            (opts.chartId?'id="'+attr(opts.chartId)+'" ':"")+'tabindex="0" aria-label="K 线图，滚轮缩放，拖动平移，双击复位"></div></div>';
        this.viewport=root.querySelector(".lc-panes");
        this.toolbar();
        listen(root,"click",ev=>{
            const key=ev.target.closest("button[data-tool]")?.dataset.tool;
            if(key){ev.preventDefault();this.command(key);}
        });
        listen(this.viewport,"pointerdown",ev=>this.down(ev));
        listen(this.viewport,"pointermove",ev=>this.move(ev));
        listen(this.viewport,"pointerleave",()=>{if(!this.drag)this.cross(null);});
        for(const key of ["pointerup","pointercancel","lostpointercapture"])listen(this.viewport,key,()=>{this.drag=null;});
        listen(this.viewport,"dblclick",ev=>{
            if(this.tool!=="cross")return;
            const hit=this.point(ev);
            if(!this.mode&&hit)this.command("period-"+hit.p.n);
            else this.command("home");
        });
        listen(this.viewport,"wheel",ev=>{
            const p=this.point(ev);if(!p)return;
            ev.preventDefault();
            if(p.x>p.right)this.scale=clamp(this.scale*(ev.deltaY>0?.89:1.12),.35,8);
            else this.zoom(ev.deltaY>0?1.15:1/1.15,clamp(p.x/p.right,0,1),p.p);
            this.paint();this.syncViewport();
        },{passive:false});
        listen(this.viewport,"keydown",ev=>{
            if(ev.altKey||ev.metaKey||ev.ctrlKey)return;
            const key={"+":"in","=":"in","-":"out",Home:"home",f:"focus",F:"focus"}[ev.key];
            if(key){ev.preventDefault();this.command(key);}
            else if(["ArrowLeft","ArrowRight"].includes(ev.key)){
                ev.preventDefault();
                if(this.opts.seek)this.opts.seek(ev.key==="ArrowLeft"?-1:1);
                else{this.pan=Math.max(0,this.pan+(ev.key==="ArrowLeft"?5:-5)*(this.mode||1));this.paint();this.syncViewport();}
            }
        });
        listen(document,"keydown",ev=>{
            if(ev.key!=="Escape"||!this.root.isConnected)return;
            if(this.focused||this.pending||this.tool!=="cross"){
                ev.preventDefault();ev.stopPropagation();
                this.pending=null;this.tool="cross";
                if(this.focused)this.command("focus");
                else{this.toolbar();this.paint();}
            }
        },{capture:true});
        this.observer=new ResizeObserver(()=>this.paint());this.observer.observe(this.viewport);
        this.paint();
    }
    toolbar(){
        const root=this.root, compact=this.opts.compact;
        root.querySelector(".lc-bar").innerHTML='<div class="lc-periods">'+[...steps,...(compact?[]:[0])].map(k=>
            tool("period-"+k,name(k),name(k),this.mode===k)).join("")+'</div><i></i>'+
            tool("ma","均线 MA 10 / 20","MA",this.ma)+(this.opts.trade?tool("levels","计划与成交标记",glyph("levels"),this.levels):"")+
            '<span class="lc-hint"></span>'+tool("out","缩小")+tool("in","放大")+tool("home","复位 · 双击图表")+
            (compact?"":tool("focus",this.focused?"退出聚焦 · Esc":"聚焦图表 · F",glyph(this.focused?"restore":"focus"))) ;
        root.querySelector(".lc-pen").innerHTML=buttonNames.map(([k,v])=>tool(k,v,glyph(k),this.tool===k)).join("")+
            '<i></i>'+tool("undo","撤销标记")+tool("clear","清空标记");
        this.penStatus();
    }
    penStatus(){
        for(const key of ["undo","clear"])this.root.querySelector('[data-tool="'+key+'"]').disabled=!this.lines.length&&!this.pending;
        const label=this.pending?"再点一次完成":this.tool==="cross"?(this.pan?"已平移 "+this.pan+"m":""):this.tool==="level"?"点选价格":"点选起点";
        this.root.querySelector(".lc-hint").textContent=this.busy?"正在保存…":label;
    }
    syncViewport(){
        if(!this.peer)return;
        const {pan,scale,shift,span}=this;
        Object.assign(this.peer,{pan,scale,shift,span});this.peer.paint();
    }
    zoom(factor,ratio=1,plot=this.plots[0]){
        const old=plot?.shown.length||this.span;
        this.span=clamp(Math.round(old*factor),12,380);
        this.pan=Math.max(0,this.pan+Math.round((old-this.span)*(1-ratio))*(plot?.n||1));
    }
    command(key,notify=true){
        this.pending=null;
        if(key.startsWith("period-")){
            this.mode=+key.slice(7);this.pan=0;this.scale=1;this.shift=0;
            if(!this.opts.compact)remember("mode",this.mode);
        }else if(buttonNames.some(([k])=>k===key))this.tool=key;
        else if(key==="ma"){this.ma=!this.ma;remember("ma",this.ma);}
        else if(key==="levels")this.levels=!this.levels;
        else if(key==="home"){this.span=this.opts.span||82;this.pan=0;this.scale=1;this.shift=0;}
        else if(key==="in"||key==="out")this.zoom(key==="in"?.8:1.25);
        else if(key==="focus"){
            this.focused=!this.focused;
            this.root.classList.toggle("lc-focus",this.focused);
            this.root.closest("dialog")?.classList.toggle("lc-own",this.focused);
        }else if(key==="undo"||key==="clear"){
            if(this.lines.length){this.lines=key==="undo"?this.lines.slice(0,-1):[];this.changed();}
        }
        this.toolbar();this.paint();
        if(notify&&(key.startsWith("period-")||key==="ma"))this.opts.onLayout?.({chartMode:this.mode,chartMA:this.ma});
        if(notify&&this.peer&&(key.startsWith("period-")||["home","in","out","ma"].includes(key))){
            if(key==="ma")this.peer.ma=!this.ma;
            this.peer.command(key,false);
        }
    }
    changed(){this.opts.onMarks?.(this.lines.map(line=>({...line})));}
    update(options){Object.assign(this.opts,options);this.paint();}
    destroy(){
        this.abort.abort();this.observer.disconnect();this.root.closest("dialog")?.classList.remove("lc-own");
        this.root.classList.remove("lc-focus");this.peer=null;
    }
    paint(){
        if(!this.root.isConnected||!this.viewport.clientWidth)return;
        const modes=this.mode?[this.mode]:steps;
        this.viewport.classList.toggle("lc-quad",modes.length>1);
        const W=Math.floor((this.viewport.clientWidth-(this.mode?0:1))/(this.mode?1:2));
        const H=Math.floor((this.viewport.clientHeight-(this.mode?0:1))/(this.mode?1:2))-27;
        if(W<90||H<60)return;
        this.plots=[];this.penStatus();
        this.viewport.innerHTML=modes.map((n,i)=>this.draw(n,W,H,i)).join("");
        this.plots.forEach((p,i)=>{if(p){p.box=this.viewport.children[i];p.svg=p.box.querySelector("svg");}});
        if(this.last!=null)this.cross(this.last,null,false);
    }
    draw(n,W,H,i){
        const cfg=this.opts, rel=!!cfg.series, data=rel?cfg.series[n]:group(cfg.bars||[],n,cfg.until);
        if(!data?.length){this.plots.push(null);return '<div class="lc-pane"><div class="empty">'+name(n)+' 暂无连续行情</div></div>';}
        const pan=clamp(Math.floor(this.pan/n),0,Math.max(0,data.length-12)),end=data.length-pan;
        const shown=data.slice(Math.max(0,end-this.span),end),start=end-shown.length;
        const step=n*minute, right=W-(rel?67:(W>530?98:81)), bottom=H-24, top=9;
        const slots=Math.max(12,shown.length),dx=(right-9)/(slots+2.2),x=k=>7+(k+.5)*dx;
        const levels=[],marks=[],events=[];
        const order=cfg.trade,until=cfg.until??Infinity;
        if(order&&this.levels){
            const e=order.exc||{},endAt=Math.floor(order.end/minute)*minute;
            for(const [label,price,color] of [["入",order.entry_price,"accent"],["损",order.stop_loss,"fall"],["盈",order.take_profit,"rise"],
                ["出",until>=(e.exit??endAt)?order.exit_price:null,"ma1"]]){
                if(+price>0)levels.push({label,price:+price,color});
            }
            for(const [t,label,color] of [[order.start,"挂","muted"],[e.fill,order.entry_status?"触":"入","accent"],[e.exit??endAt,"出","ma1"]]){
                if(t!=null&&Math.floor(t/minute)*minute<=until)events.push([t,label,color]);
            }
            if(order.entryTouch!=null&&order.entryTouch<=until&&order.entryTouch!==(e.exit??endAt))
                events.push([order.entryTouch,order.firstLevel==="TP"?"盈":"损",order.firstLevel==="TP"?"rise":"fall"]);
            if(e.match&&until>=endAt)marks.push([e.peakTime,e.bestPrice,"rise"],[e.troughTime,e.worstPrice,"fall"]);
        }
        const movingLines=this.ma?[10,20].map(k=>moving(data.slice(Math.max(0,start-20),end),k).slice(-shown.length)):[];
        const values=[...shown.flatMap(r=>[r[2],r[3]]),...levels.map(r=>r.price),...movingLines.flat().filter(v=>v!=null)];
        let low=Math.min(...values),high=Math.max(...values);
        if(cfg.range){low=cfg.range[0];high=cfg.range[1];}
        const height=(high-low||Math.abs(high)*.002||.002)*1.16/this.scale;
        const mid=(low+high)/2+height*this.shift;
        low=mid-height/2;high=mid+height/2;
        const y=v=>top+(high-v)/height*(bottom-top);
        const indexAt=t=>rel?shown.findIndex((b,i)=>t<=b[0]&&t>(shown[i-1]?.[0]??b[0]-step)):
            shown.findIndex(b=>t>=b[0]&&t<b[0]+step);
        const toTime=t=>{let k=indexAt(t);if(k<0)k=(t-shown[0][0])/step;return x(k);};
        const key="lc"+this.id+"p"+i, show=v=>fmtPrice(v,rel),time=t=>rel?(t?Math.round(t/minute)+"m":"此刻"):(cfg.local?.(t)||"");
        const info=r=>time(r[0])+"　开 "+(rel?show(r[1]):r[1])+"　高 "+(rel?show(r[2]):r[2])+"　低 "+(rel?show(r[3]):r[3])+"　收 "+(rel?show(r[4]):r[4]);
        const p={n,x,y,shown,top,right,bottom,dx,step,height,high,show,time,info,W,H,toTime,indexAt};this.plots.push(p);
        let svg='<defs><clipPath id="'+key+'"><rect width="'+right+'" height="'+bottom+'"/></clipPath></defs>';
        const tick=gap(height/Math.max(3,Math.round((bottom-top)/50)));
        for(let i=0,first=Math.ceil(low/tick),last=Math.floor(high/tick);i<=30&&first+i<=last;i++){
            const v=(first+i)*tick,py=y(v);
            svg+='<path class="lc-grid" d="M0 '+py+'H'+right+'"/><text x="'+(right+6)+'" y="'+(py+4)+'">'+show(v)+'</text>';
        }
        let candles="",hits="",traces="",axes="";
        for(let j=0;j<shown.length;j++){
            const r=shown[j],[t,o,h,l,c]=r,cx=x(j),col="var(--"+candleColor(r)+")";
            if(j%Math.max(1,Math.ceil(slots/Math.max(2,Math.floor(right/(rel?62:98)))))===0){
                const label=time(t);
                svg+='<path class="lc-grid" d="M'+cx+' 0V'+bottom+'"/><text x="'+clamp(cx,rel?22:38,right-33)+'" y="'+(H-7)+'" text-anchor="middle">'+
                    attr(rel?label:n===1?label.slice(-5):label.slice(5))+'</text>';
            }
            if(!rel&&j&&t-shown[j-1][0]>step)traces+='<path stroke="var(--muted)" stroke-dasharray="3 4" d="M'+(cx-dx/2)+' 0V'+bottom+'"/>';
            // Center one-pixel strokes on pixels, even when zoom leaves fractional bar spacing.
            const center=Math.floor(cx)+.5,width=2*Math.floor(dx*.325)+1,open=Math.round(y(o)),close=Math.round(y(c));
            candles+='<path stroke="'+col+'" d="M'+center+' '+Math.round(y(l))+'V'+Math.round(y(h))+'"/><rect x="'+(center-width/2)+'" y="'+Math.min(open,close)+'" width="'+width+'" height="'+
                Math.max(1,Math.abs(open-close))+'" fill="'+col+'"/>';
            hits+='<rect data-time="'+t+'" data-bar="'+attr(info(r))+'" x="'+(cx-dx/2)+'" width="'+dx+'" height="'+bottom+'" fill="transparent"/>';
            for(const [when,price,color] of marks)if(when>=t&&when<t+step){
                traces+='<circle cx="'+cx+'" cy="'+y(price)+'" r="4.5" fill="var(--plot)" stroke="var(--'+color+')" stroke-width="2"/>';
            }
            for(const [when,label,color] of events)if(when>=t&&when<t+step){
                const cy=label==="挂"?12:label==="出"?33:bottom-12;
                traces+='<path stroke="var(--'+color+')" stroke-dasharray="2 4" d="M'+cx+' 0V'+bottom+'"/><circle cx="'+cx+'" cy="'+cy+'" r="9" fill="var(--'+color+')"/><text x="'+cx+'" y="'+(cy+4)+'" text-anchor="middle" style="fill:var(--card)">'+label+'</text>';
            }
        }
        movingLines.forEach((arr,k)=>{
            const points=arr.map((v,j)=>v!=null?x(j)+","+y(v):"").join(" ");
            if(points.trim())traces+='<polyline points="'+points+'" fill="none" stroke="var(--'+(k?"ma2":"ma1")+')" stroke-width="1.35"'+(k?' stroke-dasharray="5 3"':'')+'/>';
        });
        const last=shown.at(-1);
        if(!levels.length)levels.push({price:last[4],label:"",color:candleColor(last)});
        const visible=levels.map(r=>({...r,y:y(r.price)})).filter(r=>r.y>=0&&r.y<=bottom);
        for(const l of labelY(visible,9,bottom-9,Math.min(18,(bottom-12)/visible.length))){
            traces+='<path stroke="var(--'+l.color+')" shape-rendering="crispEdges" stroke-dasharray="4 4" d="M0 '+(Math.floor(l.y)+.5)+'H'+right+'"/>';
            axes+='<rect x="'+right+'" y="'+(l.axisY-8)+'" width="'+(W-right)+'" height="16" fill="var(--plot)"/><text class="lc-price" x="'+(right+4)+'" y="'+(l.axisY+4)+'" style="fill:var(--'+l.color+');font-weight:600">'+(l.label?l.label+' ':'')+show(l.price)+'</text>';
        }
        svg+='<g clip-path="url(#'+key+')"><g shape-rendering="crispEdges">'+candles+'</g>'+traces+this.lines.filter(l=>l.at==null||l.at<=until).map(l=>this.line(l,p)).join("")+
            '<g class="lc-draft"></g>'+hits+'</g><path class="lc-grid" d="M0 '+bottom+'H'+right+'V0"/>'+axes+'<g class="lc-cross"></g>';
        return '<div class="lc-pane" data-period="'+n+'"><div class="lc-meta"><b>'+name(n)+'</b><span class="ohlc" style="color:var(--'+candleColor(last)+')">'+attr(info(last))+'</span>'+
            (this.ma?'<small><em>10</em> <em>20</em></small>':"")+'</div><svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+svg+'</svg></div>';
    }
    line(l,p){
        const {a,b,type}=l,x=p.toTime(a[0]),u=p.toTime(b[0]),y=p.y(a[1]),v=p.y(b[1]);
        if(type==="level")return '<path stroke="var(--pen)" stroke-width="1.3" d="M0 '+y+'H'+p.right+'"/><text x="7" y="'+(y-5)+'" style="fill:var(--pen)">'+p.show(a[1])+'</text>';
        let s='<path stroke="var(--pen)" stroke-width="1.6" d="M'+x+' '+y+'L'+u+' '+v+'"/>';
        if(type==="ruler"){
            const diff=b[1]-a[1],ratio=this.opts.series?diff/(100+a[1]):diff/a[1];
            const label=(ratio*100).toFixed(2)+"% · "+Math.round(Math.abs(b[0]-a[0])/minute)+"m"+(this.opts.risk?" · "+(diff/this.opts.risk).toFixed(2)+" R":"");
            const width=label.length*6.6+14,cx=clamp((x+u)/2,width/2,p.right-width/2),cy=clamp(Math.min(y,v)-14,11,p.bottom-11);
            const color=diff>0?"rise":diff<0?"fall":"ink";
            s+='<rect x="'+Math.min(x,u)+'" y="'+Math.min(y,v)+'" width="'+Math.abs(x-u)+'" height="'+Math.abs(y-v)+'" fill="none" stroke="var(--muted)" stroke-dasharray="2 4"/>'+
                '<rect x="'+(cx-width/2)+'" y="'+(cy-10)+'" width="'+width+'" height="20" rx="3" fill="var(--plot)" stroke="var(--border)"/><text text-anchor="middle" x="'+cx+'" y="'+(cy+4)+'" style="fill:var(--'+color+')">'+label+'</text>';
        }
        return s;
    }
    point(ev){
        for(const p of this.plots){
            if(!p)continue;
            const r=p.svg.getBoundingClientRect();
            if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)continue;
            const x=(ev.clientX-r.left)*p.W/r.width,y=(ev.clientY-r.top)*p.H/r.height;
            const k=clamp(Math.floor((x-7)/p.dx),0,p.shown.length-1);
            return {p,x,y,right:p.right,t:p.shown[k][0],v:p.high-(y-p.top)*p.height/(p.bottom-p.top)};
        }
    }
    down(ev){
        const point=this.point(ev);if(!point||ev.button!==0)return;
        const {p,x,y,t,v}=point;
        this.viewport.focus({preventScroll:true});
        if(x>=p.right||this.tool==="cross"){
            this.viewport.setPointerCapture(ev.pointerId);
            this.drag={x:ev.clientX,y:ev.clientY,pan:this.pan,dx:p.dx,n:p.n,scale:this.scale,shift:this.shift,h:p.bottom,axis:x>=p.right};
            return;
        }
        if(this.lines.length>=80||y>p.bottom)return;
        if(this.tool==="level"||this.pending){
            this.lines.push({type:this.tool,at:this.opts.until??0,a:this.pending||[t,v],b:[t,v]});
            this.pending=null;this.tool="cross";this.changed();this.toolbar();this.paint();
        }else{this.pending=[t,v];this.penStatus();}
    }
    move(ev){
        if(this.drag){
            const d=this.drag;
            if(d.axis)this.scale=clamp(d.scale*Math.exp((d.y-ev.clientY)/160),.35,8);
            else{
                const size=this.opts.series?(this.opts.series[d.n].length-12)*d.n:(this.opts.bars?.length||0)-12*d.n;
                this.pan=clamp(d.pan+Math.round((ev.clientX-d.x)/d.dx)*d.n,0,Math.max(0,size));
                this.shift=clamp(d.shift+(ev.clientY-d.y)/d.h,-3,3);
            }
            this.paint();this.syncViewport();return;
        }
        const point=this.point(ev);
        this.cross(point?.t??null,point);
    }
    cross(t,point,notify=true){
        this.last=t;
        for(const p of this.plots){
            if(!p)continue;
            const cursor=p.svg.querySelector(".lc-cross"),draft=p.svg.querySelector(".lc-draft");
            const k=t==null?-1:p.indexAt(t);
            const bar=p.shown[k]||p.shown.at(-1),ohlc=p.box.querySelector(".ohlc");
            ohlc.textContent=p.info(bar);
            ohlc.style.color="var(--"+candleColor(bar)+")";
            draft.innerHTML="";
            if(k<0){cursor.innerHTML="";continue;}
            const x=p.x(k),y=point?.p===p?point.y:p.y(p.shown[k][4]),when=p.time(p.shown[k][0]);
            const tx=clamp(x,55,p.right-55),ty=clamp(y,9,p.bottom-9);
            const value=point?.p===p?point.v:p.shown[k][4];
            cursor.innerHTML='<path stroke="var(--muted)" stroke-dasharray="3 3" d="M'+x+' 0V'+p.bottom+'M0 '+y+'H'+p.right+'"/>'+
                '<rect x="'+(tx-54)+'" y="'+(p.bottom+1)+'" width="108" height="21" rx="3"/><text x="'+tx+'" y="'+(p.bottom+15)+'" text-anchor="middle">'+attr(when)+'</text>'+
                '<rect x="'+p.right+'" y="'+(ty-9)+'" width="'+(p.W-p.right)+'" height="18"/><text x="'+(p.right+4)+'" y="'+(ty+4)+'">'+p.show(value)+'</text>';
            if(this.pending&&point?.p===p)draft.innerHTML=this.line({type:this.tool,a:this.pending,b:[t,value]},p);
        }
        if(this.peer&&notify)this.peer.cross(t,null,false);
    }
}
global.LabChart=LabChart;
if(typeof module!=="undefined")module.exports={group,moving,gap,labelY};
})(globalThis);
