"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {sample,project,interpolate,wordmarkOnLeft,load,createMarket}=require("../studio/splash-chart.js");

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

test("Splash and home share one sample, cache read and refresh even when the splash closes early",async()=>{
    const requests=[],splash=[],home=[],closed=new AbortController();
    const cached=rows(160),live=rows(161);
    let release;
    const latest=new Promise(resolve=>release=resolve);
    const feed=createMarket(path=>{
        requests.push(path);
        if(path==="splash-cache")return {bars:cached,source:"cache",stale:true};
        return latest;
    });
    const pending=feed.refresh();
    feed.subscribe((...args)=>splash.push(args),closed.signal);
    feed.subscribe((...args)=>home.push(args));
    assert.equal(splash[0][0],feed.sample);
    assert.equal(home[0][0],feed.sample);
    assert.deepEqual(home[0].slice(1),["sample",0]);
    await feed.refresh(); // A concurrent refresh must not start another request.
    assert.equal(splash[1][0],home[1][0]);
    assert.deepEqual(home[1],[project(cached),"cache",cached.at(-1)[0]]);
    closed.abort();
    release({bars:live,source:"live"});
    await pending;
    assert.equal(splash.length,2);
    assert.deepEqual(home[2],[project(live),"live",live.at(-1)[0]]);
    const reopened=[];
    feed.subscribe((...args)=>reopened.push(args));
    assert.equal(reopened[0][0],home[2][0]);
    assert.deepEqual(requests,["splash-cache","splash-market"]);
});

test("Changing symbols clears the previous chart and ignores late results from the old symbol",async()=>{
    const seen=[],cached=rows(),next=rows(61);
    let symbol="BTC",signal,release;
    const feed=createMarket((path,requestSignal)=>{
        if(symbol==="SOL")return {bars:next,source:"cache",stale:false};
        if(path==="splash-cache")return {bars:cached,source:"cache",stale:true};
        signal=requestSignal;
        return new Promise(resolve=>release=resolve);
    });
    feed.subscribe((...args)=>seen.push(args));
    const previous=feed.refresh();
    await Promise.resolve();
    symbol="SOL";
    await feed.refresh({reset:true});
    assert.ok(signal.aborted);
    release({bars:rows(162),source:"live"});
    await previous;
    await feed.refresh(); // The same hourly cache should not trigger a replay.
    assert.deepEqual(seen.map(([,source])=>source),["sample","cache","sample","cache"]);
    assert.equal(seen[2][0],feed.sample);
    assert.deepEqual(seen.at(-1),[project(next),"cache",next.at(-1)[0]]);
});

test("When direction changes the body collapses at the crossing and EMA moves with it",()=>{
    const a=[{open:40,high:15,low:50,close:20,average:25}];
    const b=[{open:80,high:75,low:110,close:100,average:95}];
    assert.deepEqual(interpolate(a,b,.5),[{open:60,high:45,low:80,close:60,average:60}]);
});
