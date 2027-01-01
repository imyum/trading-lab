"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {tmpdir} = require("node:os");
const {mkdtemp, mkdir, readdir, rm, writeFile} = require("node:fs/promises");
const {openSession} = require("../desktop/session.cjs");
const {restoreTab,restoreTabs} = require("../studio/desktop.js");

async function journal(t) {
    const dir = await mkdtemp(path.join(tmpdir(),"trading-lab-tabs-"));
    t.after(() => rm(dir,{recursive:true,force:true,maxRetries:3}));
    return dir;
}

const snapshot = {
    version:1, active:1,
    tabs:[{key:"new",query:"回撤"},{key:"calendar",month:"2025-07"},{key:"new"}],
    layout:{metrics:[],tools:["calendar","risk","wallet"],columns:3}
};

test("sessions survive reopening per journal and rapid changes commit in order", async t => {
    const dir = await journal(t);
    const store = openSession(dir);
    assert.equal(await store.read(),undefined);
    const results = await Promise.all([2,0,1].map(active => store.write(JSON.stringify({...snapshot,active}))));
    assert.deepEqual(results,[true,true,true]);
    assert.deepEqual(await openSession(dir).read(),snapshot);
    assert.deepEqual(await readdir(dir),["desktop-session.json"]);
    assert.equal(await openSession(await journal(t)).read(),undefined);
});

test("invalid writes preserve the last complete session and do not poison the queue", async t => {
    const dir = await journal(t);
    const store = openSession(dir);
    assert.equal(await store.write(JSON.stringify(snapshot)),true);
    for (const invalid of ["{", '{"version":1,"tabs":[]}', "x".repeat(1024*1024+1), null]) {
        assert.equal(await store.write(invalid),false);
    }
    assert.deepEqual(await store.read(),snapshot);
    const next = {...snapshot,active:2};
    assert.equal(await store.write(JSON.stringify(next)),true);
    assert.deepEqual(await store.read(),next);
});

test("an interrupted replacement or damaged snapshot cannot block startup", async t => {
    const dir = await journal(t);
    const store = openSession(dir);
    const file = path.join(dir,"desktop-session.json");
    await mkdir(file);
    assert.equal(await store.write(JSON.stringify(snapshot)),false);
    assert.deepEqual(await readdir(dir),["desktop-session.json"]);
    await rm(file,{recursive:true});
    await writeFile(file,"{");
    assert.equal(await store.read(),undefined);
    await writeFile(file,JSON.stringify({version:99}));
    assert.equal(await store.read(),undefined);
    assert.equal(await store.write(JSON.stringify(snapshot)),true);
    await writeFile(file+".aborted.tmp","{");
    assert.deepEqual(await openSession(dir).read(),snapshot);
});

test("legacy sessions keep the active copy and the leftmost of each other page", () => {
    const keys = ["wallet","new","wallet","calendar","new","calendar","retired"];
    const saved = {active:2,tabs:keys.map((key,y)=>({key,y}))};
    const make = state => restoreTab(state,{wallet:"钱包记录",calendar:"交易日历"},{});
    const {tabs,active} = restoreTabs(saved,make);
    assert.deepEqual(tabs.map(t=>[t.key,t.y]),[["new",1],["wallet",2],["calendar",3]]);
    assert.equal(active,tabs[1]);
    assert.equal(restoreTabs(null,make).active.key,"new");
});

test("tab restoration restricts destinations, filters and view settings to known values", () => {
    const restore = data => restoreTab(data,{orders:"订单管理"},{serial:"订单号",start:"挂单时间"});
    const blank = restore();
    assert.deepEqual(restore({
        key:"constructor",sortKey:"__proto__",query:{},calendarAll:"no",calendarPeriod:4,
        selectedStart:6,month:[],mode:"",filters:{grade:1,q:{},mistake:[null],extra:true},
        ledgerPage:-1,y:NaN,id:82,order:{}
    }),blank);
    assert.deepEqual(restore({
        key:"orders",sortKey:"serial",descending:false,ledgerPage:3,query:"日历",y:850,
        filters:{q:"test",basis:"平仓",from:"2025-07-01",grade:["",3,"A"],other:"忽略"}
    }),{...blank,key:"orders",sortKey:"serial",descending:false,ledgerPage:3,query:"日历",y:850,
        filters:{q:"test",basis:"平仓",from:"2025-07-01",grade:["","A"]}});
});
