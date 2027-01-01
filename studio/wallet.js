"use strict";
// Monetary decisions come from the same Decimal replay for preview and commit.
const cashTypes={opening:"期初",trade:"交易结算",deposit:"模拟充值",withdraw:"模拟出金"};
const tierName=n=>"第 "+String(n).padStart(2,"0")+" 档";
const units=v=>fmt(+v)+" U";
let cashFilter="全部流水";

function walletSummary(){
    const w=db.wallet, next=w.rows[w.tier], lower=w.rows[w.tier-1][2];
    const metric=(label,value)=>'<div><small>'+label+'</small><b>'+value+'</b></div>';
    return '<div class="wallet-summary">'+metric("钱包余额 · USDT",fmt(+w.balance))+
        metric("当前档位",tierName(w.tier))+metric("下一笔风险",units(w.risk))+
        metric("升档线",next?units(next[0]):"已封顶")+metric("降档线",lower?units(lower):"最低档")+
        btn("风险阶梯",ladderDialog,"","settings")+"</div>";
}

function walletTime(e){
    if(!e.time)return e.kind==="opening"?"建账":"期初";
    const time=local(Date.parse(e.time));
    return e.timing==="before"?time.slice(0,10)+" 首笔平仓前":time+(e.timing==="after"?" 平仓后":"");
}
function walletPage(){
    const w=db.wallet,orders=new Map(all.map(x=>[x.id,x]));
    const points=w.entries.map((e,i)=>({y:+e.balance,pnl:e.kind==="trade"?+e.amount:0,label:i?String(i):"期初",
        tip:walletTime(e)+"\n余额  "+units(e.balance)}));
    const choices={"全部流水":null,"交易结算":"trade","充值记录":"deposit","出金记录":"withdraw","期初":"opening"};
    const rows=w.entries.map((e,i)=>({...e,i})).reverse().filter(e=>!choices[cashFilter]||choices[cashFilter]===e.kind);
    const body=rows.map(e=>{
        const x=orders.get(e.id);
        return tr([e.i, walletTime(e),pill(cashTypes[e.kind],e.kind==="trade"?"":"emphasis"),
            e.kind==="trade"?num(+e.amount):e.kind==="opening"?fmt(+e.amount):sign(+e.amount),'<strong>'+fmt(+e.balance)+'</strong>',
            x?'#'+x.serial+'　'+esc(x.symbol)+' ↗':esc(e.note||"—")],x?()=>detail(x,[x]):undefined);
    }).join("");
    return walletSummary()+card("余额曲线",chart([{name:"余额",a:points}],
        {width:1060,height:258,wallet:true}),'<small>期初 '+units(w.initial)+' · 按流水顺序</small>')+
        card("钱包流水　<small>"+rows.length+" 条</small>",body?table(["序号","时间","类型","变动 (U)","余额 (U)","订单 / 备注"],body):empty("暂无对应流水"),
            segments(Object.keys(choices),cashFilter,v=>{cashFilter=v;draw();}));
}

function transferDialog(kind){
    const last=db.wallet.entries.findLast(e=>e.kind==="trade");
    modal(cashTypes[kind],()=>grid("stack",
        row("<h3>当前余额　"+units(db.wallet.balance)+"</h3>",pill("仅本地模拟","emphasis")),
        line("回测归属",last?walletTime(last)+" 平仓后":"期初 · 首笔平仓前"),
        field("金额 (USDT)",inp("amount","","text",'inputmode="decimal" placeholder="输入正金额"')),
        field("备注（可选）",inp("cashNote","","text",'maxlength="300"'))),{
        className:"small-dialog",
        footer:()=>cancelDialog()+btn("预览变动",ev=>previewChange(ev,{kind,amount:val("amount"),note:val("cashNote")}),"primary")
    });
    $("#amount").focus();
}

function ladderDialog(){
    const w=db.wallet;
    const cell=(i,j,v)=>inp("step-"+i+"-"+j,v,"text",'inputmode="decimal" aria-label="第 '+(i+1)+' 档'+["入档净值","风险","降档线"][j]+'"');
    const rows=w.rows.map(([entry,risk,down],i)=>tr([
        pill(String(i+1).padStart(2,"0"),i+1===w.tier?"emphasis":""),cell(i,0,entry),cell(i,1,risk),
        '<span id="up-'+i+'">'+esc(w.rows[i+1]?.[0]||"封顶")+'</span>',i?cell(i,2,down):"—",
        '<span id="need-'+i+'"></span>'
    ])).join("");
    modal("风险阶梯 · V"+w.version,()=>grid("stack",
        grid("duo",field("初始余额 (USDT)",inp("initial",w.initial,"text",w.locked?"readonly":"")),
            '<p>'+(w.locked?"初始余额已永久锁定。":"首笔订单或资金流水保存后，初始余额永久锁定。")+
            '新阶梯仅对新订单生效，已挂订单保留原风险。</p>'),
        '<div class="ladder">'+table(["档位","入档净值","单笔风险","升档线","降档线","升档需赚"],rows)+'</div>'),{
        footer:()=>'<small>升档线为下一档入档净值 · 单笔风险 5–200 U</small>'+
            cancelDialog()+btn("预览设置",ev=>previewChange(ev,{
                kind:"rules",initial:val("initial"),rows:w.rows.map((_,i)=>[0,1,2].map(j=>!i&&j===2?null:val("step-"+i+"-"+j)))
            }),"primary")
    });
    function update(){
        for(let i=0;i<w.rows.length-1;i++){
            const up=val("step-"+(i+1)+"-0");
            $("#up-"+i).textContent=up;
            const need=(+up-Number(val("step-"+i+"-0")))/Number(val("step-"+i+"-1"));
            $("#need-"+i).textContent=Number.isFinite(need)&&need>0?fmt(need,1)+" R":"—";
        }
    }
    $(".ladder").oninput=update;
    update();
    $(".ladder .scroll").scrollTop=Math.max(0,(w.tier-3)*50);
}

async function previewChange(ev,body){
    const button=ev.target.closest("button"),w=db.wallet;
    body.revision=w.revision;
    button.disabled=true;
    try{
        const after=await api("wallet-preview",body);
        if(!button.isConnected||!panel.open)return;
        const label=cashTypes[body.kind]||"保存设置";
        let saving=false;
        renderDialog(zoom,label+(body.amount?"　"+body.amount+" U":""),()=>grid("stack confirm-wallet",
            line("余额",units(w.balance)+" → "+units(after.balance)),
            line("档位",tierName(w.tier)+" → "+tierName(after.tier)),
            line("下一笔风险",units(w.risk)+" → "+units(after.risk)),
            body.kind==="rules"?line("规则版本","V"+w.version+" → V"+after.version):'<p>'+esc(body.note)+'</p>'),{
            className:"small-dialog",
            canClose:()=>!saving,
            footer:()=>btn("返回修改",()=>zoom.close(),"flat")+btn("确认"+label,async()=>{
                if(saving)return;
                saving=true;
                const controls=zoom.querySelectorAll("button");
                controls.forEach(b=>b.disabled=true);
                try{
                    await api("wallet",body);
                    cashFilter="全部流水";
                    // Keep both layers locked until the refreshed balance is visible.
                    // Once committed, never offer a second confirmation on a failed refresh.
                    let message="已"+label;
                    try{await load();}
                    catch(error){message="钱包变更已保存，刷新失败。"+error.message;}
                    finally{zoom.close();panel.close();}
                    toast(message);
                }finally{saving=false;controls.forEach(b=>b.disabled=false);}
            },"primary")
        });
        zoom.onclose=()=>{
            if(zoom.open)return;
            actions.zoom.clear();zoom.replaceChildren();zoom.onclose=zoom.oncancel=null;
            if(panel.open)button.focus();
        };
    }finally{button.disabled=false;}
}
