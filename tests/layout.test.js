"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {normalizeLayout,layoutRows,moveLayoutCard,removeLayoutCard} = require("../studio/layout.js");

const normalize = value => normalizeLayout(value,{netR:{},risk:{},wallet:{}},{home:"复盘总览",orders:"订单管理",risk:"回撤与成本"});
test("new tab defaults, intentional empty sections and malformed preferences",()=>{
    const defaults = {
        metrics:["netR","drawdown","winRate","holding","wallet"],
        tools:["home","calendar","risk","orders"], columns:4
    };
    assert.deepEqual(normalize(),defaults);
    assert.deepEqual(normalize({metrics:["gone"],tools:{},columns:7}),defaults);
    const empty = {metrics:[],tools:[],columns:5};
    assert.deepEqual(normalize(empty),empty);
});
test("layout preserves order without inherited keys, invalid items or duplicate IDs",()=>{
    const saved = {metrics:["risk",42,"netR","risk"],tools:["orders","__proto__",null,"constructor","risk"],columns:3};
    const draft = normalize(saved);
    assert.deepEqual(draft,{metrics:["risk","netR"],tools:["orders","risk"],columns:3});
    draft.tools.pop();
    assert.equal(saved.tools.length,5);
});

test("only selected menu items can start manual rows, in display order",()=>{
    const saved = {metrics:["netR","wallet","risk"],tools:["risk","orders","home"],columns:4,
        metricBreaks:["wallet"],toolBreaks:["home","missing","risk","orders","home","__proto__",null]};
    const draft = normalize(saved);
    assert.deepEqual(draft,{metrics:saved.metrics,tools:saved.tools,columns:4,toolBreaks:["orders","home"]});
    assert.deepEqual(normalize(JSON.parse(JSON.stringify(draft))),draft);
    assert.deepEqual(normalize({...saved,tools:[]}),{metrics:saved.metrics,tools:[],columns:4});
    assert.deepEqual(normalize({tools:["gone"],toolBreaks:["orders"]}),normalize());
    assert.deepEqual(normalize({...saved,toolBreaks:"orders"}),{metrics:saved.metrics,tools:saved.tools,columns:4});
});

const menu = (ids,breaks="") => ({tools:[...ids],columns:3,...(breaks && {toolBreaks:[...breaks]})});
const rows = layout => layoutRows(layout,"tools").map(row=>row.join(""));
const move = (layout,key,row,index) => moveLayoutCard(layout,"tools",key,{row,index});
const split = (layout,key,row) => moveLayoutCard(layout,"tools",key,{row,newRow:true});

test("insertion uses the original row and slot, including the trailing edge of a full row",()=>{
    const layout = menu("abcdefg");
    assert.deepEqual(rows(move(layout,"g",0,1)),["agb","cde","f"]);
    assert.deepEqual(rows(move(layout,"g",0,3)),["abc","gde","f"]);
    assert.deepEqual(rows(move(layout,"a",1,2)),["bcd","eaf","g"]);
    assert.deepEqual(rows(move(layout,"a",0,3)),["bca","def","g"]);
    assert.deepEqual(rows(move(layout,"a",2,1)),["bcd","efg","a"]);
    assert.deepEqual(layout,menu("abcdefg"));
    for (const target of [null,{row:0,index:0},{row:0,index:1},{row:1,index:-1},
        {row:2,index:2},{row:3,index:0},{row:4,newRow:true}]) {
        assert.equal(moveLayoutCard(layout,"tools","a",target),layout);
    }
    assert.equal(move(layout,"missing",0,1),layout);
});

test("overflow pushes into manual rows and a vacancy is filled only inside its own group",()=>{
    const layout = menu("abcdefgh","dg");
    const moved = move(layout,"h",0,1);
    assert.deepEqual(rows(moved),["ahb","cde","fg"]);
    assert.deepEqual(moved.toolBreaks,["c","f"]);
    assert.deepEqual(rows(move(layout,"d",2,1)),["abc","ef","gdh"]);
    assert.deepEqual(move(layout,"d",2,1).toolBreaks,["e","g"]);
    assert.deepEqual(rows(move(menu("abcdefgh","c"),"d",0,2)),["abd","cef","gh"]);
    assert.deepEqual(rows(move(menu("abcdef","c"),"a",1,1)),["b","cad","ef"]);
    assert.deepEqual(layout,menu("abcdefgh","dg"));
});

test("new rows split the original grid at the top, middle or end, surviving column changes",()=>{
    const layout = menu("abcdefgh");
    const middle = split(layout,"a",1);
    assert.deepEqual(rows(middle),["bc","a","def","gh"]);
    assert.deepEqual(middle.toolBreaks,["a","d"]);
    assert.deepEqual(rows({...middle,columns:5}),["bc","a","defgh"]);
    assert.deepEqual(rows({...layout,columns:5}),["abcde","fgh"]);
    assert.deepEqual(rows(split(layout,"e",0)),["e","abc","dfg","h"]);
    assert.deepEqual(rows(split(layout,"b",3)),["acd","efg","h","b"]);
    assert.deepEqual(rows(move(middle,"a",0,2)),["bca","def","gh"]);
    assert.equal(split(middle,"a",1),middle);
    assert.equal(split(middle,"a",2),middle);
});

test("overview rejects manual rows, always fills five across and preserves menu breaks",()=>{
    const layout = {...menu("abcde","b"),metrics:[..."abcdefgh"]};
    const overview = data => layoutRows(data,"metrics").map(row=>row.join(""));
    assert.deepEqual(overview(layout),["abcde","fgh"]);
    for (const row of [0,1,2]) assert.equal(moveLayoutCard(layout,"metrics","c",{newRow:true,row}),layout);
    const moved = moveLayoutCard(layout,"metrics","h",{row:0,index:1});
    assert.deepEqual(overview(moved),["ahbcd","efg"]);
    assert.deepEqual(overview(moveLayoutCard(layout,"metrics","a",{row:1,index:2})),["bcdef","gah"]);
    assert.deepEqual(rows(moved),["a","bcd","e"]);
    assert.deepEqual(layout.metrics,[..."abcdefgh"]);
    const removed = removeLayoutCard(moved,"metrics","c");
    assert.deepEqual(overview(removed),["ahbde","fg"]);
    assert.deepEqual(removed,{...menu("abcde","b"),metrics:[..."ahbdefg"]});
});

test("removing cards transfers manual starts, drops empty rows and keeps intentionally empty sections",()=>{
    const layout = menu("abcdefg","bcg");
    const remove = (data,key) => removeLayoutCard(data,"tools",key);
    assert.deepEqual(remove(layout,"a"),menu("bcdefg","cg"));
    assert.deepEqual(remove(layout,"b"),menu("acdefg","cg"));
    assert.deepEqual(remove(layout,"c"),menu("abdefg","bdg"));
    assert.deepEqual(rows(remove(layout,"c")),["a","b","def","g"]);
    assert.equal(remove(layout,"missing"),layout);
    assert.deepEqual(layout.tools.reduce(remove,layout),menu(""));
    assert.deepEqual(layout,menu("abcdefg","bcg"));
});
