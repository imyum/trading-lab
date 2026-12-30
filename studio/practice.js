"use strict";
globalThis.LabPractice=function(ui){
    const {state,actionsList,request,idOf,persist,listOf,orderBy,symbol,stampDate,dayAfter,latest,ratio,rText,actionClass,actionText,actionBadge,small,select,
        inputDate,textArea,back,explain,stat,stats,heading,origin,when,render,listen,chartAt,busy,openOrder,orderBtn,openOverlay,
        quick,fetchBtn,removeBtn,research}=ui;
    const choices=actionsList.slice(0,4);
    const tabs={practice:"八次选择",shadow:"静默跟练",decision:"决策记录"};
    const confidence=()=>select("confidence",[[0,"未评把握"],[1,"1 · 很低"],2,3,4,[5,"5 · 很高"]],0,"把握程度");
    const guarded=fn=>()=>{if(!state.dirty||confirm("当前输入还没有保存，确定离开？"))fn();};
    function home(){
        const tab=state.tab,items=listOf(tab);
        render("决策训练",origin(),()=>{
            const bar=`<div class="lab-tabs">${Object.keys(tabs).map(k=>btn(tabs[k],()=>{state.tab=k;home();},tab===k?"current":"")).join("")}</div>`;
            const pending=items.find(x=>!x.closed);
            if(tab==="decision")return bar+decisionList(items);
            const history=items.length?items.map(x=>`<div class="lab-history-row">
                <div><strong>${esc(x.title)}</strong>${x.day?`　${esc(x.day)}`:""}<p>${esc(local(x.updated))}　·　${x.kind==="practice"?x.done+" / "+x.size+" 次选择":x.done+" 条观察"}</p></div>
                <div class="row">${small(x.closed?"已完成":"进行中")}${resumeBtn(x)}${removeBtn(x,home)}</div></div>`).join(""):empty("完成第一轮后，可以在这里继续或回看。");
            return bar+(tab==="practice"?intro(pending):shadowIntro(pending))+
                card("训练记录",history,small(`${items.length} 轮`));
        });
        if(tab==="shadow"){
            ui.coverageFields("shadowDay","shadowDay");
            $("#shadowBudget").onchange=()=>{$("#blockHours").textContent=String(24/+val("shadowBudget"));};
        }
    }
    function resumeBtn(x,label,cls=""){
        return busy(label||(x.closed?"查看对照":"继续练习"),async ok=>{
            const current=await request("read",{id:x.id});if(ok())open(current);
        },cls);
    }
    function intro(pending){
        const start=busy("开始八次选择",async ok=>{
            const game=await request("practice");if(ok())open(game);
        },pending?"":"primary","play");
        return `<div class="lab-intro">
            <div class="lab-intro-main"><span class="lab-kicker">01　/　隐藏原单</span>
                <h2>同一段走势，今天还会做同样的决定吗？</h2>
                <p>先只看挂单前的走势。选挂多、挂空、等待或放弃，最后一起揭晓。你可以先比较理由，再打开盈亏。</p>
                <div class="row">${pending?resumeBtn(pending,`继续上一轮 · ${pending.done}/${pending.size}`,"primary"):""}${start}</div>
            </div>
            <div class="lab-intro-side"><div class="lab-pattern" aria-hidden="true">${[1,2,3,4,5,6,7,8].map((n,i)=>`<span class="${pending&&i<pending.done?"filled":""}">0${n}</span>`).join("")}</div>
                ${line("相似走势，原决定相反","最多 3 组")}${line("附近没有挂单记录","最多 2 段")}
                <p>由本机历史生成。样本不足时改为短练。未记录的时段没有标准答案。</p>
            </div></div>`;
    }
    function decisionList(items){
        const totals=actionsList.map(k=>[k,items.filter(x=>x.action===k).length]).filter(([,n])=>n);
        return card("每一次决定",grid("stack",
            '<p>也记下没有下单的时刻。主动放弃、受风险约束和没看到机会会分别保留。</p>',
            grid("row",...totals.map(([a,n])=>pill(a+" "+n,actionClass(a)))),
            items.length?table(["发生时间","选择","理由 / 条件","把握","原单","操作"],[...items].sort((a,b)=>b.time-a.time).map(x=>
                    tr([local(x.time)+"<br>"+small([x.stage,x.source].filter(Boolean).join(" · ")),actionBadge(x.action),`<div class="lab-wrap">${esc(x.reason||x.condition||"—")}</div>`,x.confidence?x.confidence+"/5":"—",x.order?orderBtn(x.order):"—",
                    grid("row",btn("查看 / 修改",()=>quick(orderBy(x.order),x),"flat"),removeBtn(x,home))])).join("")):empty("还没有独立决策记录。")
        ),btn("新增记录",()=>quick(),"","plus"));
    }
    function open(x){
        persist(x);state.tab=x.kind;
        if(x.kind==="practice"){if(x.closed)review(x);else question(x);}
        else if(x.closed)debrief(x);
        else replayDay(x);
    }
    function choicePad(){
        return `<div class="choice-pad">${choices.map((k,i)=>`<button type="button" data-choice="${i}" aria-pressed="false"><kbd>${i+1}</kbd><b class="${actionClass(k)}">${k}</b></button>`).join("")}</div>`;
    }
    function question(x){
        const n=x.answers.length;
        let choice=null,saving=false;
        render(x.title,`${symbol(x.inst)}  ·  盘面已匿名  ·  收盘价归零`,()=>
            `<div class="choice-progress">${Array.from({length:x.size},(_,i)=>`<div class="${i===n?"current":i<n?"done":""}">${String(i+1).padStart(2,"0")}</div>`).join("")}</div>
            <div class="lab-work"><div><div id="choice-chart"></div>
                <div class="lab-caption">${small("价格相对最后收盘价，右侧是决策时点。只显示当时已收盘的分钟线。")}${small("滚轮缩放 · 拖动平移")}</div></div>
                <div class="card choice-panel" data-guard>
                <div class="lab-kicker">第 ${n+1} / ${x.size} 次选择</div>
                <h2>你现在会怎么做？</h2>${choicePad()}
                ${field("依据 · 可选",textArea("choiceReason","","是什么让你出手，或决定不做？",4))}
                ${confidence()}
                <button type="button" class="primary" id="lockAnswer" disabled>${n===x.size-1?"锁定并揭晓":"锁定，下一题"} <kbd>Enter</kbd></button>
                <p>按 1–4 选择，回车锁定。每题锁定后保存，整轮结束前不显示原决定。</p>
                </div></div>`,()=>grid("row",back(guarded(home),"稍后继续"),pill("隐藏结果")),{cls:"lab-questions"});
        chartAt("#choice-chart",{series:x.chart,span:72});
        const lock=$("#lockAnswer");
        const choose=i=>{
            choice=choices[i];state.dirty=true;
            document.querySelectorAll("[data-choice]").forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
            lock.disabled=false;
        };
        document.querySelectorAll("[data-choice]").forEach((b,i)=>b.onclick=()=>choose(i));
        lock.onclick=async()=>{
            if(!choice||saving)return;
            saving=true;lock.disabled=true;
            const epoch=state.epoch;
            try{
                const next=await request("answer",{...idOf(x),action:choice,reason:val("choiceReason"),confidence:+val("confidence")});
                if(epoch===state.epoch)open(next);
            }catch(err){toast(err.message);}
            finally{lock.disabled=false;saving=false;}
        };
        listen(document,"keydown",ev=>{
            if(ev.isComposing||ev.repeat||panel.open||zoom.open||ev.ctrlKey||ev.altKey||ev.metaKey||ev.target.closest("input,textarea,select,[contenteditable]"))return;
            if(/^[1-4]$/.test(ev.key)){ev.preventDefault();choose(+ev.key-1);}
            if(ev.key==="Enter"&&choice&&!ev.target.closest(".lc-bar,.lc-pen,header,#titlebar,#options")){ev.preventDefault();lock.click();}
        });
    }
    function compared(x,i){
        const {original}=x.cards[i],answer=x.answers[i];
        if(!original)return "无记录";
        if(answer.action===original.action)return "一致";
        return choices.slice(0,2).includes(answer.action)?"反向":"暂不做";
    }
    function groupCards(cards){
        const set=[];
        cards.forEach((c,i)=>{
            let g=c.pair&&set.find(p=>p.pair===c.pair);
            if(!g){g={pair:c.pair,indices:[]};set.push(g);}
            g.indices.push(i);
        });
        return set.sort((a,b)=>(a.pair||10)-(b.pair||10));
    }
    function review(x){
        const sets=groupCards(x.cards),counts=x.cards.map((c,i)=>compared(x,i));
        let active=sets.findIndex(g=>g.indices.some(i=>["反向","暂不做"].includes(counts[i])));
        if(active<0)active=0;
        let reveal=false;
        render("选择对照",`${symbol(x.inst)}  ·  ${local(x.updated)}  ·  ${x.title}`,()=>
            stats(...["一致","反向","暂不做","无记录"].map((label,j)=>stat(label,counts.filter(z=>z===label).length,["和原单同向","和原单相反","原来有单，这次等或放弃","附近没有原单"][j])))+
            `<div class="between"><div class="lab-tabs lab-pairs">${sets.map((g,i)=>`<button type="button" data-pair="${i}">${g.pair?"配对 "+String.fromCharCode(64+g.pair):"第 "+(g.indices[0]+1)+" 题"}</button>`).join("")}</div><button type="button" id="showMoney">查看原单盈亏</button></div>
            <div id="pairBoard"></div><div id="pairContext"></div>`+
            card("逐题核对",table(["题号","决策时间","你这次","当时","对照","本次依据","原单"],x.cards.map((c,i)=>
                tr([String(i+1).padStart(2,"0"),local(c.time),actionBadge(x.answers[i].action),actionBadge(c.original?.action||"无记录"),counts[i],`<div class="lab-wrap">${esc(x.answers[i].reason||"—")}</div>`,c.original?orderBtn(c.original.order):"—"])).join("")))+
            reflection(x),()=>grid("row",back(guarded(home),"训练记录"),btn("导出复盘",()=>exportRound(x))));
        const board=$("#pairBoard");
        const drawPair=()=>{
            state.charts.forEach(c=>c.destroy());state.charts=[];
            const group=sets[active];
            document.querySelectorAll("[data-pair]").forEach((el,i)=>el.classList.toggle("current",i===active));
            board.className=group.indices.length===2?"duo":"stack";
            board.innerHTML=group.indices.map(i=>{
                const c=x.cards[i],a=x.answers[i],o=c.original;
                return `<div class="pair-pane"><div class="between"><strong>第 ${i+1} 题　${esc(when(c.time))}</strong>${pill(counts[i])}</div>
                    <div id="pair-${i}"></div><div class="pair-facts">
                    <div>${small("这一次")}${actionBadge(a.action)}<span>${esc(a.reason||"没有写理由")}</span></div>
                    <div>${small("当时")}${actionBadge(o?.action||"无记录")}<span>${o?esc([o.method,...o.tags].filter(Boolean).join(" · ")||"未填方法"):"前后 30 分钟都没有挂单记录，无法推定是否看过。"}</span></div>
                    ${o&&reveal?`<div>${small("原单结果")}${rText(o.r)}<span>${esc([o.status,o.grade,o.mistake,o.note].filter(Boolean).join(" · "))}</span></div>`:""}
                    </div></div>`;
            }).join("");
            const pair=group.indices.length===2;
            const mode=pair?(db.preferences.chartMode||5):5;
            const cs=group.indices.map(i=>chartAt("#pair-"+i,{series:x.cards[i].chart,span:72,mode,compact:pair,onLayout:null}));
            const cards=group.indices.map(i=>x.cards[i]);
            if(pair)ui.linkPair(cs,cards);
            $("#pairContext").innerHTML=ui.compareContext(cards);
            $("#showMoney").textContent=reveal?"隐藏原单结果":"查看原单盈亏";
        };
        document.querySelectorAll("[data-pair]").forEach((b,i)=>b.onclick=()=>{active=i;drawPair();});
        $("#showMoney").onclick=()=>{reveal=!reveal;drawPair();};
        drawPair();
    }
    function reflection(x){
        async function save(ok,next){
            const updated=await request("reflection",{...idOf(x),reflection:val("labHypothesis")});
            if(!ok())return;
            Object.assign(x,updated);state.dirty=false;persist(x);
            if(next){
                const end=x.kind==="shadow"?x.day:stampDate(Math.max(...x.cards.map(c=>c.time)));
                research(x.reflection,x.id,end);
            }else toast("已保存本轮思考");
        }
        return `<div data-guard>${card("下一轮只验证一个变化",grid("stack",
            textArea("labHypothesis",x.reflection,"哪一个当时能看到的条件，可能解释这些分歧？",3,2000),
            row(small("文字保留作假设，推演只使用你确认的参数。"),grid("row",busy("保存想法",ok=>save(ok,false),""),busy("带到策略研究",ok=>save(ok,true))))))}</div>`;
    }
    function exportRound(x){
        const summary=[x.title+" · "+symbol(x.inst),...x.cards.map((c,i)=>[i+1,local(c.time),x.answers[i].action,x.answers[i].reason,
            c.original?.action||"无记录",compared(x,i)].join("　")),val("labHypothesis")].join("\n");
        openOverlay("复盘摘要",()=>grid("stack",'<textarea rows="14" id="labExport" readonly>'+esc(summary)+'</textarea>',
            btn("复制摘要",async()=>{const el=$("#labExport");el.select();try{await navigator.clipboard.writeText(el.value);toast("已复制");}
                catch{if(document.execCommand("copy"))toast("已复制");else toast("按 Ctrl+C 复制所选文字");}},"primary")));
    }

    function shadowIntro(pending){
        const start=dayAfter(latest());
        return `<div class="lab-intro">
            <div class="lab-intro-main"><div class="lab-kicker">02　/　独立回放</div>
                <h2>让模型先写下选择，你照常看盘。</h2>
                <p>模型只读所选日之前的订单和每个时点之前的分钟线。你可以在这里逐步回放，也可以继续用 TradingView，录完当天订单再回来对照。</p>
                <div class="row lab-date-row">${field("跟练日 · "+esc(db.settings.time_zone),inputDate("shadowDay",start))}
                    ${field("每日候选上限",select("shadowBudget",[2,3,4,6,8,12].map(n=>[n,n+" 次"]),6,"每日候选上限"))}
                    ${busy("开始静默跟练",async ok=>{
                        const x=await request("shadow",{day:val("shadowDay"),budget:+val("shadowBudget")});
                        if(ok())open(x);
                    },"primary","play")}${fetchBtn("shadowDay","shadowDay","补齐当日行情")}</div>
                <small id="coverageInfo"></small>
                ${pending?resumeBtn(pending,"继续 "+pending.day+" 的跟练","flat"):""}
            </div>
            <div class="lab-intro-side"><strong>候选如何产生</strong>
                <p>每 15 分钟看一次，找出此前最相似的最多 17 单。同向占比达到 80% 才候选，每 <span id="blockHours">4</span> 小时最多取第一次。对照方法在每段开头只用 15 分钟区间中点判断方向。</p>
                ${explain("反馈如何影响下一轮","此前至少有 3 次明确选择时，若最相似的最多 5 条反馈中至少三分之二是等待或放弃，则跳过该候选。没注意、没看盘、记不清和风险受限不会记作拒绝。只模拟你的习惯，票数与盈利概率无关。")}
                ${small("补齐会按需向 OKX 获取公开分钟线，本地订单不会上传。")}</div></div>`;
    }
    function replayDay(x){
        const end=x.time+86400000;
        let running=false,moving=false,timer;
        const stampAt=at=>zoneTime(at,x.zone);
        render("静默跟练",`${symbol(x.inst)}  ·  ${x.day}  ·  ${x.zone}  ·  ${x.n} 笔历史参照`,()=>
            `<div class="lab-work"><div class="stack"><div id="shadow-chart"></div>
            <div class="lab-play">
                <div class="between"><b id="shadowCursor"></b><div class="row">${[1,5,15,60].map(k=>`<button type="button" data-step="${k}">+${k}m</button>`).join("")}
                ${select("shadowSpeed",[[1,"1m / 步"],[5,"5m / 步"],[15,"15m / 步"]],5,"回放步长")}
                <button id="shadowAuto" type="button">自动推进</button></div></div>
                <progress id="shadowProgress" max="1440" value="0"></progress>
                ${small("时间指向下一根尚未开始的分钟线。只向前推进，避免看过答案再回到过去。")}</div>
            </div><div class="card choice-panel" data-guard>
                <span class="lab-kicker">候选已封存</span><h2>此刻的判断</h2>
                ${field("你的选择",select("shadowAction",actionsList,"等待","你的选择"))}
                ${field("依据 · 可选",textArea("shadowNote","","信号、顾虑或忽略的原因",4))}
                <button type="button" class="primary" id="shadowSave">记录此刻</button>
                <span id="shadowCount"></span>
                ${small("这里记录判断，不会创建订单。你也可以去订单管理录单，然后从训练记录里继续。")}
                ${busy("结束并对照",async ok=>{
                    pause();
                    if(!confirm("确认已经看完这一天？结束后将展示模型选点和当天订单，本轮不能再回放。"+(state.dirty?"未记录的输入会丢失。":"")))return;
                    const result=await request("finish",idOf(x));if(ok())open(result);
                },"","compare")}</div></div><div id="shadowLog"></div>`,
            ()=>grid("row",back(guarded(home),"稍后继续"),pill("隐藏候选")));
        const player=chartAt("#shadow-chart",{bars:x.bars,local:stampAt,seek:n=>{if(n>0)step(1);}});
        const epoch=state.epoch;
        const auto=$("#shadowAuto");
        const pause=()=>{running=false;clearTimeout(timer);auto.textContent="自动推进";};
        state.handle.signal.addEventListener("abort",pause);
        const paint=()=>{
            const last=x.observations.at(-1);
            $("#shadowCursor").textContent=stampAt(x.cursor);
            $("#shadowProgress").value=(x.cursor-x.time)/60000;
            $("#shadowCount").innerHTML=small("已记录 "+x.observations.length+" 次"+(last?"　·　上次 "+stampAt(last.time).slice(-5)+" "+last.action:""));
            $("#shadowSave").disabled=x.cursor===end||moving||last?.time===x.cursor;
            for(const b of document.querySelectorAll("[data-step]"))b.disabled=moving||x.cursor===end;
            auto.disabled=x.cursor>=end;
            $("#shadowLog").innerHTML=x.observations.length?card("本轮观察",table(["时间","选择","当时的依据"],
                [...x.observations].reverse().map(o=>tr([stampAt(o.time),actionBadge(o.action),`<div class="lab-wrap">${esc(o.reason)}</div>`])).join(""))):"";
        };
        async function step(n,record=false){
            if(moving||epoch!==state.epoch||x.cursor>=end)return;
            if(!record&&state.dirty){
                pause();toast("请先记录当前判断，或清空依据后再推进。");return;
            }
            moving=true;paint();
            const data=record?{action:val("shadowAction"),reason:val("shadowNote")}:{};
            try{
                const next=await request("observe",{...idOf(x),cursor:Math.min(end,x.cursor+n*60000),...data});
                if(epoch!==state.epoch)return;
                if(record){$("#shadowNote").value="";state.dirty=false;toast("已记录当时的判断");}
                x=next;persist(x);player.update({bars:x.bars});
                if(x.cursor>=end)pause();
            }catch(err){pause();if(epoch===state.epoch)toast(err.message);}
            finally{moving=false;if(epoch===state.epoch)paint();}
        }
        $("#shadowAction").onchange=()=>{pause();state.dirty=true;};
        $("#shadowNote").oninput=()=>{pause();};
        const run=async()=>{
            if(!running)return;await step(+val("shadowSpeed"));
            if(running&&state.epoch===epoch)timer=setTimeout(run,600);
        };
        auto.onclick=()=>{if(running){pause();return;}running=true;auto.textContent="暂停";run();};
        document.querySelectorAll("[data-step]").forEach(b=>b.onclick=()=>{pause();step(+b.dataset.step);});
        $("#shadowSave").onclick=()=>{pause();step(0,true);};
        paint();
    }
    function zoneTime(at,zone){
        const parts=zone.match(/([+-])(\d+)(?::(\d+))?/);
        const off=parts?(parts[1]==="-"?-1:1)*(+parts[2]*60+Number(parts[3]||0))*60000:0;
        return new Date(at+off).toISOString().slice(0,16).replace("T"," ");
    }
    function debrief(x){
        const picks=x.slots.filter(s=>!s.control),covered=picks.filter(s=>s.actual),matched=covered.filter(s=>s.actual.action===s.action);
        const actual=covered.length+x.other.length;
        let selected=0,chart;
        const at=t=>zoneTime(t,x.zone);
        const comparison=()=>{
            if(!x.baseline)return "";
            const tally=(label,slots)=>{
                const met=slots.filter(s=>s.actual),agree=met.filter(s=>s.actual.action===s.action);
                return tr([label,slots.length+" / "+x.budget,met.length,agree.length,ratio(agree.length,slots.length),ratio(agree.length,actual)]);
            };
            return card("同一候选上限下的表现",table(["方法","使用额度","窗口内有单","有单且同向","同向 / 候选","同向 / 当天订单"],
                tally("历史近邻",picks)+tally("固定时点 · 15m 中点",x.baseline))+
                `<p>每 ${24/x.budget} 小时最多一次。固定时点在每段开始判断，近邻可不出手。单日不足以判断方法优劣。</p>
                <details class="lab-info"><summary>封存信息与固定时点</summary>
                    <p>${esc(x.model)} · ${esc(at(x.started))} 封存 · 此前练过 ${x.repeats} 次 · 回放 ${x.moves} 步 · 其中快进 ${x.jumps} 步。记录回放轨迹不等于确认注意到信号。</p>
                    ${table(["基线时点","基线方向","实际挂单"],x.baseline.map(s=>tr([at(s.time),actionBadge(s.action),s.actual?actionBadge(s.actual.action):"—"])).join(""))}</details>`);
        };
        render("跟练对照",`${symbol(x.inst)}  ·  ${x.day}  ·  ${x.zone}  ·  ${x.n} 笔参考  ·  ${x.labels} 条历史反馈`,()=>
            stats(stat("候选",picks.length,"上限 "+(x.budget||6)+" 个时段"),stat("遇到挂单",covered.length+" / "+picks.length,"同一 15 分钟窗口"),
                stat("有单且同向",matched.length+" / "+covered.length,"不代表盈利"),stat("其余实际挂单",x.other.length+" / "+actual,"含同窗后续订单"))+
            (x.repeats||x.priorOrders?.length?`<div class="lab-warning">${x.repeats?"该日已练过 "+x.repeats+" 轮。":""}${x.priorOrders?.length?"本轮开始前已有 "+x.priorOrders.length+" 笔当日挂单。":""}按历史复查解读，和首次观察分开。</div>`:"")+
            `<div class="lab-work">
                <div class="stack"><div id="feedback-chart"></div><div id="slotFacts"></div></div>
                <div class="card stack"><h2>回看每个时点</h2><div id="slotList"></div>
                <div id="feedbackForm">${field("实际关注情况",select("feedbackAction",["未标注",...actionsList],"未标注","实际关注情况"))}
                ${field("补充原因",textArea("feedbackNote","","当时还需要什么条件？",2))}
                ${busy("保存反馈",async ok=>{
                    if(val("feedbackAction")==="未标注")throw Error("请选择实际关注情况。");
                    const data=await request("feedback",{...idOf(x),index:selected,action:val("feedbackAction"),reason:val("feedbackNote")});
                    if(!ok())return;Object.assign(x,data);persist(x);mark(false);paint(selected);toast("反馈已保留，下一轮会使用已知选择。");
                })}</div></div>
            </div>`+
            comparison()+card("候选之外的订单",x.other.length?table(["挂单时间","方向","原单"],x.other.map(r=>tr([at(r.time),actionBadge(r.action),orderBtn(r.order)])).join("")):empty("没有其余挂单。"),
                busy("重新核对订单",async ok=>{
                    if(state.dirty&&!confirm("还未保存的输入会丢失。继续重新核对？"))return;
                    const next=await request("reconcile",idOf(x));if(ok())open(next);
                },"","sync"))+
            (x.observations.length?card("你在回放里记下的决定",table(["时间","选择","依据"],x.observations.map(o=>tr([at(o.time),actionBadge(o.action),`<div class="lab-wrap">${esc(o.reason)}</div>`])).join(""))):"")+
            explain("候选、对照与订单如何匹配","从候选起的 15 分钟内只配对第一张同合约挂单，其他订单全部列出。固定对照时刻不计为模型候选。没有挂单无法判断用户有无看到，明确等待或放弃才用于减少类似提示。核对订单不会重算原模型。")+
            reflection(x),()=>back(guarded(home),"训练记录"));
        let edited=false;
        function mark(modified){
            edited=modified;state.dirty=modified||val("labHypothesis")!==x.reflection;
        }
        function paint(i){
            if(edited&&!confirm("切换时点将放弃尚未保存的反馈。继续？"))return;
            selected=i;mark(false);
            const slot=x.slots[i];
            const bars=x.bars.filter(b=>b[0]<slot.time);
            if(chart)chart.update({bars});else chart=chartAt("#feedback-chart",{bars,local:at});
            $("#slotList").innerHTML=x.slots.map((s,j)=>
                `<button type="button" class="${i===j?"current":""}" data-slot="${j}"><b>${at(s.time).slice(-5)}</b>${actionText(s.control?"对照":s.action)}
                ${actionText(s.answer?.action||s.actual?.action)}</button>`).join("");
            $("#slotList").querySelectorAll("button").forEach((b,j)=>b.onclick=()=>paint(j));
            $("#feedbackAction").value=slot.answer?.action||slot.actual?.action||"未标注";
            $("#feedbackNote").value=slot.answer?.reason||"";
            $("#slotFacts").innerHTML=card(at(slot.time),grid("stack",
                slot.control?"普通对照时刻，不计入候选。":`模型 ${actionBadge(slot.action)}　近邻 ${Math.max(slot.votes,slot.k-slot.votes)}/${slot.k} 同向　·　${slot.passed}/${slot.labeled} 条近似反馈选择等待或放弃`,
                slot.plan?grid("stack",`<div class="suggested-plan">${line("模拟方式",esc(slot.plan.method))}${line("挂单参考价",marketPrice(slot.plan.entry))}${line("止损 / 止盈",metricText(-slot.plan.stop,marketPrice(slot.plan.stop))+" / "+metricText(+slot.plan.target,marketPrice(slot.plan.target)))}${line("计划盈亏比",fmt(+slot.plan.rr)+" R")}</div>`,
                    small("取 "+slot.plan.n+" 笔同向同方式的相对价差、止损幅度和目标中位数。仅供历史对照，未假设实际成交。")):"",
                slot.actual?`实际 ${actionBadge(slot.actual.action)} ${esc(at(slot.actual.time))} ${orderBtn(slot.actual.order)} ${small(slot.actual.historical?"启动前已有":"启动后录入")}`:small("没有匹配挂单，意图未知。"),
                slot.answer?small("记录来源 · "+(slot.answer.source||"回忆补录")+" · "+slot.answer.action):"",
                slot.neighbors?grid("row",small("相似来源"),...slot.neighbors.map(id=>orderBtn(id))):""));
        }
        $("#feedbackForm").oninput=()=>mark(true);paint(0);
    }
    return {home,open};
};
