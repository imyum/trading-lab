"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = ["workspace","controls","wallet","ladder"].map(name=>
    fs.readFileSync(path.join(__dirname,"../studio",name+".js"),"utf8")).join("\n");

function fixture(){
    const empty={count:0,net:0,r:0,winRate:null,maxDrawdown:null,averageR:null};
    const stage={...empty,key:"opening:1:1",number:1,tier:1,risk:5,version:1,target:500,floor:null,
        balanceBefore:300,balanceAfter:300,reason:"current",source:"opening",timeIssue:"noTrades"};
    const tiers=[{...empty,tier:1,versions:[1],entries:1,stages:1,promotions:0,demotions:0,averagePromotionTrades:null}];
    const history={stages:[stage],tiers,risks:[],trades:[],events:[],summary:{remaining:200,promotions:0,demotions:0}};
    const fmt=value=>value==null?"—":value.toFixed(2);
    const esc=value=>String(value).replaceAll("<","&lt;").replaceAll('"',"&quot;");
    const context={db:{wallet:{history}},all:[],desktopTabs:{context:{}},ladderReverse:false,
        fmt,num:fmt,winRate:fmt,adverse:fmt,metricText:fmt,sign:fmt,esc,local:String,
        methodNote:()=>"",directionClass:()=>"pos",act:()=>"",uniq:x=>x};
    vm.runInNewContext(source+"\nObject.assign(globalThis,createWorkspace({act,esc}),createControls({act,esc,uniq}));",context);
    return {context,history,stage};
}

test("Empty and single-tier histories have a valid chart and no invented start or win rate",()=>{
    const {context,history}=fixture();
    for(const mode of ["时间轴","逐档汇总","锁定风险","资金与规则"]){
        context.ladderState().section=mode;
        const page=context.ladderPage();
        assert.match(page,/暂无交易结算/);
        assert.doesNotMatch(page,/undefined|NaN|Infinity|null/);
        assert.match(page,/--level:50%/);
    }
    history.summary.remaining=null;
    assert.match(context.ladderPage(),/已到最高档/);
});

test("Sorting preserves the expanded stage, and a replacement with the same number stays closed",()=>{
    const {context,history,stage}=fixture();
    const second={...stage,number:2,key:"event:1:1:2",version:2,source:"rules"};
    Object.assign(stage,{reason:"rules",nextTier:1});
    history.stages.push(second);
    history.events.push({kind:"rules",stage:1,toStage:2,beforeRisk:5,afterRisk:6,beforeTier:1,
        afterTier:1,beforeVersion:1,afterVersion:2,note:"<custom>"});
    context.ladderState().open.add(second.key);
    const sections=()=>context.ladderPage().split('class="ladder-timeline"')[1];
    const first=sections();
    assert.ok(first.indexOf('data-stage="2"')<first.indexOf('data-stage="1"'));
    assert.match(first,/aria-expanded="true" aria-controls="ladder-body-2"/);
    assert.doesNotMatch(first,/<custom>/);
    context.ladderReverse=true;
    const reversed=sections();
    assert.ok(reversed.indexOf('data-stage="1"')<reversed.indexOf('data-stage="2"'));
    assert.match(reversed,/aria-expanded="true" aria-controls="ladder-body-2"/);
    second.key="trade:new-boundary:1:2";
    assert.doesNotMatch(sections(),/aria-expanded="true"/);
    assert.equal(context.ladderState().open.size,0);
});

test("Trigger orders show the settled batch and true risk without inferring legacy issuance",()=>{
    const {context}=fixture();
    const trade={id:"trade",time:"2026-04-01T00:00:00Z",sequence:7,batch:3,version:2,beforeTier:1,afterTier:2,
        balanceBefore:490,balanceAfter:710,net:220,risk:5,r:44,crossedLines:2,issuedTier:null,issuedVersion:null};
    const order={symbol:"<sample>",serial:9,direction:"做多"};
    const html=context.ladderOrder(trade,order,{trigger:trade.id,reason:"promotion"});
    assert.match(html,/ladder-trigger/);
    assert.match(html,/跨 2 条线/);
    assert.match(html,/流水 7 · 第 3 批/);
    assert.match(html,/档位未知 \/ 版本未知/);
    assert.match(html,/结算档位 · V2/);
    assert.match(html,/490\.00 → 710\.00/);
    assert.doesNotMatch(html,/<sample>/);
    assert.equal(context.ladderElapsed({timeIssue:"reordered",durationMs:null}),"结算倒序");
    assert.equal(context.ladderElapsed({durationMs:90060000}),"1 天 1 小时 1 分");
});
