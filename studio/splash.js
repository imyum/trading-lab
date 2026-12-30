"use strict";

// Only an explicit theme change replays the introduction.
(()=>{
    const splash=document.createElement("dialog");
    splash.id="splash";
    splash.setAttribute("aria-label","Trading Lab");
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root=document.documentElement;

    // Screen-space closes. Keep the swing highs and pullbacks, vary the bodies and wicks.
    const closes=[
        377,388,367,335,345,316,287,271,290,279,306,324,301,310,274,
        240,251,225,192,170,184,211,174,152,166,144,119,105,134,124,
        151,169,155,183,165,131,105,117,87,64,80,97,73,83,46
    ].map(y=>y+Math.random()*8-4);
    const mid=Math.floor(closes.length/2);
    const candles=closes.map((close,i)=>{
        const open=closes[i-1]??396;
        const recent=closes.slice(Math.max(0,i-4),i+1);
        return {x:420+(i-mid)*17,y:Math.min(open,close),height:Math.abs(open-close),
            direction:close<open?"rise":"fall",average:recent.reduce((a,b)=>a+b)/recent.length};
    });
    const wick=()=>4+Math.random()*14;
    const bars=candles.map(c=>`<g class="candle ${c.direction}" transform="translate(${c.x} ${c.y})">
        <path d="M0 ${-wick()}V${c.height+wick()}" stroke="currentColor" stroke-width="1.6"/>
        <rect x="-4" width="8" height="${c.height}" fill="currentColor"/>
    </g>`);
    // Join midpoints with smooth bends around the five-candle average.
    const curve=candles.map(({x,average},i)=>{
        if(!i)return `M${x} ${average}`;
        const next=candles[i+1];
        if(!next)return `L${x} ${average}`;
        return `Q${x} ${average} ${(x+next.x)/2} ${(average+next.average)/2}`;
    }).join("");
    // The final pen move anchors the bounds at the origin without drawing a line.
    // WebView2 can then paint the stroke without resampling a fractional layer offset.
    splash.innerHTML=`<div class="splash-art">
    <svg class="market" viewBox="0 0 840 460" aria-hidden="true">
        <rect class="plate" x="292" y="102" width="256" height="256" fill="#000"/>
        ${bars.join("")}
        <path class="average" d="${curve}M0 0"/>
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
    <svg class="countdown" aria-hidden="true" viewBox="0 0 126 44">
        <path pathLength="1" d="M63 1H104a21 21 0 0 1 0 42H22a21 21 0 0 1 0-42Z"/>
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
        // The perimeter is the clock. Keep the repeating arrow out of the completion gate.
        const ring=animate(find(".countdown path"),[{strokeDashoffset:1},{strokeDashoffset:0}],0,4000,"linear");
        countdown=ring;
        ring.onfinish=()=>{if(countdown===ring)enter();};
    }
    splash.addEventListener("workbench-ready",()=>{
        ready=true;
        startCountdown();
    },{once:true});
    async function enter(){
        if(closing)return;
        closing=true;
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

    // The three central bodies start at the exact positions of the white bars in brand.svg.
    const mark=[[58,121,31,77],[112,86,32,112],[167,43,31,81]];
    splash.querySelectorAll(".candle").forEach((group,i)=>{
        const index=i-mid,distance=Math.abs(index),c=candles[i];
        const body=group.querySelector("rect"),stem=group.querySelector("path");
        if(distance<=1){
            const [x,y,w,h]=mark[index+1];
            const from=`translate(${292+x+w/2-c.x}px,${102+y-c.y}px) scale(${w/8},${h/c.height})`;
            const start={transform:from,fill:"#fff"};
            const end={transform:"none",fill:"currentColor"};
            animate(body,reduced?[start,{...start,opacity:0},{...end,opacity:0},end]:[start,end],
                180,unfold-180,settle);
            animate(stem,[{opacity:0},{opacity:1}],490,200);
        }else{
            const delay=unfold+(distance-2)*20;
            const from=`translate(${-Math.sign(index)*13}px,${c.height/2}px) scale(.5,.05)`;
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
        countdown?.cancel();
        countdown=null;
        const light=root.classList.toggle("light");
        const save=()=>document.dispatchEvent(new CustomEvent("splash-theme",{detail:light}));
        if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",save,{once:true});
        else save();
        await unfoldCurtain();
        if(closing)return;
        setPalette(light);
        finished=false;
        for(const animation of intro){
            animation.currentTime=0;
            animation.play();
        }
        changing=false;
        waitForIntro();
    });
})();
