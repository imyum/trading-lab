"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {normalizeLayout} = require("../studio/layout.js");

const normalize = value => normalizeLayout(value,{netR:{},risk:{},wallet:{}},{orders:"订单管理",risk:"回撤与成本"});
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
