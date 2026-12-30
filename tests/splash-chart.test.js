"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {sample,project,interpolate,wordmarkOnLeft,load}=require("../studio/splash-chart.js");

function rows(count=60){
    return Array.from({length:count},(_,i)=>[i*3600000,100,102,97,100]);
}

test("The 60 visible hourly candles use EMA20 with earlier closes as a warm-up",()=>{
    const feed=rows(100);
    feed[40][4]=102;
    const visible=project(feed);
    assert.equal(visible.length,60);
    const {average,close,open}=visible[0];
    // The linear price transform preserves weights even with an inverted Y axis.
    assert.ok(Math.abs((average-open)/(close-open)-2/21)<1e-10);
    assert.ok(Math.abs((visible[1].average-open)/(average-open)-19/21)<1e-10);
    assert.equal(project(feed.slice(40))[0].average,close);
});

test("A broken, short, unordered or flat series leaves the fallback intact",()=>{
    for(const bad of [null,{},[],rows(59),rows().reverse(),rows().fill([0,99,102,95,100]),
        rows().map(([t])=>[t,101,101,101,101])]){
        assert.equal(project(bad),null);
    }
    for(const invalid of [[0,100,99,98,100],[0,100,101,101,100],[0,100,110,0,100],
        [0,100,110,95,NaN],[0,100,110,95,"99"],null]){
        assert.equal(project([invalid,...rows().slice(1)]),null);
    }
    assert.equal(sample().length,60);
});

test("A downtrend uses the full height and moves the title instead of squeezing the chart",()=>{
    const offline=sample();
    const fall=project(rows().map(([t],i)=>[t,100-i,101-i,97-i,99-i]));
    assert.equal(wordmarkOnLeft(offline),false);
    assert.equal(wordmarkOnLeft(fall),true);
    assert.equal(fall[0].high,32);
    assert.equal(fall.at(-1).low,426);
    assert.equal(interpolate(offline,fall,0),offline);
    assert.equal(interpolate(offline,fall,1),fall);
    for(const t of [0,.1,.25,.5,.75,.9,1]){
        interpolate(offline,fall,t).forEach(({open,high,low,close,average})=>{
            assert.ok(high<=Math.min(open,close)&&low>=Math.max(open,close));
            assert.ok(Math.min(high,average)>=32-1e-6);
            assert.ok(Math.max(low,average)<=426+1e-6);
        });
    }
});

test("Ranging prices stay above the title, with room for both wicks and EMA",()=>{
    const sideways=project(rows().map(([t],i)=>[t,100,102,97,100+Math.sin(i)]));
    assert.ok(sideways.every(c=>Math.max(c.low,c.average)<=300));
    assert.equal(wordmarkOnLeft(sideways),false);
});

test("A fresh cache is enough. An expired cache plays immediately and can be refreshed",async()=>{
    const bars=rows(),cached={bars,source:"cache",stale:false};
    const requests=[],shown=[];
    const read=async path=>{
        requests.push(path);
        if(path==="splash-cache")return cached;
        assert.deepEqual(shown,["cache"]);
        return {bars,source:"live"};
    };
    const show=(_,source)=>shown.push(source);
    await load(read,show);
    assert.deepEqual(requests,["splash-cache"]);
    assert.deepEqual(shown,["cache"]);
    requests.length=shown.length=0;
    cached.stale=true;
    await load(read,show);
    assert.deepEqual(requests,["splash-cache","splash-market"]);
    assert.deepEqual(shown,["cache","live"]);
});

test("A failed refresh does not replay the cache or displace the simulation",async()=>{
    const cached={bars:rows(),stale:true,source:"cache"};
    const miss={bars:[],source:"sample"};
    for(const [first,next,expected] of [
        [cached,cached,["cache"]],[cached,undefined,["cache"]],[miss,miss,[]],
        [undefined,undefined,[]],[miss,{bars:rows(),source:"live"},["live"]],
        [miss,cached,["cache"]]
    ]){
        const seen=[];
        await load(async path=>path==="splash-cache"?first:next,(_,source)=>seen.push(source));
        assert.deepEqual(seen,expected);
    }
});

test("When direction changes the body collapses at the crossing and EMA moves with it",()=>{
    const a=[{open:40,high:15,low:50,close:20,average:25}];
    const b=[{open:80,high:75,low:110,close:100,average:95}];
    assert.deepEqual(interpolate(a,b,.5),[{open:60,high:45,low:80,close:60,average:60}]);
});
