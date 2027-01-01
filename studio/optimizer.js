"use strict";
// One worker per run. Only the shortlists and time checks go back to the page.
if(typeof importScripts==="function")importScripts("analytics.js");
(function(engine){
    const plans=[0,1,1.5,2,2.5,3,3.5,4,4.5,5];
    function* grid(locked){
        for(const cap of [0,2,3,4,5,6,7,8,10,12])
        for(const loss of [0,1,1.5,2,2.5,3,4,5])
        for(const streak of [0,1,2,3,4,5])
        for(const pause of streak?[15,30,60,120,240]:[60])
        for(const minPlan of locked?[2.5]:plans)
        for(const method of ["","回调挂单","趋势追单"])
            yield {cap,loss,streak,pause,minPlan,method,cost:1};
    }
    const count=p=>[p.cap,p.loss,p.streak,p.minPlan,p.method].filter(Boolean).length;
    const better=(a,b)=>b.r-a.r||a.k-b.k||a.dd-b.dd;
    const blank=()=>({n:0,r:0,dd:0,peak:0,w:0});
    function add(s,r){
        s.n++;s.r+=r;s.peak=Math.max(s.peak,s.r);
        s.dd=Math.max(s.dd,s.peak-s.r);
        if(r>0)s.w++;
    }
    function optimize(rows,locked=false,progress=()=>{}){
        const ordered=engine.entryOrder(rows);
        if(!ordered.length)throw Error("没有挂单与平仓时间完整的交易");
        const days=[...new Set(ordered.map(x=>x.day))];
        const cuts=days.length>=8?[15,23,31,39].map(i=>days[Math.floor(i*days.length/48)]):[];
        const periods=cuts.map((start,i)=>({start,end:cuts[i+1]||null}));
        const plan=engine.replayPlan(ordered);
        const part=d=>cuts.filter(c=>d>=c).length;
        // Freeze the sort order once. A carry trade affects future state but cannot
        // contribute a result to training before it settles.
        const closed=plan.closes.map(i=>{
            const x=ordered[i];
            return {i,r:x.r,bucket:part(x.day),phase:part(x.close)};
        });
        const bits=new Uint16Array(Math.ceil(closed.length/16));
        function mark(x,why,i){
            if(!why)bits[i>>4]|=1<<(i&15);
        }
        function select(p){
            bits.fill(0);
            engine.replayOrders(ordered,p,false,mark,plan);
        }
        function score(p,k){
            const full=blank(),slices=Array.from({length:cuts.length+1},blank),train=[];
            let next=0,tail=0;
            for(const x of closed){
                while(next<x.phase){train.push({...full});next++;}
                if(!(bits[x.i>>4]&(1<<(x.i&15))))continue;
                add(full,x.r);add(slices[x.bucket],x.r);
                if(x.bucket>=3)tail+=x.r;
            }
            while(train.length<cuts.length)train.push({...full});
            return {p,k,...full,slices,train,tail};
        }
        const base={cost:1};
        select(base);
        const baseline=score(base,0);
        const picks=new Map(), total=locked?6240:62400;
        function consider(p){
            select(p);
            const key=String.fromCharCode(...bits),k=count(p);
            // Identical portfolios have identical scores at every cut. A tie
            // keeps the earlier grid entry unless this rule is simpler.
            if(picks.get(key)?.k<=k)return;
            const s=score(p,k);
            for(let i=0;i<cuts.length;i++){
                const fit=s.train[i], prev=periods[i].winner;
                if(!fit.n)continue;
                const candidate={...fit,k:s.k,p};
                // Ties use only training metrics and the fixed grid order.
                if(!prev||better(candidate,prev)<0)
                    periods[i].winner={...candidate,test:s.slices[i+1],tail:s.tail};
            }
            if(s.n){
                const floor=cuts.length?Math.min(...s.slices.map((v,i)=>v.r-baseline.slices[i].r)):null;
                picks.set(key,{p,k,n:s.n,r:s.r,dd:s.dd,wr:s.w/s.n,tail:s.tail,floor});
            }
        }
        let done=0;
        for(const p of grid(locked)){
            consider(p);
            if(++done%512===0||done===total)progress({done,total});
        }
        const all=[...picks.values()].sort(better);
        const shortlist=all.filter(x=>x.n>=baseline.n*.6);
        const top=cmp=>[...shortlist].sort((a,b)=>cmp(a,b)||better(a,b)).slice(0,8);
        const rankings={
            "收益":all.slice(0,8),
            "回撤":top((a,b)=>a.dd-b.dd),
            "均衡":top((a,b)=>(b.r-b.dd)-(a.r-a.dd)),
            "稳定性":cuts.length?top((a,b)=>b.floor-a.floor):[]
        };
        const split=periods[2];
        const validation=split?.winner?{
            start:split.start, train:baseline.train[2], winner:split.winner,
            tail:baseline.tail,n:baseline.slices[3].n+baseline.slices[4].n
        }:null;
        return {rankings,baseline,validation,periods,total,distinct:all.length,days:days.length,
            missing:rows.length-ordered.length,plans};
    }
    if(typeof module!=="undefined")module.exports={optimize,grid};
    else self.onmessage=({data})=>{
        try{
            const result=optimize(data.rows,data.locked,msg=>self.postMessage(msg));
            self.postMessage({result});
        }catch(err){self.postMessage({error:err.message});}
    };
})(typeof module!=="undefined"?require("./analytics.js"):{entryOrder,replayPlan,replayOrders});
