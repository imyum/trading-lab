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
function chart({short=false,touched=true,stopHandle=true,wrongScale=false,selected=true,compact=false,exitY,brokenTime=false,lineStart=300,shift=0}={}){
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
        if(compact){
            fill(570,y-8,58,17,bg);
            fill(628,y-6,2,13,bg);
            y--;
        }else fill(570,y-9,60,19,bg);
        digits(570,y-4,text,[7,14,25,31,38,48],c);
        fill(592,y+3,2,4,c);fill(615,y+3,2,2,c);
    }
    if(selected)for(const [x,time] of [[100,"202401012300"],[400,"202401020100"]]){
        fill(x-71,359,143,22,0x2962ff);
        if(!brokenTime)digits(x-71,365,time,[35,41,48,54,65,71,81,88,105,111,122,128],white);
        for(const dx of [62,79])fill(x-71+dx,370,2,1,white);
        for(const dy of [3,8])fill(x+48,365+dy,2,2,white);
        handle(x,180);
    }
    label(180-shift,0x808080,"220000");
    label(60,short?red:cyan,wrongScale?"230000":"240000");
    label(300+shift,short?cyan:red,"200000");
    if(selected){
        if(stopHandle||!short)handle(100,60);
        if(stopHandle||short)handle(100,300);
    }else{
        fill(100,60,300,120,short?0xfcd7da:0xd9f5f9);
        fill(100,181,300,120,short?0xccf2f6:0xfde1e3);
        fill(100,180,300,1,0x808080);
        fill(280,180,95,1,0x8d8273);
    }
    label(90,short?cyan:red,"230000");
    const stopY=short?240:120;
    if(exitY){
        fill(400,exitY-10,1,20,red);
        return {width,height,data};
    }
    label(stopY,0,short?"210000":"230000");
    fill(lineStart,stopY,569-lineStart,1,0);
    fill(touched?400:410,stopY-10,1,20,short?cyan:red);
    return {width,height,data};
}
test("read dates across midnight and ignore a live red price",()=>{
    const result=read(chart());
    assert.deepEqual(result.fields,{entry_time:"2024-01-01T23:00:00",exit_time:"2024-01-02T01:00:00",
        entry_price:"22000.0",take_profit:"24000.0",stop_loss:"20000.0",direction:"做多"});
    assert.equal(result.exitCandidate,"23000.0");
});
test("displaced price labels preserve both times and use handle geometry for prices",()=>{
    for(const short of [true,false]){
        const result=read(chart({short,shift:15}));
        assert.deepEqual(result.fields,read(chart({short})).fields);
        assert.equal(result.exitCandidate,short?"21000.0":"23000.0");
    }
    const invalid=read(chart({wrongScale:true,shift:10}));
    assert.deepEqual(invalid.fields,{entry_time:"2024-01-01T23:00:00",exit_time:"2024-01-02T01:00:00"});
    assert.deepEqual(read(chart({shift:10,stopHandle:false})).fields,{});
});
test("missing prices do not invalidate the selected interval, but extra time labels do",()=>{
    const image=chart();
    for(let y=0;y<image.height;y++)image.data.fill(255,4*(y*image.width+570),4*(y+1)*image.width);
    assert.deepEqual(read(image).fields,{entry_time:"2024-01-01T23:00:00",exit_time:"2024-01-02T01:00:00"});
    for(let y=359;y<381;y++){
        const offset=4*y*image.width;
        image.data.copyWithin(offset+4*179,offset+4*29,offset+4*172);
    }
    assert.equal(read(image).fields.entry_time,undefined);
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
test("unselected compact tags and a partially obscured seam require no timestamps",()=>{
    for(const short of [true,false]){
        const result=read(chart({short,compact:true,selected:false}));
        assert.deepEqual(result.fields,{direction:short?"做空":"做多",entry_price:"22000.0",
            stop_loss:short?"24000.0":"20000.0",take_profit:short?"20000.0":"24000.0"});
        assert.equal(result.exitCandidate,short?"21000.0":"23000.0");
        assert.match(result.warnings.join(" "),/时间/);
    }
});
test("failed date OCR does not disable the selected position or exit",()=>{
    const result=read(chart({brokenTime:true}));
    assert.equal(result.fields.entry_time,undefined);
    assert.equal(result.exitCandidate,"23000.0");
});
test("initial stop and target require price evidence, not just a nearby live quote",()=>{
    assert.equal(read(chart({selected:false,exitY:300})).exitCandidate,"20000.0");
    assert.equal(read(chart({selected:false,exitY:60})).exitCandidate,"24000.0");
    assert.equal(read(chart({selected:false,exitY:90})).exitCandidate,undefined);
    assert.equal(read(chart({selected:false,touched:false})).exitCandidate,undefined);
    assert.equal(read(chart({selected:false,wrongScale:true})).fields.entry_price,undefined);
});
test("a black line starting well after the closing candle is unrelated",()=>{
    for(const selected of [true,false]){
        assert.equal(read(chart({selected,lineStart:450})).exitCandidate,undefined);
    }
});
