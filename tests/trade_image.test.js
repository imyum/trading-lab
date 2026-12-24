"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {read}=require("../studio/trade-image");

// Draw artificial chart fragments. No screenshots, market data or browser required.
const glyphs={
    0:"--####- -##-##- -##--## -##--## ##---## -##--## -##--## -##-##- --####-",
    1:"----#-- --###-- --###-- ---##-- ---##-- ---##-- ---##-- ---##-- ---##--",
    2:"-####-- ##-##-- ----##- ---##-- ---##-- --##--- -###--- -##---- ######-",
    3:"--###-- -##-##- ----##- ----##- ---##-- ----##- ----##- -#--##- --###--",
    4:"-----## ----### ---#### ---#### --##-## -##--## -###### -----## -----##",
};
const cyan=0x00bcd4,red=0xf23645,white=0xffffff;
function chart({short=false,touched=true,stopHandle=true,wrongScale=false}={}){
    const width=640,height=400,data=new Uint8ClampedArray(width*height*4).fill(255);
    function fill(x,y,w,h,c){
        for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([c>>16,c>>8&255,c&255,255],4*(j*width+i));
    }
    function digits(x,y,s,positions,color){
        [...s].forEach((n,i)=>glyphs[n].split(" ").forEach((line,dy)=>{
            [...line].forEach((bit,dx)=>{if(bit==="#")fill(x+positions[i]+dx,y+dy,1,1,color);});
        }));
    }
    function handle(x,y){
        fill(x-6,y-6,13,13,0x1e53e5);
        fill(x-4,y-4,9,9,white);
    }
    function label(y,bg,text){
        const c=bg===cyan?0:white;
        fill(570,y-9,60,19,bg);
        digits(570,y-4,text,[7,14,25,31,38,48],c);
        fill(592,y+3,2,4,c);fill(615,y+3,2,2,c);
    }
    for(const [x,time] of [[100,"202401012300"],[400,"202401020100"]]){
        fill(x-71,359,143,22,0x2962ff);
        digits(x-71,365,time,[35,41,48,54,65,71,81,88,105,111,122,128],white);
        for(const dx of [62,79])fill(x-71+dx,370,2,1,white);
        for(const dy of [3,8])fill(x+48,365+dy,2,2,white);
        handle(x,180);
    }
    label(180,0x808080,"220000");
    label(60,short?red:cyan,wrongScale?"230000":"240000");
    label(300,short?cyan:red,"200000");
    if(stopHandle||!short)handle(100,60);
    if(stopHandle||short)handle(100,300);
    label(90,short?cyan:red,"230000");
    const stopY=short?240:120;
    label(stopY,0,short?"210000":"230000");
    fill(300,stopY,269,1,0);
    fill(touched?400:410,stopY-10,1,20,short?cyan:red);
    return {width,height,data};
}
test("read dates across midnight and ignore a live red price",()=>{
    const result=read(chart());
    assert.deepEqual(result.fields,{entry_time:"2024-01-01T23:00:00",exit_time:"2024-01-02T01:00:00",
        entry_price:"22000.0",take_profit:"24000.0",stop_loss:"20000.0",direction:"做多"});
    assert.equal(result.exitCandidate,"23000.0");
});
test("short position with cyan live price",()=>{
    const result=read(chart({short:true}));
    assert.equal(result.fields.direction,"做空");
    assert.equal(result.fields.stop_loss,"24000.0");
    assert.equal(result.fields.take_profit,"20000.0");
    assert.equal(result.exitCandidate,"21000.0");
});
test("a later candle is outside the position",()=>assert.equal(read(chart({touched:false})).exitCandidate,undefined));
test("reject missing handles, inconsistent scales and empty images",()=>{
    assert.deepEqual(read(chart({stopHandle:false})).fields,{});
    assert.equal(read(chart({wrongScale:true})).fields.entry_price,undefined);
    const empty=chart();
    empty.data.fill(255);
    assert.deepEqual(read(empty).fields,{});
});
