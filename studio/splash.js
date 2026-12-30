"use strict";

// The server checks freshness before contacting the exchange. Keep this timer
// outside the dialog's closure so the SVG can be released on entry.
const readSplashMarket=(()=>{
    async function read(path,signal=AbortSignal.timeout(4850)){
        try{
            const response=await fetch(path,{cache:"no-store",signal});
            if(response.ok)return await response.json();
        }catch{/* Quotes are optional. Entry never waits for a refresh. */}
    }
    const refresh=()=>read("splash-market");
    document.addEventListener("splash-market-changed",refresh);
    setInterval(refresh,60*60*1000);
    return read;
})();

// Only an explicit theme change replays the introduction.
(()=>{
    const splash=document.createElement("dialog");
    splash.id="splash";
    splash.setAttribute("aria-label","Trading Lab");
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root=document.documentElement;

    const sample=splashChart.sample(),mid=Math.floor(sample.length/2);
    const width=7,x=i=>420+(i-mid)*12.8;
    const bodyHeight=c=>Math.max(1.5,Math.abs(c.open-c.close));
    const bars=sample.map(()=>`<g class="candle">
        <path stroke="currentColor" stroke-width="1.6"/>
        <rect x="${-width/2}" width="${width}" fill="currentColor"/>
    </g>`);
    splash.innerHTML=`<div class="splash-art">
    <svg class="market" viewBox="0 0 840 460" aria-hidden="true">
        <rect class="plate" x="292" y="102" width="256" height="256" fill="#000"/>
        ${bars.join("")}
        <path class="average"/>
    </svg>
    <svg class="wordmark" viewBox="0 0 320 200" aria-hidden="true">
        <text class="trading" x="318" y="78" text-anchor="end">Trading</text>
        <text class="lab" x="318" y="182" text-anchor="end">Lab</text>
    </svg>
    <figure><blockquote></blockquote><figcaption></figcaption></figure>
    </div>
    <div class="splash-controls">
    <button type="button" class="theme">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
            <g class="sun"><circle cx="12" cy="12" r="4.25"/>
                <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>
            </g>
            <path class="moon" d="M20.7 14.1A9 9 0 0 1 9.9 3.3a8.9 8.9 0 1 0 10.8 10.8Z"/>
        </svg>
    </button>
    <button type="button" class="enter">点击进入<svg class="arrow" aria-hidden="true" width="16" height="16" viewBox="0 0 20 20"
        fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 10h14m-6-6 6 6-6 6"/>
    </svg>
    <svg class="countdown" aria-hidden="true" viewBox="0 0 100 2" preserveAspectRatio="none">
        <path pathLength="1" d="M0 1H100"/>
    </svg></button>
    </div>`;
    const find=selector=>splash.querySelector(selector);
    const art=find(".splash-art"),theme=find(".theme");
    function setPalette(light){
        art.classList.toggle("light",light);
        theme.setAttribute("aria-label",light?"切换到深色主题":"切换到浅色主题");
    }
    setPalette(root.classList.contains("light"));
    document.body.prepend(splash);
    splash.oncancel=event=>event.preventDefault();
    splash.showModal();

    const animate=(el,frames,delay,duration,easing="ease-out",fill="both")=>
        el.animate(frames,{delay,duration,easing,fill});
    let ready=false,finished=false,closing=false,changing=false,countdown;
    function startCountdown(){
        if(!ready||!finished||closing||changing||countdown)return;
        if(root.dataset.manualSplash==="true")return;
        const line=animate(find(".countdown path"),[{strokeDashoffset:1},{strokeDashoffset:0}],0,4000,"linear");
        countdown=line;
        line.onfinish=()=>{if(countdown===line)enter();};
    }
    splash.addEventListener("workbench-ready",()=>{
        ready=true;
        startCountdown();
    },{once:true});
    async function enter(){
        if(closing)return;
        closing=true;
        request.abort();
        cancelAnimationFrame(frame);
        countdown?.pause();
        try{
            if(!reduced)await animate(splash,[{opacity:1},{opacity:0}],0,180,"ease-in-out").finished;
        }finally{
            splash.close();
            splash.remove();
        }
    }
    find(".enter").addEventListener("click",enter);
    // Settle the seed before either side of the chart opens. No pan during the reveal.
    const settle="cubic-bezier(.43,0,.19,1)";
    const unfold=550;
    // The SVG rests at its layout position so the finished curve needs no layer translation.
    const centered="translate(11vw,12vh)";
    animate(find(".market"),reduced?[
        {transform:centered,opacity:1},{transform:centered,opacity:0,offset:.5},
        {transform:"none",opacity:0,offset:.5},{transform:"none",opacity:1}
    ]:[{transform:centered},{transform:"none"}],180,unfold-180,settle,"backwards");
    animate(find(".plate"),[{opacity:1},{opacity:0,transform:reduced?"none":"translateY(-48px) scale(.54)"}],
        180,reduced?(unfold-180)/2:unfold-180,settle);

    const market=find(".market"),average=find(".average");
    const wordmark=find(".wordmark");
    let current;
    const parts=Array.from(market.querySelectorAll(".candle"),group=>({
        group,body:group.querySelector("rect"),stem:group.querySelector("path")
    }));
    const top=c=>(c.open+c.close-bodyHeight(c))/2;
    function paint(chart,state){
        current=chart;
        if(market.dataset.market!==state)market.dataset.market=state;
        let curve="";
        chart.forEach((c,i)=>{
            const {group,body,stem}=parts[i],y=top(c);
            // Interpolate the two prices independently. A reversal first shrinks to a doji.
            const direction=c.close<=c.open?"rise":"fall";
            if(!group.classList.contains(direction))group.setAttribute("class","candle "+direction);
            group.setAttribute("transform",`translate(${x(i)} ${y})`);
            body.setAttribute("height",bodyHeight(c));
            stem.setAttribute("d",`M0 ${c.high-y}V${c.low-y}`);
            const next=chart[i+1];
            if(!i)curve=`M${x(i)} ${c.average}`;
            else if(!next)curve+=`L${x(i)} ${c.average}`;
            else curve+=`Q${x(i)} ${c.average} ${(x(i)+x(i+1))/2} ${(c.average+next.average)/2}`;
        });
        average.setAttribute("d",curve);
    }
    paint(sample,"sample");

    // The three central bodies start at the exact positions of the white bars in brand.svg.
    const mark=[[58,121,31,77],[112,86,32,112],[167,43,31,81]];
    parts.forEach(({body,stem},i)=>{
        const index=i-mid,distance=Math.abs(index),c=sample[i];
        if(distance<=1){
            const [left,y,w,h]=mark[index+1];
            const from=`translate(${292+left+w/2-x(i)}px,${102+y-top(c)}px) scale(${w/width},${h/bodyHeight(c)})`;
            const start={transform:from,fill:"#fff"};
            const end={transform:"none",fill:"currentColor"};
            animate(body,reduced?[start,{...start,opacity:0},{...end,opacity:0},end]:[start,end],
                180,unfold-180,settle,"backwards");
            animate(stem,[{opacity:0},{opacity:1}],490,200);
        }else{
            const delay=unfold+(distance-2)*20;
            const from=`translate(${-Math.sign(index)*13}px,${bodyHeight(c)/2}px) scale(.5,.05)`;
            animate(body,[{opacity:0,transform:reduced?"none":from},{opacity:1,transform:"none"}],delay,215);
            animate(stem,[{opacity:0},{opacity:1}],delay+65,165);
        }
    });
    const fade=[{opacity:0},{opacity:1}];
    // Reveal the curve across its bounds. Dash lengths would drift with a non-scaling stroke.
    animate(find(".average"),reduced?fade:[
        {clipPath:"inset(-1% 95% -1% -1%)"},{clipPath:"inset(-1% -1% -1% -1%)"}
    ],1010,640,"ease-in-out","backwards");

    const word=find(".trading");
    if(reduced){
        animate(word,fade,940,430);
    }else{
        // Measure the whole word first to retain the font's kerning after splitting it.
        const letters=Array.from(word.textContent,(letter,i)=>{
            const glyph=word.cloneNode(false);
            glyph.textContent=letter;
            glyph.setAttribute("text-anchor","start");
            glyph.setAttribute("x",word.getStartPositionOfChar(i).x);
            return glyph;
        });
        word.replaceWith(...letters);
        letters.forEach((letter,i)=>animate(letter,[
            {opacity:0,transform:"translateY(34px)"},
            {opacity:1,transform:"translateY(-8px)",offset:.6},
            {opacity:1,transform:"none"}
        ],930+i*44,345));
    }
    animate(find(".lab"),reduced?fade:[
        {transform:"translateX(320px)",opacity:0},
        {transform:"translateX(200px)",opacity:1,offset:.19,easing:"cubic-bezier(.2,.54,.42,1)"},
        {transform:"translateX(-12px)",offset:.63},
        {transform:"translateX(3px)",offset:.84},
        {transform:"none",opacity:1}
    ],1160,440,"linear");

    if(typeof tradingQuotes!=="undefined"&&tradingQuotes.length){
        const {text,author,source,url}=tradingQuotes[Math.floor(Math.random()*tradingQuotes.length)];
        const quote=find("blockquote");
        quote.textContent=text;
        quote.cite=url;
        find("figcaption").textContent="—— "+author;
        find("figure").title="中文摘意 · "+source;
        animate(find("figure"),fade,1540,450);
    }

    // Never hold up the introduction or auto-entry for a slow or unavailable feed.
    const request=new AbortController();
    let target,frame,started=performance.now();
    function showMarket(){
        if(!target||closing||changing)return;
        // A refresh may arrive mid-transition. Resume from the actual visible frame.
        cancelAnimationFrame(frame);
        const from=current,{chart,source}=target;
        wordmark.classList.toggle("left",splashChart.wordmarkOnLeft(chart));
        const start=Math.max(started+unfold,performance.now());
        function tick(time){
            const t=Math.min(1,(time-start)/(reduced?240:1080));
            if(t>=0){
                const state=t===1?source:"transition";
                if(reduced){
                    market.style.opacity=Math.abs(1-2*t);
                    paint(t<.5?from:chart,state);
                }else paint(splashChart.interpolate(from,chart,t),state);
            }
            if(t<1)frame=requestAnimationFrame(tick);
        }
        frame=requestAnimationFrame(tick);
    }
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(4850)]);
    splashChart.load(path=>readSplashMarket(path,signal),(chart,source)=>{
        target={chart,source};
        showMarket();
    });

    // Reuse the same candles, quote and letter positions when comparing themes.
    const intro=art.getAnimations({subtree:true});
    async function waitForIntro(){
        await Promise.all(intro.map(animation=>animation.finished));
        finished=true;
        startCountdown();
    }
    waitForIntro();

    async function unfoldCurtain(){
        const curtain=document.createElement("div");
        curtain.className="curtain";
        curtain.setAttribute("aria-hidden","true");
        splash.append(curtain);
        if(reduced){
            curtain.style.background="var(--bg)";
            await animate(curtain,fade,0,160).finished;
        }else{
            // A fold pushes the next one down, keeping their moving edges joined.
            for(const lag of [0,40,86,52,16,60,99,68,28]){
                const panel=document.createElement("div");
                curtain.append(panel);
                for(let i=0;i<8;i++){
                    const fold=document.createElement("div");
                    fold.style.setProperty("--lag",(lag+i*68)+"ms");
                    panel.append(fold);
                }
            }
            await Promise.all(curtain.getAnimations({subtree:true}).map(a=>a.finished));
        }
        curtain.remove();
    }
    theme.addEventListener("click",async()=>{
        if(changing||closing)return;
        changing=true;
        cancelAnimationFrame(frame);
        countdown?.cancel();
        countdown=null;
        const light=root.classList.toggle("light");
        const save=()=>document.dispatchEvent(new CustomEvent("splash-theme",{detail:light}));
        if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",save,{once:true});
        else save();
        await unfoldCurtain();
        if(closing)return;
        setPalette(light);
        market.style.opacity="";
        paint(sample,"sample");
        finished=false;
        for(const animation of intro){
            animation.currentTime=0;
            animation.play();
        }
        changing=false;
        started=performance.now();
        showMarket();
        waitForIntro();
    });
})();
