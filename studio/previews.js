"use strict";

// Decorative miniature workspaces. All labels and series are illustrative.
window.menuPreview = (() => {
    const ink = "currentColor", up = "var(--rise)", down = "var(--fall)";
    const blue = "#397afa", gold = "#efa22a", violet = "#9562e8";
    const each = (list, draw) => list.map(draw).join("");
    const repeat = (n, draw) => Array.from({length:n}, (_, i) => draw(i)).join("");
    const group = (transform, content) => `<g transform="${transform}">${content}</g>`;
    const text = (x, y, label, size=11, color=ink, align="start") =>
        `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${align}" fill="${color}">${label}</text>`;
    const rect = (x, y, w, h, color, radius=2, opacity=1) =>
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${color}" opacity="${opacity}"/>`;
    const dot = (x, y, r, color, opacity=1) =>
        `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${opacity}"/>`;
    const line = (d, color=ink, width=1, opacity=1, dash="none") =>
        `<path d="${d}" stroke="${color}" stroke-width="${width}" opacity="${opacity}" stroke-dasharray="${dash}"/>`;
    const grid = () => line("M0 40H300 M0 80H300 M0 120H300 M50 0V168 M150 0V168 M250 0V168",ink,1,.19);
    const pill = (x, y, w, label, color) => rect(x,y,w,21,color,6,.18) + text(x+w/2,y+14,label,11,color,"middle");
    const points = (ys, x, step) => "M" + ys.map((y,i) => `${x+i*step} ${y}`).join("L");
    function candles(ys, x, step) {
        return each(ys.slice(1), (end,i) => {
            const start=ys[i], mid=x+step*i, top=Math.min(start,end), h=Math.abs(end-start);
            const color=start>end?up:down;
            return line(`M${mid} ${top-3-i%6}v${h+8+i%6+i%4}`,color,step*.14) +
                rect(mid-step*.33,top,step*.66,h,color,.5);
        });
    }

    function homepage() {
        return line("M32 14H12V34 M268 154H288V134",ink,2) +
            candles([120,94,101,86,97,81,73,91,107,89,94,77,65,72,56,44,57,39],22,16) +
            '<image href="brand.svg" x="27" y="28" width="30" height="30"/>' +
            text(66,48,"TRADING LAB",15);
    }
    function home() {
        const ys=[128,121,122,111,113,104,82,91,78,74,96,102,96,110,98,90,94,68,61,67,76,64,63,54,63,60,46,37,50,56,40,34,39,22,30,23,27,18,11];
        const d=points(ys,-3,8);
        return grid() + text(17,26,"Net P&L",14) + text(17,49,"+12.64%",19,up) +
            `<path d="${d} V168 H-3Z" fill="${up}" opacity=".13"/>` + line(d,up,2.8) +
            line("M245 0V168 M0 34H300",ink,1,.55,"3 4") +
            dot(245,34,10,up,.2) + dot(245,34,4,up) + text(231,141,"1M   1Y",11);
    }
    function market() {
        const ys=[92,75,81,62,48,55,69,58,86,99,94,113,103,121,117,103,94,75,86,66,51,56,32,48,39,60,72,63,86,74,54,42,50,31,41];
        return grid() + candles(ys,1,9) +
            line("M-3 84Q38 44 68 74T126 107T188 57T241 63T305 37",gold,2) +
            repeat(34,i => {
                const h=4+(i*17%25);
                return rect(i*9-2,163-h,6,h,ys[i]>ys[i+1]?up:down,.5,.54);
            }) + text(15,22,"BTC / USDT   ·   1H",12);
    }
    function calendar() {
        const week=["M","T","W","T","F","S","S"];
        return each(week,(d,i)=>text(24+i*42,17,d,11,ink,"middle")) +
            repeat(35,i=>{
                const x=24+i%7*42,y=38+Math.floor(i/7)*30;
                const color=[up,up,0,down,0,up,0,down][i%8];
                return (color ? rect(x-18,y-13,36,26,color,4,.24) : "") +
                    text(x,y+5,(i+27)%31+1,14,color||ink,"middle");
            });
    }
    function gallery() {
        const mini=[44,39,45,35,24,26,17,27,43,33,48,47,35,39,21,23,14,25];
        return group("rotate(-7 150 84)",each(["15m","1h","4h","5m"],(label,i)=>{
            const series=mini.map((_,n)=>mini[(n+i*5)%mini.length]);
            return group(`translate(${i%2?155:-9} ${i>1?89:-5})`,
                rect(0,0,154,83,ink,8,.07) + text(10,17,label) + line("M105 13h38",ink,3,.25) +
                group("translate(8 19)", candles(series,0,8.6) +
                    line(i%2?"M1 15L138 38":"M2 44L138 13",blue,2)));
        }));
    }
    function diary() {
        return text(24,28,"Journal",19) + text(237,27,"May 08",12) +
            line("M19 42H282",ink,1,.35) + rect(20,52,66,16,gold,3,.52) +
            repeat(7,i => {
                const y=60+i*16;
                return line(`M24 ${y}h${46+i%3*15}m14 0h82m15 0h${77-i%4*14}`,ink,5,.5);
            }) + line("M213 114q39-5 57 0m-55 4q19-3 35-2",blue,2);
    }
    function training() {
        return grid() + candles([119,103,108,86,74,82,70,51,44,56,77,69,81,98,90,72],-1,10) +
            line("M148 75Q187 64 207 52T270 34 M258 29L270 34L264 46",up,2.8,1,"6 5") +
            line("M148 75Q190 82 206 99T264 133 M252 138L264 133L260 120",down,2.8,1,"6 5") +
            pill(16,16,63,"Replay",blue) + pill(213,62,66,"Long",up) + pill(213,88,66,"Short",down);
    }
    function portrait() {
        const polygon="M0 -72L85 -36L85 36L0 72L-85 36L-85 -36Z";
        const shape="M0 -61L68 -28L72 30L0 35L-84 35L-54 -23Z";
        return group("translate(150 84)",
            repeat(5,i=>group(`scale(${(i+1)/5})`,line(polygon,ink,1.3,.45))) +
            line("M0 -72V72 M-85 -36L85 36 M-85 36L85 -36",ink,1,.4) +
            `<path d="${shape}" stroke="${blue}" stroke-width="2" fill="${blue}" fill-opacity=".24"/>` +
            line("M0 -48L85 -36L46 19L0 57L-52 22L-82 -35Z",violet,2) +
            each([[-85,-36,"Entry"],[-85,36,"Timing"],[85,-36,"Exit"],[85,36,"Risk"]],([x,y,label])=>
                dot(x,y,4,violet) + text(x*1.36,y+4,label,11,ink,"middle")));
    }
    function strategies() {
        return line("M55 48V72Q55 84 67 84H232Q245 84 245 71V48 M55 127V96Q55 84 67 84 M232 84Q245 84 245 96V127",ink,1.6,.64) +
            each([[16,17,"MA (20)",blue],[206,17,"RSI",violet],[16,120,"Stop",down],[206,120,"Target",up]],([x,y,label,c]) =>
                rect(x,y,78,31,c,7,.19) + text(x+39,y+20,label,13,c,"middle") +
                dot(x+39,y<70?y+31:y,3.5,c)) +
            dot(85,84,4,ink) + dot(215,84,4,ink);
    }
    function risk() {
        const d=points([39,39,59,51,73,116,93,100,79,57,61,39,39,46,52,72,65,66,47,39,39,69,88,76,95,130,137,110,120,96,70,56,60,39,39],-3,9);
        return grid() + text(17,25,"Drawdown",13) + text(231,25,"−4.2 R",13,down) +
            `<path d="${d} Z" fill="${down}" opacity=".27"/>` +
            line(d,down,2.4) + line("M0 39H300",ink,1,.8) +
            line("M0 137H300M231 39V137",down,1,.8,"4 4") + dot(231,137,4,down);
    }
    function compare() {
        return grid() + dot(24,22,5,up) + text(36,26,"Group A") + dot(218,22,5,violet) + text(230,26,"Group B") +
            each([[69,43],[51,95],[86,63],[78,90],[53,71],[98,64],[74,44],[86,112]],([a,b],i)=>
                rect(10+i*36,146-a,11,a,up) + rect(23+i*36,146-b,11,b,violet)) +
            line("M0 146H300",ink,1,.4);
    }
    function behavior() {
        return repeat(6,i=>text(47+i*42,17,`${4*i}h`,10,ink,"middle")) +
            each(["M","T","W","T","F","S","S"],(day,row)=> {
                const y=23+row*21;
                return text(17,y+13,day) + repeat(12,col=>{
                    const v=(row*7+col*5+row*col)%13-5;
                    return rect(37+col*21,y,18,18,v>0?up:v<0?down:ink,3,.12+Math.abs(v)*.14);
                });
            });
    }
    function lab() {
        return grid() + text(14,23,"R / trade",12) + line("M0 113H300",ink,1,.5,"3 4") +
            line("M0 125L300 50",blue,2) + repeat(76,i=>{
                const x=i*73%301, y=126-x*.25+(i*i*7+i*11)%83-41;
                return dot(x,y,2+i%4,y>113?down:i%2?up:violet,.8);
            }) + text(237,147,"Risk %",11);
    }
    function orders() {
        return text(18,22,"Time") + text(88,22,"Side") + text(167,22,"Price") + text(281,22,"P&L",11,ink,"end") +
            each(["+1.28","−0.55","+2.01","+0.85"],(p,i)=>{
                const y=32+i*34, c=i%2?down:up;
                return line(`M0 ${y}H300`,ink,1,.23) + text(18,y+21,`1${4-i}:3${8-i}`,13) +
                    pill(77,y+6,50,i%2?"Short":"Long",c) + text(158,y+21,74380-i*34,13) +
                    text(281,y+21,p+" R",13,i===1?down:up,"end");
            });
    }
    function contracts() {
        return each([["BTC","₿",gold],["ETH","Ξ",blue],["SOL","≡",violet],["XRP","X",ink]],([code,icon,c],i)=>{
            const y=24+i*40, chart=[6,2,4,-4,-7,0,1,-3,4,-2,-8,-3,-4,-11,-8];
            return dot(30,y,12,c) + text(30,y+5,icon,16,"#fff","middle") + text(51,y+5,code,14) +
                text(88,y+5,"USDT",12) + line(points(chart.map((v,k)=>y+(i%2?-1:1)*chart[(k+i)%chart.length]),200,6),i%2?down:up,2.2) +
                line(`M8 ${y+20}H292`,ink,1,.16);
        });
    }
    function wallet() {
        const shares=[["USDT",up,43],["BTC",gold,25],["ETH",blue,18],["SOL",violet,14]];
        let start=0;
        return each(shares,([label,c,percent],i)=>{
            const arc=`<circle cx="81" cy="84" r="53" transform="rotate(-90 81 84)" pathLength="100" stroke="${c}" stroke-width="20" stroke-dasharray="${percent-1} 100" stroke-dashoffset="${-start}"/>`;
            start+=percent;
            return arc + dot(199,40+29*i,4,c) + text(211,44+29*i,label,12) + text(280,44+29*i,percent+"%",12,ink,"end");
        }) + text(81,89,"100%",15,ink,"middle");
    }
    function entry() {
        return grid() + candles([102,117,89,97,71,68,81,105,99,86,77,53,69,54,49,34],8,13) +
            line("M20 34H202",up,1.6,.8,"5 4") + line("M20 129H202",down,1.6,.8,"5 4") +
            dot(110,94,14,blue,.25) + dot(110,94,5,blue) +
            pill(219,23,64,"TP",up) + pill(219,74,64,"Entry",blue) + pill(219,118,64,"SL",down);
    }
    function ladder() {
        return grid() + text(16,26,"Risk ladder",14) +
            line("M0 136H55V100H116V68H163V100H212V68H256V36H300",ink,2.6) +
            each([[55,100],[116,68],[163,100],[212,68],[256,36]],([x,y],i)=>{
                const c=i===2?down:up;
                return dot(x,y,10,c,.23)+dot(x,y,4.5,c);
            });
    }
    const scenes={home,market,calendar,gallery,diary,training,portrait,strategies,risk,compare,behavior,lab,entry,orders,contracts,wallet,ladder,homepage};
    return key => Object.hasOwn(scenes,key)
        ? `<svg aria-hidden="true" viewBox="0 0 300 168" preserveAspectRatio="xMidYMid slice" fill="none" font-family="Segoe UI, sans-serif" font-weight="600" stroke-linecap="round" stroke-linejoin="round">${scenes[key]()}</svg>`
        : "";
})();
