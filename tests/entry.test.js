"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {groups,overview,compare,pairedSignals}=require("../studio/entry.js");

test("first-touch totals include held targets and uncertain exit order without assigning them to B",()=>{
    const early={early:true,earlyLoss:true,deltaR:-2,deltaNet:-10};
    const rows=[
        {group:"A",first:"TP"},{group:"B3",first:"TP",...early},
        {group:"HOLD",first:"TP",deltaR:-1,deltaNet:-5},
        {group:"UNCERTAIN",first:"TP"},{group:"UNCERTAIN"},{group:"EXCLUDED"},
        {group:"SL",first:"SL",...early,saved:true,deltaR:.5,deltaNet:4}
    ];
    const g=groups(rows),s=overview(rows);
    assert.deepEqual([g.B.length,g.earlyLoss.length,g.known.length,g.TP.length],[1,2,5,4]);
    assert.equal(s.rate,.8);
    assert.deepEqual(s.impact,{n:2,r:-1.5,net:-6});
    assert.deepEqual(s.held,{n:1,r:-1,net:-5});
    assert.equal(overview([]).rate,null);
});

test("missing exit history stays outside the no-signal group and all three signals remain visible",()=>{
    const a=[{signals:["结构破坏"]},{signals:[]},{signals:null}], b=[{signals:[]}];
    const result=compare(a,b,"signals");
    assert.equal(result.list.length,3);
    assert.equal(result.a.length,2);
    assert.equal(result.list[0].diff,.5);
    assert.ok(result.list[0].low<0&&result.list[0].high>0);
    const [edge,turn]=pairedSignals([...a,...b]);
    assert.deepEqual([edge.yes.length,edge.no.length,turn.yes.length,turn.no.length],[1,2,0,3]);
    assert.equal(compare(a,[],"signals").list[0].diff,null);
});
