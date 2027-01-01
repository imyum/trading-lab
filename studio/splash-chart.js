"use strict";

// Both the offline animation and the market feed use the same 840 × 460 design grid.
const splashChart = (() => {
    const count=60, period=20;
    function sample(){
        // Preserve the original silhouette while leaving a little variation between launches.
        const closes=[
            377,388,367,351,335,345,316,298,307,287,271,290,279,306,324,
            301,310,289,274,240,251,225,209,217,192,170,184,199,211,174,
            162,152,166,144,119,131,105,134,124,151,169,155,183,165,176,
            149,131,105,117,98,87,64,80,97,73,83,63,76,57,46
        ];
        const wick=()=>4+Math.random()*14;
        let last=104;
        return project(closes.map((y,i)=>{
            const open=last,close=last=500-y+Math.random()*8-4;
            return [i,open,Math.max(open,close)+wick(),Math.min(open,close)-wick(),close];
        }));
    }

    function project(rows){
        if(!Array.isArray(rows)||rows.length<count)return null;
        // Warm the EMA on every earlier close, then project only the visible tail.
        const visible=[],alpha=2/(period+1);
        let average,previous=-Infinity;
        for(let i=0;i<rows.length;i++){
            if(!Array.isArray(rows[i]))return null;
            const [time,open,high,low,close]=rows[i];
            if(!Number.isSafeInteger(time)||time<=previous||
                ![open,high,low,close].every(n=>Number.isFinite(n)&&n>0)||
                high<Math.max(open,close)||low>Math.min(open,close))return null;
            previous=time;
            average=average==null?close:average+alpha*(close-average);
            if(i>=rows.length-count)visible.push({open,high,low,close,average});
        }
        const max=Math.max(...visible.map(c=>Math.max(c.high,c.average)));
        const min=Math.min(...visible.map(c=>Math.min(c.low,c.average)));
        if(max===min)return null;
        // Keep ranging markets in the upper half. Give trends their full height in
        // either direction, without letting a single opening or closing spike decide.
        const mean=bars=>bars.reduce((sum,c)=>sum+c.close,0)/bars.length;
        const drift=Math.abs(mean(visible.slice(-8))-mean(visible.slice(0,8)))/(max-min);
        const height=268+126*Math.max(0,Math.min(1,(drift-.2)/.3));
        const y=value=>32+height*((max-value)/(max-min));
        return visible.map(c=>({open:y(c.open),high:y(c.high),low:y(c.low),close:y(c.close),average:y(c.average)}));
    }

    function wordmarkOnLeft(chart){
        // The title starts near y=340 on the design grid. Include wicks and the
        // EMA in both margins, and keep the current composition for a close call.
        const bottom=bars=>Math.max(...bars.map(c=>Math.max(c.low,c.average)));
        const right=bottom(chart.slice(36));
        return right>326&&right>bottom(chart.slice(0,26))+24;
    }

    async function load(read,show,cacheFirst=true){
        const cached=cacheFirst?await read("splash-cache"):null;
        const initial=project(cached?.bars);
        if(initial){
            show(initial,"cache",cached.bars.at(-1)[0]);
            if(!cached.stale)return;
        }
        const latest=await read("splash-market");
        if(initial&&latest?.source==="cache")return; // Refresh failed. Keep the cached curve still.
        const updated=project(latest?.bars);
        if(updated)show(updated,latest.source==="cache"?"cache":"live",latest.bars.at(-1)[0]);
    }

    // The splash and home page share one projection, including during session restore.
    function createMarket(read){
        const fallback=sample(),listeners=new Set();
        let current={chart:fallback,source:"sample",stamp:0},request;
        function subscribe(show,signal){
            if(signal?.aborted)return;
            listeners.add(show);
            signal?.addEventListener("abort",()=>listeners.delete(show),{once:true});
            show(current.chart,current.source,current.stamp);
        }
        function publish(chart,source,stamp){
            // An hourly check can return the very same CSV. Don't restart the animation.
            if(source==="cache"&&stamp<=current.stamp&&current.source!=="sample")return;
            current={chart,source,stamp};
            for(const show of listeners)show(chart,source,stamp);
        }
        async function refresh({reset=false}={}){
            if(reset){
                request?.abort();
                publish(fallback,"sample",0);
            }else if(request)return;
            const controller=request=new AbortController();
            const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(4850)]);
            try{
                await load(path=>signal.aborted?undefined:read(path,signal),(chart,source,stamp)=>{
                    if(!signal.aborted)publish(chart,source,stamp);
                },current.source==="sample");
            }finally{
                if(request===controller)request=undefined;
            }
        }
        return {sample:fallback,subscribe,refresh};
    }

    function interpolate(from,to,t){
        if(t<=0)return from;
        if(t>=1)return to;
        const f=t*t*(3-2*t);
        return from.map((a,i)=>{
            const mix=k=>a[k]+(to[i][k]-a[k])*f;
            return {open:mix("open"),high:mix("high"),low:mix("low"),close:mix("close"),average:mix("average")};
        });
    }
    return {sample,project,interpolate,wordmarkOnLeft,load,createMarket};
})();

if(typeof module!=="undefined")module.exports=splashChart;
