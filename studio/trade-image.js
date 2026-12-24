"use strict";
const LabTradeImage=(()=>{
    // 7×9 grayscale digit masks, 0 = background and 3 = ink. Include subpixel variants.
    const masks=[
        ["013332002302311320132232013223101321320132132013203302310133320","013332003202312310132231013223101322310132232023113202300233310","023330123113223200230320023032002313200230330032023113210333202","023331013213202300231330023132002322300232231023123213210233300","133320023023103201320320132031013203201320320132033023111333201"], // 0
        ["000131000233100132310000231000023101002310000231000023100002310","000220000332000223200000320000032000003200000320000032000003200","000220000332000223200000320000032000003201000320200032000003200","000230000233000222300000230000023000002300000230000023000002300","001320001332001323200001320000132000013200001320000132000013200","001320001332001323200001320000132000013201001320100132010013200"], // 1
        ["133320022023100001320000231000132000023100023200013300002333330","133320022023100001320000231010132000023100023200013300002333330","133320022023100001321000231200132020023101023200113300002333330","233310031032000002300001320000231000132000033100023200013333321","233320022023100002311000231000132000033000023200013200002333320"], // 2
        ["013331002213200000230000132000132000000330000023113102310133310","023320022023100001320000231000231000002320000032022013210233200","133310022132000002300001320001320000003300000231031023111333101"], // 3
        ["000002200002320002332001323200321320231132133333300001320000132","000220000133000023300022230023123003202300333332000023010002301"], // 4
        ["033333003200000320000033332002203310000231100023102203300233310","133332013200001320000133331013113210000331000032113113200233200"], // 5
        ["000331000230000231000033332013202311320132132013203202310133320","001331000320000230000133332023202312310231231023113202310133310","001331000320001230000133332023202312310231131023113202310133310","001331000320011230000133332023202312310231131023113202310133311"], // 6
        ["233333100013210002312000330100132000023100013200002310000230000","233333200002310001320000231000032000023200102300001320000231000"], // 7
        ["013332003302310330231023332002333201320232132013213202320233320","023332013202311320231023232002333201320231231013213202310233320"], // 8
        ["023331013202302310231132023102333310000331000232000233000133000","123331013202302310232132023202333320000332000232100233000133000"], // 9
    ].map(group=>group.map(s=>Uint8Array.from(s,Number)));

    const BLUE=0x2962ff, GRAY=0x808080, RED=0xf23645, CYAN=0x00bcd4, BLACK=0;
    const palette=new Set([BLUE,GRAY,RED,CYAN,BLACK]);
    function pixels({width:w,height:h,data}){
        const rgb=(x,y)=>{
            if(x<0||x>=w||y<0||y>=h)return -1;
            const i=4*(y*w+x);
            return data[i]*65536+data[i+1]*256+data[i+2];
        };
        return {w,h,rgb};
    }

    // The fifth scanline spans both rounded corners. Require padding above and below
    // the text, so candles and long grid lines cannot masquerade as price labels.
    function labels({w,h,rgb}){
        const found=[];
        for(let y=4;y<h-14;y++){
            for(let x=0;x<w;){
                const color=rgb(x,y), left=x++;
                if(!palette.has(color))continue;
                while(x<w&&rgb(x,y)===color)x++;
                const width=x-left,time=color===BLUE,height=time?22:19,top=y-4;
                if(time?Math.abs(width-143)>1:width<29||width>115)continue;
                const mid=left+Math.floor(width/2);
                if(rgb(mid,top-1)===color||rgb(mid,top+height)===color)continue;
                if([top+1,top+height-2].some(row=>[left+4,mid,x-5].some(i=>rgb(i,row)!==color)))continue;
                found.push({x:left,y:top+Math.floor(height/2),width,color});
            }
        }
        return found;
    }

    function ink(img,tag){
        const {x,y,color}=tag,shift=color===RED?8:color===CYAN?0:16;
        const bg=color>>shift&255,range=color===CYAN?-bg:255-bg;
        return (dx,dy)=>((img.rgb(x+dx,y-(color===BLUE?5:4)+dy) >> shift & 255)-bg)/range;
    }

    function digit(sample,start){
        const scores=masks.map(()=>Infinity);
        for(const dx of [0,-1,1]){
            const bitmap=[];
            for(let y=0;y<9;y++)for(let x=0;x<7;x++)bitmap.push(sample(start+x+dx,y)*3);
            masks.forEach((group,n)=>{
                for(const mask of group){
                    let error=Math.abs(dx)*4;
                    for(let i=0;i<63;i++)error+=(bitmap[i]-mask[i])**2;
                    scores[n]=Math.min(scores[n],error);
                }
            });
        }
        const best=Math.min(...scores),n=scores.indexOf(best);
        if(best>60||scores.some((s,i)=>i!==n&&s-best<8))return "?";
        return String(n);
    }

    function timestamp(img,tag){
        // Chinese weekday + YYYY-MM-DD followed by HH:mm. Both times include a date.
        const sample=ink(img,tag);
        if(sample(62,5)<.5||sample(79,5)<.5||sample(119,3)<.5||sample(119,8)<.5)return;
        const s=[35,41,48,54,65,71,81,88,105,111,122,128].map(x=>digit(sample,x)).join("");
        if(s.includes("?"))return;
        const value=s.replace(/^(....)(..)(..)(..)(..)$/,"$1-$2-$3T$4:$5:00");
        const ms=Date.parse(value+"Z");
        if(Number.isFinite(ms)&&new Date(ms).toISOString().startsWith(value))return value;
    }

    function price(img,tag){
        const sample=ink(img,tag),values=[];
        // Fit the numeric format by its advance width and verify punctuation separately.
        for(let whole=1;whole<=9;whole++)for(let fraction=0;fraction<=8;fraction++){
            const format="0".repeat(whole).replace(/\B(?=(\d{3})+(?!\d))/g,",")+(fraction?"."+"0".repeat(fraction):"");
            const width=(whole+fraction)*6.74+(format.length-whole-fraction)*3.43;
            if(Math.abs(tag.width-width-13)>1.6)continue;
            let pos=(tag.width-width)/2+.6,value="";
            for(const char of format){
                const start=Math.round(pos);
                if(char==="0"){
                    value+=digit(sample,start);
                    pos+=6.74;
                }else{
                    const mark=y=>Math.max(sample(start+1,y),sample(start+2,y));
                    if(mark(7)<.45||mark(3)>.4||(mark(10)>.4)!==(char===",")){value="?";break;}
                    if(char===".")value+=".";
                    pos+=3.43;
                }
            }
            if(!value.includes("?")&&Number(value)>0)values.push(value);
        }
        if(values.length===1)return values[0];
    }

    function handle({rgb},x,y){
        const blue=c=>c>=0&&(c&255)>190&&(c>>16)<80&&(c>>8&255)<130;
        return [-6,6].every(d=>blue(rgb(x+d,y))&&blue(rgb(x,y+d)));
    }

    function position(img,tags){
        const times=tags.filter(t=>t.color===BLUE).sort((a,b)=>a.x-b.x);
        const [from,to]=times;
        if(!to||from.y!==to.y)return;
        const left=from.x+Math.floor(from.width/2),right=to.x+Math.floor(to.width/2);
        // Reject a selection in a secondary chart beyond a vertical divider.
        for(let x=100;x<left;x++){
            let consecutive=0;
            for(let y=0;y<from.y;y+=8){
                const c=img.rgb(x,y);
                consecutive=c===0x222222||c===0xebebeb?consecutive+8:0;
                if(consecutive>from.y*.6)return;
            }
        }
        // Anchor to the first price scale after the selected interval, never a later pane.
        const axis=tags.filter(t=>t.color!==BLUE&&t.x>right&&t.y<from.y).sort((a,b)=>a.x-b.x);
        const entry=axis.find(t=>t.color===GRAY&&handle(img,left,t.y)&&handle(img,right,t.y));
        if(!entry)return;
        const scale=axis.filter(t=>t.x===entry.x);
        const edge=color=>scale.find(t=>t.color===color&&handle(img,left,t.y));
        const target=edge(CYAN),stop=edge(RED);
        if(!target||!stop||(target.y-entry.y)*(stop.y-entry.y)>=0)return;
        return {left,right,from,to,entry,target,stop,scale};
    }

    function trailingStop(img,box,entryPrice,unit){
        const {left,right,scale,entry,stop}=box,lines=[];
        const dark=c=>c>=0&&(c>>16)<95&&(c>>8&255)<95&&(c&255)<95;
        for(const tag of scale.filter(t=>t.color===BLACK)){
            const value=price(img,tag);
            if(!value)continue;
            // TradingView displaces overlapping labels. Use the price scale to locate
            // the real line and require it to extend all the way to this axis.
            const y=Math.round(entry.y+(Number(value)-entryPrice)/unit);
            if(Math.abs(y-tag.y)>22)continue;
            for(const offset of [0,1,-1,2,-2]){
                const row=y+offset;
                let start=tag.x,gap=0;
                for(let x=tag.x-2;x>=left;x--){
                    if(dark(img.rgb(x,row))){start=x;gap=0;}
                    else if(++gap>6)break;
                }
                if(start>=right-2||tag.x-2-start<30)continue;
                lines.push({value,start,row});
                break;
            }
        }
        let active;
        const direction=Math.sign(stop.y-entry.y);
        for(const line of lines.sort((a,b)=>a.start-b.start)){
            if(direction*(stop.y-line.row)<=0)continue;
            if(!active||direction*(line.value-active.value)>0)active=line;
        }
        if(!active)return;
        // Only the candle centred on the blue endpoint counts. Require a continuous
        // red or cyan body/wick on both sides, allowing one pixel for the line.
        for(const x of [right,right+1,right-1]){
            const c=img.rgb(x,active.row-1);
            if((c===CYAN||c===RED)&&img.rgb(x,active.row+1)===c&&
                (img.rgb(x,active.row-2)===c||img.rgb(x,active.row+2)===c))return active.value;
        }
    }

    // Compare the complete toolbar word with locally rendered contract names.
    // A common USDT suffix alone must never select the default contract.
    function words({rgb},x0,x1,y0,y1){
        const result=[],dark=(x,y)=>(rgb(x,y)>>16)<125;
        for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
            if(!dark(x,y)||dark(x,y-1))continue;
            const column=i=>{
                for(let j=y;j<y+10;j++)if(dark(i,j))return true;
                return false;
            };
            if(column(x-1)||column(x-2)||column(x-3)||column(x-4))continue;
            let end=x;
            for(let i=x+1;i<=end+4&&i<x1;i++)if(column(i))end=i;
            if(end-x<26||end-x>180)continue;
            let clear=true;
            for(let i=x;i<=end;i++)if(dark(i,y-1)||dark(i,y+10)){clear=false;break;}
            if(clear)result.push({x,y,width:end-x+1});
            x=end;
        }
        return result;
    }

    function matchText(img,areas,items,fonts,threshold=.025,margin=.012){
        if(!areas.length||typeof document==="undefined")return;
        const canvas=document.createElement("canvas");
        canvas.width=200;canvas.height=20;
        const ctx=canvas.getContext("2d",{willReadFrequently:true}),scores=[];
        for(const text of new Set(items)){
            let best=Infinity;
            for(const font of fonts){
                ctx.font=font;
                const width=ctx.measureText(text).width;
                if(!areas.some(a=>Math.abs(a.width-width)<5))continue;
                ctx.clearRect(0,0,200,20);
                ctx.fillText(text,2,15);
                const data=ctx.getImageData(0,0,200,20).data;
                for(const a of areas){
                    if(Math.abs(a.width-width)>=5)continue;
                    for(let shift=0;shift<=5;shift++){
                        let error=0;
                        for(let y=0;y<10;y++)for(let x=0;x<a.width;x++){
                            const actual=1-Math.min(1,(img.rgb(x+a.x,y+a.y)>>8&255)/235);
                            error+=(actual-data[((y+5)*200+x+shift)*4+3]/255)**2;
                        }
                        best=Math.min(best,error/(a.width*10));
                    }
                }
            }
            scores.push({text,best});
        }
        scores.sort((a,b)=>a.best-b.best);
        if(scores[0]?.best<threshold&&(!scores[1]||scores[1].best-scores[0].best>margin))return scores[0].text;
    }

    function read(imageData,symbols=[]){
        const img=pixels(imageData),box=position(img,labels(img));
        const fields={},warnings=[],result={fields,warnings};
        if(!box){
            warnings.push("未定位到完整仓位框，请选中仓位工具后粘贴原尺寸浅色截图。");
            return result;
        }
        const symbol=matchText(img,words(img,5,Math.min(img.w-5,380),2,Math.min(160,img.h-11)),
            symbols.filter(s=>/^[A-Z0-9]{1,16}USDT\.P$/.test(s)),
            ["bold 14px Segoe UI","bold 13px Microsoft YaHei","bold 13px Arial","bold 14px Trebuchet MS"]);
        if(symbol)fields.symbol=symbol;
        else warnings.push("请核对标的");
        const start=timestamp(img,box.from),end=timestamp(img,box.to);
        if(start&&end&&start<=end){
            fields.entry_time=start;
            fields.exit_time=end;
            const zone=matchText(img,words(img,Math.max(5,img.w-360),img.w-5,box.from.y+12,img.h-11),
                Array.from({length:27},(_,i)=>"UTC"+(i>=12?"+":"")+(i-12)),["13px Segoe UI","13px Microsoft YaHei","13px Arial"],.07,.008);
            if(zone)result.timeZone=zone;
            else warnings.push("请核对图表时区");
        }else warnings.push("未读清两端时间");
        const entry=price(img,box.entry),stop=price(img,box.stop),target=price(img,box.target);
        const unit=(target-stop)/(box.target.y-box.stop.y);
        if(!entry||!stop||!target||!(unit<0)||(target-entry)*(stop-entry)>=0||
            Math.abs((entry-stop)/unit-(box.entry.y-box.stop.y))>2){
            warnings.push("价格与仓位框无法校验，请手填价格和方向");
            return result;
        }
        Object.assign(fields,{entry_price:entry,stop_loss:stop,take_profit:target,direction:Number(target)>Number(entry)?"做多":"做空"});
        if(start&&end&&start<=end)result.exitCandidate=trailingStop(img,box,Number(entry),unit);
        return result;
    }
    return {read};
})();
if(typeof module!=="undefined")module.exports=LabTradeImage;
