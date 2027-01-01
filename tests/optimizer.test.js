const test=require("node:test");
const assert=require("node:assert/strict");
const {stats,simulate}=require("../studio/analytics.js");
const {grid,optimize}=require("../studio/optimizer.js");

function sample(){
    return Array.from({length:64},(_,i)=>{
        const start=Date.UTC(2024,0,1)+Math.floor(i/4)*86400000+i%4*1800000;
        const end=start+(i%9?30:1440)*60000;
        const r=[-1.1,2.3,-1.2,-.9,3.8,.1,-1][i%7];
        const day=t=>new Date(t).toISOString().slice(0,10);
        return {id:String(i),day:day(start),close:day(end),start,end,r,net:r*5,cost:.1,risk:5,
            created_at:new Date(start).toISOString(),planned_rr:i%5===0?2.4999:3+i%3,
            entry_method:i%4?"回调挂单":"趋势追单"};
    });
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+" != "+b);
test("All tiers and fixed 2.5 keep historical costs and report exact progress",()=>{
    let size=0;
    for(const p of grid(false)){size++;assert.equal(p.cost,1);}
    assert.equal(size,62400);
    const progress=[];
    const result=optimize(sample(),true,x=>progress.push(x.done));
    assert.equal(progress.at(-1),6240);
    assert.ok(progress.every((n,i)=>i===0||n>progress[i-1]));
    for(const list of Object.values(result.rankings))for(const x of list)assert.equal(x.p.minPlan,2.5);
});
test("All leaderboards match manual simulation, including overlapping and tied closes",()=>{
    const rows=sample().reverse().map(Object.freeze);
    const {rankings,baseline,validation}=optimize(rows);
    assert.equal(baseline.n,64);
    const scores={"收益":x=>x.r,"回撤":x=>-x.dd,"均衡":x=>x.r-x.dd,"稳定性":x=>x.floor};
    for(const [key,list] of Object.entries(rankings)){
        const seen=new Set();
        assert.ok(list.length);
        for(const [i,s] of list.entries()){
            const {kept}=simulate(rows,s.p);
            const ids=kept.map(x=>x.id).join();
            assert.ok(!seen.has(ids));seen.add(ids);
            const ref=stats(kept);
            for(const k of ["n","dd","r","wr"])close(ref[k],s[k]);
            close(stats(kept.filter(x=>x.day>=validation.start)).r,s.tail);
            if(key!=="收益")assert.ok(s.n>=.6*rows.length);
            if(i)assert.ok(scores[key](list[i-1])>=scores[key](s));
        }
    }
});
test("Validation ignores future outcomes, including trades still open at the cut",()=>{
    const rows=sample(),a=optimize(rows,true);
    const v=a.validation;
    assert.ok(v.train.n+v.n<rows.length);
    const changed=rows.map(x=>x.close>=v.start?{...x,r:-50}:{...x});
    const b=optimize(changed,true);
    assert.deepEqual(v.winner.p,b.validation.winner.p);
    close(v.winner.r,b.validation.winner.r);
    assert.notEqual(v.winner.tail,b.validation.winner.tail);
    for(const [i,w] of a.periods.entries()){
        const {kept}=simulate(rows,w.winner.p);
        close(w.winner.r,stats(kept.filter(x=>x.close<w.start)).r);
        close(w.winner.test.r,stats(kept.filter(x=>x.day>=w.start&&(!w.end||x.day<w.end))).r);
        close(a.baseline.slices[i+1].r,stats(rows.filter(x=>x.day>=w.start&&(!w.end||x.day<w.end))).r);
    }
});
test("Short samples, missing timestamps, no matches and duplicate portfolios",()=>{
    const one=sample()[0];
    const out=optimize([one,{...one,start:null}]);
    assert.equal(out.missing,1);
    assert.equal(out.distinct,1);
    assert.equal(out.rankings["收益"][0].k,0);
    assert.equal(out.validation,null);
    assert.deepEqual(out.rankings["稳定性"],[]);
    assert.equal(optimize([one],true).distinct,0);
    assert.throws(()=>optimize([]),/完整/);
});
