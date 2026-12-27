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

    // The last uninterrupted scanline above the text is at offset 2 on
    // compact price tags and 4 on regular tags. Neighbours can be flush.
    function labels({w,h,rgb}){
        const found=[];
        for(let y=2;y<h-12;y++){
            for(let x=0;x<w;){
                const color=rgb(x,y),left=x++;
                if(!palette.has(color))continue;
                while(x<w&&rgb(x,y)===color)x++;
                const width=x-left,time=color===BLUE;
                if(time?Math.abs(width-143)>1:width<29||width>115)continue;
                for(const height of time?[22]:[19,17]){
                    const top=y-(height===17?2:4),bottom=top+height-1;
                    const columns=[left+4,left+(width>>1),x-5];
                    if(columns.some(i=>rgb(i,top)!==color||rgb(i,bottom)!==color))continue;
                    if(height===17){
                        if(rgb(left,top)!==color||rgb(x-1,top)===color||rgb(x-1,bottom)===color)continue;
                    }else{
                        const flush=row=>rgb(columns[1],row)===color;
                        const corner=row=>rgb(left+2,row)!==color&&rgb(x-3,row)!==color;
                        if((flush(top-1)||flush(bottom+1))&&
                            (time||!corner(top)||!corner(bottom)))continue;
                    }
                    found.push({x:left,y:top+(height>>1),width,color,height});
                    break;
                }
            }
        }
        return found;
    }

    function ink(img,tag){
        const {x,y:row,color}=tag,y=tag.tagY??row,shift=color===RED?8:color===CYAN?0:16;
        const bg=color>>shift&255,range=color===CYAN?-bg:255-bg;
        return (dx,dy)=>((img.rgb(x+dx,y-(tag.height===19?4:5)+dy) >> shift & 255)-bg)/range;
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
        // Allow a small amount of extra antialiasing only on a decisive match.
        if(best>70||scores.some((s,i)=>i!==n&&s-best<(best>60?20:8)))return "?";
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
        // Reject white text on blue toolbar buttons above the chart.
        return rgb(x,y)===0xffffff&&[-3,3].every(d=>rgb(x+d,y)===0xffffff&&rgb(x,y+d)===0xffffff&&
            blue(rgb(x+2*d,y))&&blue(rgb(x,y+2*d)));
    }

    function position(img,tags){
        const times=tags.filter(t=>t.color===BLUE).sort((a,b)=>a.x-b.x);
        const [from,to]=times;
        if(times.length!==2||from.y!==to.y)return;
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
        // Crowded price tags shift vertically. The four drawing handles stay
        // on the actual levels, independently of where the text is printed.
        const levels=[];
        for(let y=6;y<from.y-from.height/2;y++)if(handle(img,left,y))levels.push(y);
        const [top,middle,bottom]=levels;
        if(levels.length!==3||!handle(img,right,middle))return;
        // Anchor to the first price scale after the selected interval, never a later pane.
        const axis=tags.filter(t=>t.color!==BLUE&&t.x>right&&t.y<from.y).sort((a,b)=>a.x-b.x);
        const scale=axis.filter(t=>t.x===axis[0].x);
        const candidates=(color,y)=>scale.filter(t=>t.color===color&&Math.abs(y-t.y)<=2*t.height)
            .map(t=>({...t,tagY:t.y,y}));
        const shapes=[];
        for(const entry of candidates(GRAY,middle)){
            for(const [tp,sl] of [[top,bottom],[bottom,top]]){
                for(const target of candidates(CYAN,tp)){
                    for(const stop of candidates(RED,sl))
                        shapes.push({left,right,from,to,entry,target,stop,scale});
                }
            }
        }
        if(shapes.length===1)return shapes[0];
        const valid=shapes.filter(box=>readPlan(img,box));
        // Missing or ambiguous prices do not invalidate the time pair.
        return valid.length===1?valid[0]:{from,to};
    }

    // Position drawings split at a horizontal grey seam. Candle bodies and
    // annotations may obscure short sections, and crowded axis tags move.
    // Grey under the translucent orange, purple and green indicator bands.
    const seamColors=new Set([GRAY,0x8d8273,0x738a7f,0x867889,0x40a46a,0xbc6475,0xc66d5e]);
    function seam({rgb},entry){
        let best;
        for(let y=entry.y-45;y<=entry.y+45;y++){
            let first,last,count=0;
            for(let x=0;x<entry.x-2;x++){
                if(!seamColors.has(rgb(x,y))){
                    // A horizontal drawing can cover the entry seam.
                    if(y!==entry.y||rgb(x,y)!==0x2157f3)continue;
                    const a=rgb(x,y-2),b=rgb(x,y+2);
                    if(!(tint(a,CYAN)&&tint(b,RED)||tint(a,RED)&&tint(b,CYAN)))continue;
                }
                if(!count||x-last>50){first=x;count=0;}
                last=x;
                count++;
                if(count<6||last-first<8||count<(last-first)*.32)continue;
                if(!best||count>best.count)best={left:first,right:last+1,y,count};
            }
        }
        return best;
    }

    function tint(c,color){
        const r=c>>16,g=c>>8&255,b=c&255;
        // Uncovered indicator bands can continue past the edge of the position.
        if(c===0xdff7f9||c===0xd5edef||c===0xc4f0f4)return false;
        if(color===CYAN)return c===0xddebe0||c===0xd2dbf0||c===0xc9d3e7||
            r>=130&&b-r>19&&g-r>12&&b>=g;
        return c===0xfcd0c4||c===0xf3c7bb||c===0xe3e1d8||c===0xe1cac2||c===0xdddde1||c===0xefc2d6||
            g>=145&&r-g>16&&r-b>12&&b>=g-4;
    }

    // Look for a transition from the position fill to the chart background.
    // Locate it independently of the tag centre before checking the price scale.
    function edgeRow({rgb},span,tag){
        const side=Math.sign(tag.y-span.y);
        if(!side)return;
        let best;
        const step=Math.max(1,Math.floor((span.right-span.left)/70));
        for(let y=tag.y-56;y<=tag.y+56;y++){
            if((y-span.y)*side<8)continue;
            let score=0,n=0;
            for(let x=span.left;x<span.right;x+=step){
                for(const d of [1,2,4,7]){
                    if(tint(rgb(x,y-side*d),tag.color))score++;
                    if(tint(rgb(x,y+side*d),tag.color))score--;
                    n++;
                }
            }
            score=score/n-Math.abs(tag.y-y)*.005;
            if(!best||score>best.score)best={score,y};
        }
        if(best?.score>.24)return {...tag,tagY:tag.y,y:best.y,score:best.score};
    }

    function unselected(img,tags){
        const axes=[...new Set(tags.filter(t=>t.color===GRAY).map(t=>t.x))].sort((a,b)=>a-b);
        for(const x of axes){
            const scale=tags.filter(t=>t.x===x&&t.color!==BLUE);
            if(!scale.some(t=>t.color===RED)||!scale.some(t=>t.color===CYAN)){
                if(scale.length>=2)return;
                continue;
            }
            const boxes=[];
            for(const tag of scale.filter(t=>t.color===GRAY)){
                const span=seam(img,tag);
                if(!span)continue;
                const entry={...tag,y:span.y,tagY:tag.y};
                const edges=scale.filter(t=>t.color===CYAN||t.color===RED)
                    .map(t=>edgeRow(img,span,t)).filter(Boolean);
                for(const stop of edges.filter(e=>e.color===RED)){
                    for(const target of edges.filter(e=>e.color===CYAN)){
                        if((stop.y-entry.y)*(target.y-entry.y)>=0)continue;
                        const box={...span,entry,stop,target,scale};
                        const plan=readPlan(img,box);
                        if(!plan)continue;
                        const score=stop.score+target.score-plan.error*.16-Math.abs(entry.tagY-entry.y)*.012;
                        if(score<.86||Math.abs(stop.tagY-stop.y)+Math.abs(target.tagY-target.y)>72)continue;
                        boxes.push({box,score});
                    }
                }
            }
            // In historical charts earlier drawings are left of the current trade.
            const latest=Math.max(...boxes.map(b=>b.box.left));
            const current=boxes.filter(b=>b.box.right>latest);
            current.sort((a,b)=>b.score-a.score);
            if(current.length===1||current[0]?.score>current[1]?.score+.045){
                const box=current[0].box;
                // Another trade may extend off the right edge of the chart.
                if(boxes.length>current.length&&box.right>=x-3)return;
                const plan=readPlan(img,box);
                // Near-identical price tags within a pixel cannot be ordered
                // reliably from geometry alone.
                if(current.slice(1).some(({box:b})=>{
                    const other=readPlan(img,b);
                    return ["stop","target"].some(k=>other[k]!==plan[k]&&
                        Math.abs(other[k]-plan[k])<Math.abs(plan.unit));
                }))return;
                extendSpan(img,box);
                return box;
            }
            return;
        }
    }

    function extendSpan({rgb},box){
        let gap=0;
        for(let x=box.right;x<box.entry.x&&gap<10;x++){
            let evidence=0;
            for(const tag of [box.stop,box.target]){
                for(let k=1;k<=12;k++){
                    const y=Math.round(box.entry.y+(tag.y-box.entry.y)*k/13);
                    if(tint(rgb(x,y),tag.color))evidence++;
                }
            }
            if(evidence>=10){box.right=x;gap=0;}
            else gap++;
        }
    }

    function readPlan(img,box){
        const entry=price(img,box.entry),stop=price(img,box.stop),target=price(img,box.target);
        const unit=(target-stop)/(box.target.y-box.stop.y);
        const error=Math.abs((entry-stop)/unit-(box.entry.y-box.stop.y));
        if(entry&&stop&&target&&unit<0&&(target-entry)*(stop-entry)<0&&error<=(box.from?2:3))
            return {entry,stop,target,unit,error};
    }

    function touched({rgb},box,y){
        // A selected handle pins the exact candle. With only a shaded box,
        // allow for the body straddling the last visible seam pixel.
        const first=box.from?-1:-7,last=box.from?1:4;
        for(let x=box.right+first;x<=box.right+last;x++){
            for(const color of [RED,CYAN]){
                if(box.from){
                    const body=dy=>{
                        const c=rgb(x,y+dy),r=c>>16,g=c>>8&255,b=c&255;
                        return color===RED?r>155&&r-g>65&&r-b>50:g>120&&b>140&&b-r>110;
                    };
                    if((body(-2)&&body(-1))||(body(1)&&body(2)))return true;
                }else{
                    for(let j=-3;j<=2;j++)
                        if(rgb(x,y+j)===color&&rgb(x,y+j+1)===color)return true;
                }
            }
        }
        return false;
    }

    // The darker realised portion of a TradingView position ends at the
    // hit level even if an indicator covers the wick. Sample inside the edge.
    const realisedStop=new Set([0xfbc7cb,0xf3bfc3,0xfab7bc,0xf2afb4]);
    const realisedTarget=new Set([0xb9ecf4,0xb0e4eb,0xa3e8ef,0x9be0e7]);
    function filledTo({rgb},box,edge){
        const colors=edge===box.stop?realisedStop:realisedTarget;
        const side=Math.sign(box.entry.y-edge.y);
        let count=0;
        for(let x=box.left;x<box.right;x++){
            let hits=0;
            for(let d=2;d<=6;d++)if(colors.has(rgb(x,edge.y+side*d)))hits++;
            if(hits>=2)count++;
        }
        return count>Math.max(4,(box.right-box.left)*.08);
    }

    function activeLine(img,box,plan){
        const {entry,unit,target,stop}=plan,direction=Math.sign(target-stop);
        const {left,right,scale}=box;
        let active;
        for(const tag of scale.filter(t=>t.color===BLACK)){
            const value=price(img,tag);
            if(!value||direction*(value-stop)<=0||active&&direction*(value-active.value)<=0)continue;
            const y=Math.round(box.entry.y+(value-entry)/unit);
            if(Math.abs(tag.y-y)>42)continue;
            // Reject unrelated black tags and lines belonging to earlier drawings.
            for(const dy of [0,-1,1,-2,2,-3,3]){
                const row=y+dy;
                let ink=0,before=0,first=tag.x;
                for(let x=Math.max(0,left-60);x<tag.x-1;x++){
                    const c=img.rgb(x,row);
                    if(c<0||(c>>16)>=95||(c>>8&255)>=95||(c&255)>=95)continue;
                    if(x<left)before++;
                    else {ink++;first=Math.min(first,x);}
                }
                // The last candle and the marker can hide the first few pixels.
                if(ink<14||first>right+8||(before>45&&img.rgb(80,row)===BLACK&&left>160))continue;
                active={value,row};
                break;
            }
        }
        return active;
    }

    function suggestExit(img,box,plan){
        const {stop,target}=plan,line=activeLine(img,box,plan);
        if(line&&touched(img,box,line.row))
            return {exitCandidate:line.value,exitReason:"触及移动止损线"};
        let targetHit=filledTo(img,box,box.target),stopHit=filledTo(img,box,box.stop);
        if(!targetHit&&!stopHit){
            targetHit=touched(img,box,box.target.y);
            stopHit=touched(img,box,box.stop.y);
        }
        if(targetHit===stopHit)return;
        if(targetHit)return {exitCandidate:target,exitReason:"仓位图显示触及初始止盈"};
        if(stopHit)return {exitCandidate:stop,exitReason:"仓位图显示触及初始止损"};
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

    function readTimes(img,box,result){
        const {fields,warnings}=result;
        if(!box.from){
            warnings.push("未选中仓位，时间请手填");
            return;
        }
        const start=timestamp(img,box.from),end=timestamp(img,box.to);
        if(start&&end&&start<=end){
            fields.entry_time=start;
            fields.exit_time=end;
            const zone=matchText(img,words(img,Math.max(5,img.w-360),img.w-5,box.from.y+12,img.h-11),
                Array.from({length:27},(_,i)=>"UTC"+(i>=12?"+":"")+(i-12)),["13px Segoe UI","13px Microsoft YaHei","13px Arial"],.07,.008);
            if(zone)result.timeZone=zone;
            else warnings.push("请核对图表时区");
        }else warnings.push("未读清两端时间");
    }

    function read(imageData,symbols=[]){
        const img=pixels(imageData),tags=labels(img);
        const box=position(img,tags)||unselected(img,tags);
        const fields={},warnings=[],result={fields,warnings};
        if(!box){
            warnings.push("未定位到唯一完整仓位框，请保留左图价格轴和完整仓位后重试。");
            return result;
        }
        const symbol=matchText(img,words(img,5,Math.min(img.w-5,380),2,Math.min(160,img.h-11)),
            symbols.filter(s=>/^[A-Z0-9]{1,16}USDT\.P$/.test(s)),
            ["bold 14px Segoe UI","bold 13px Microsoft YaHei","bold 13px Arial","bold 14px Trebuchet MS"]);
        if(symbol)fields.symbol=symbol;
        else warnings.push("请核对标的");
        readTimes(img,box,result);
        if(!box.entry){
            warnings.push("无法确定唯一价签，请手填价格和方向");
            return result;
        }
        const plan=readPlan(img,box);
        if(!plan){
            warnings.push("价格与仓位框无法校验，请手填价格和方向");
            return result;
        }
        const {entry,stop,target}=plan;
        Object.assign(fields,{entry_price:entry,stop_loss:stop,take_profit:target,direction:Number(target)>Number(entry)?"做多":"做空"});
        Object.assign(result,suggestExit(img,box,plan));
        return result;
    }
    return {read};
})();
if(typeof module!=="undefined")module.exports=LabTradeImage;
