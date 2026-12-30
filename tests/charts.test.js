"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {group,moving,labelY}=require("../studio/charts.js");

test("a developing 5m bar uses only available minutes and does not mutate its input",()=>{
    const data=[[0,100,101,97,99],[60000,99,104,98,101],[120000,101,500,10,487]];
    assert.deepEqual(group(data,5,60000),[[0,100,104,97,101]]);
    assert.deepEqual(data[0],[0,100,101,97,99]);
    assert.deepEqual(moving(data,2),[null,100,294]);
});
test("packing nearby labels retains independent prices and captions",()=>{
    const labels=[{label:"入",y:45},{label:"损",y:50},{label:"盈",y:48}];
    const result=labelY(labels,9,75);
    assert.deepEqual(result.map(v=>v.label),["入","盈","损"]);
    assert.deepEqual(result.map(v=>v.axisY),[39,57,75]);
    assert.deepEqual(labels[0],{label:"入",y:45});
});
test("candles use the same solid direction color for wicks, bodies and trade targets",()=>{
    const bars=[[0,100,104,99,103],[60000,103,105,100,101]];
    const chart=Object.assign(Object.create(globalThis.LabChart.prototype),{
        opts:{bars,trade:{entry_price:101,stop_loss:104,take_profit:98}},
        levels:true,pan:0,span:82,shift:0,scale:1,plots:[],lines:[]
    });
    const svg=chart.draw(1,800,400,0);
    const candles=[...svg.matchAll(/<path stroke="var\(--(\w+)\)"[^>]*\/><rect [^>]*fill="var\(--(\w+)\)"/g)];
    assert.deepEqual(candles.map(m=>m.slice(1)),[["rise","rise"],["fall","fall"]]);
    assert.match(svg,/fill:var\(--rise\)[^>]*>盈 98</);
    assert.match(svg,/fill:var\(--fall\)[^>]*>损 104</);
});
