"use strict";
// Each host owns its Vue instance. The rest of the workspace can continue reading .value.
const LabPickers = (() => {
    const {h, ref, computed, nextTick, render, onBeforeUnmount} = Vue;
    const {parseDate, parseTime, shift, cells, pad} = LabDates;
    let dismiss = null, serial = 0;
    const button = (name, onClick, props={}) => h("button",{type:"button",onClick,...props},name);
    const hint = (name, fn, props={}) => button(name,fn,{class:"flat",...props});

    function popup(host) {
        const opened=ref(false), box=ref(), trigger=ref();
        const id="menu-"+(++serial);
        let listeners;
        function place(){
            const el=box.value;
            if(!el?.isConnected || !opened.value)return;
            const r=host.getBoundingClientRect();
            const margin=10, below=innerHeight-r.bottom-margin-5, above=r.top-margin-5;
            el.style.minWidth=Math.min(innerWidth-2*margin,Math.max(180,r.width))+"px";
            el.style.maxHeight=(innerHeight-2*margin)+"px";
            const height=el.offsetHeight;
            const y=height<=below?r.bottom+5:height<=above?r.top-height-5:
                Math.max(margin,Math.min(r.bottom+5,innerHeight-height-margin));
            el.style.top=y+"px";
            el.style.left=Math.max(margin,Math.min(r.left,innerWidth-el.offsetWidth-margin))+"px";
        }
        function close(focus=false){
            if(!opened.value)return;
            listeners.abort();
            if(dismiss===close)dismiss=null;
            opened.value=false;
            if(box.value?.matches(":popover-open"))box.value.hidePopover();
            if(focus)trigger.value?.focus({preventScroll:true});
        }
        function open(ready){
            if(opened.value)return;
            dismiss?.();
            dismiss=close;
            opened.value=true;
            listeners=new AbortController();
            const opts={capture:true,signal:listeners.signal};
            function outside(e){if(!host.contains(e.target))close();}
            document.addEventListener("pointerdown",outside,opts);
            document.addEventListener("focusin",outside,opts);
            document.addEventListener("keydown",e=>{
                if(e.key==="Escape"&&!e.isComposing){e.preventDefault();e.stopPropagation();close(true);}
            },opts);
            document.addEventListener("scroll",e=>{
                if(!host.contains(e.target))close();
            },opts);
            host.closest("dialog")?.addEventListener("close",()=>close(),opts);
            window.addEventListener("resize",place,opts);
            nextTick(()=>{
                if(!opened.value||!host.isConnected||!box.value)return;
                box.value.showPopover();
                place();
                ready?.();
            });
        }
        onBeforeUnmount(()=>close());
        function menu(content,props={}){
            return opened.value?h("div",{class:"tl-pop",popover:"manual",id,ref:box,...props},content):null;
        }
        return {opened,box,trigger,id,open,close,place,menu};
    }
    function choice(host){
        const p=popup(host), options=JSON.parse(host.dataset.items), free=host.hasAttribute("data-free");
        const title=host.dataset.title, search=ref(""), index=ref(-1), text=ref(host.dataset.value||"");
        const results=computed(()=>options.filter(([,label])=>label.toLowerCase().includes(search.value.trim().toLowerCase())));
        const searchable=!free&&options.length>7;
        const displayed=computed(()=>options.find(([v])=>v===text.value)?.[1]??text.value);
        host.read=()=>text.value;
        host.write=v=>{text.value=String(v);};
        function reveal(){
            const list=p.box.value?.querySelector(".tl-list"), opt=list?.children[index.value];
            if(!opt)return;
            const r=opt.getBoundingClientRect(),parent=list.getBoundingClientRect();
            if(r.bottom>parent.bottom)list.scrollTop+=r.bottom-parent.bottom;
            if(r.top<parent.top)list.scrollTop-=parent.top-r.top;
        }
        function show(){
            search.value="";
            index.value=free?-1:options.findIndex(([v])=>v===text.value);
            p.open(()=>{
                if(searchable)p.box.value.querySelector("input").focus({preventScroll:true});
                reveal();
            });
        }
        function choose(i){
            if(!results.value[i])return;
            text.value=results.value[i][0];
            p.close(true);
            host.dispatchEvent(new Event("change",{bubbles:true}));
        }
        function keys(e){
            if(e.isComposing)return;
            if(e.key==="Tab"){p.close(true);return;}
            if(e.key==="ArrowDown"||e.key==="ArrowUp"){
                e.preventDefault();
                if(!p.opened.value){show();return;}
                const n=results.value.length;
                index.value=n?(index.value<0?(e.key==="ArrowUp"?n-1:0):(index.value+n+(e.key==="ArrowUp"?-1:1))%n):-1;
                reveal();
            }else if(e.key==="Enter"&&p.opened.value){
                e.preventDefault();
                if(index.value>=0)choose(index.value);
                else if(free)p.close();
                if(!free)e.stopPropagation();
            }
        }
        function filter(value){
            search.value=value;
            index.value=free?-1:0;
            nextTick(()=>{if(p.box.value){p.box.value.querySelector(".tl-list").scrollTop=0;p.place();}});
        }
        return ()=>{
            const attrs={ref:p.trigger,"aria-label":title,"aria-expanded":p.opened.value,
                "aria-controls":p.opened.value?p.id:undefined,"aria-haspopup":"listbox",onKeydown:keys};
            const input=free?h("input",{...attrs,role:"combobox",autocomplete:"off",placeholder:host.dataset.placeholder,
                value:text.value,onClick:show,onInput:e=>{
                    text.value=e.target.value;if(!p.opened.value)show();filter(text.value);
                }}):button([h("span",displayed.value),h("i")],()=>p.opened.value?p.close():show(),
                    {...attrs,class:"tl-select",title:displayed.value});
            return [input,p.menu([
                searchable?h("input",{placeholder:"搜索选项",autocomplete:"off","aria-label":"搜索"+title,
                    value:search.value,onInput:e=>filter(e.target.value),onKeydown:keys}):null,
                h("div",{class:"tl-list",role:"listbox","aria-label":title},results.value.length?
                    results.value.map(([v,label],i)=>button([h("span",label),v===text.value?"✓":""],()=>choose(i),
                        {key:v,role:"option",tabindex:-1,"aria-selected":v===text.value,class:i===index.value?"cursor":""})):
                    h("small",free?"可直接输入新内容":"没有匹配项"))
            ])];
        };
    }

    function calendar(host){
        const p=popup(host), timed=host.hasAttribute("data-time"), title=host.dataset.title;
        const initial=host.dataset.value||"", date=ref(initial.slice(0,10)), clock=ref(initial.slice(11,19));
        const cursor=ref(""), year=ref(""), clockEl=ref(), bad=ref(false);
        const clockMode=ref(false), seconds=ref(false);
        const day=()=>parseDate(date.value), time=()=>parseTime(clock.value);
        const seed=()=>host.context?.()||{};
        const valid=()=>!date.value.trim()&&!clock.value.trim()||!!day()&&(!timed||!!time());
        host.read=()=>day()?day()+(timed&&time()?"T"+time():""):"";
        host.write=value=>{
            date.value=value.slice(0,10);clock.value=value.slice(11,19);bad.value=false;
        };
        host.check=()=>{
            bad.value=!valid();
            if(bad.value)(!day()?p.trigger.value:clockEl.value).focus();
            return !bad.value;
        };
        const label=()=>title+(timed?"日期":"");
        function move(to){
            if(!to)return;
            cursor.value=to;year.value=to.slice(0,4);
        }
        function switchMode(isTime,keepFocus=false){
            clockMode.value=isTime;
            seconds.value=false;
            const focus=()=>{
                p.place();
                if(!keepFocus)p.box.value?.querySelector(isTime?".tl-hours .marked":".tl-day.current")?.focus({preventScroll:true});
            };
            if(p.opened.value)nextTick(focus);
            else p.open(focus);
        }
        function show(e){
            const keepFocus=e?.target===p.trigger.value;
            if(p.opened.value&&!clockMode.value){if(!keepFocus)p.close();return;}
            const context=seed();
            move(day()||context.base?.slice(0,10)||context.recent||context.today);
            switchMode(false,keepFocus);
        }
        function pick(value){
            date.value=value;bad.value=false;
            if(!timed){p.close(true);return;}
            if(!clock.value)clock.value=seed().base?.slice(11,19)||"00:00:00";
            switchMode(true);
        }
        function clear(){
            host.write("");p.close(true);
        }
        function changeYear(){
            const y=Number(year.value);
            if(Number.isInteger(y)&&y>=1&&y<=9999)move(shift(cursor.value,(y-Number(cursor.value.slice(0,4)))*12));
            else year.value=cursor.value.slice(0,4);
        }
        function keys(e){
            if(e.target.tagName==="INPUT")return;
            const days={ArrowLeft:-1,ArrowRight:1,ArrowDown:7,ArrowUp:-7};
            if(e.key in days)move(shift(cursor.value,0,days[e.key]));
            else if(["PageUp","PageDown"].includes(e.key))move(shift(cursor.value,(e.key==="PageUp"?-1:1)*(e.shiftKey?12:1)));
            else return;
            e.preventDefault();nextTick(()=>p.box.value?.querySelector(".current")?.focus({preventScroll:true}));
        }
        let delta=0, last=0;
        function wheel(e){
            if(e.ctrlKey||!e.deltaY)return;
            e.preventDefault();e.stopPropagation();
            if(e.timeStamp-last>200||delta*e.deltaY<0)delta=0;
            delta+=e.deltaY*(e.deltaMode===1?40:e.deltaMode===2?120:1);
            last=e.timeStamp;
            if(Math.abs(delta)>=65){
                move(shift(cursor.value,Math.sign(delta)*(e.shiftKey?12:1)));
                delta=0;
            }
        }
        function calendarGrid(){
            const c=cursor.value, context=seed(), m=Number(c.slice(5,7));
            function turn(n){return ()=>move(shift(c,n));}
            const shortcuts=[["今天",context.today],["最近订单",context.recent],[context.baseLabel,context.base?.slice(0,10)]];
            return p.menu([
                h("div",{class:"tl-head"},[
                    hint("«",turn(-12),{title:"上一年"}),hint("‹",turn(-1),{title:"上个月"}),
                    h("input",{value:year.value,maxlength:4,inputmode:"numeric","aria-label":"年份",
                        onFocus:e=>e.target.select(),onInput:e=>{year.value=e.target.value;},
                        onBlur:changeYear,onKeydown:e=>{if(e.key==="Enter"){e.preventDefault();changeYear();}}}),
                    "年 "+m+" 月",hint("›",turn(1),{title:"下个月"}),hint("»",turn(12),{title:"下一年"})
                ]),
                h("div",{class:"tl-months"},Array.from({length:12},(_,i)=>button(String(i+1),turn(i+1-m),
                    {class:i+1===m?"marked":""}))),
                h("div",{class:"tl-days"},[
                    ...Array.from("一二三四五六日",w=>h("small",w)),
                    ...cells(c).map(v=>v?button(String(+v.slice(-2)),()=>pick(v),{
                        key:v,title:v,"aria-label":v,tabindex:v===c?0:-1,
                        class:["tl-day",{outside:v.slice(5,7)!==c.slice(5,7),current:v===c,marked:v===day(),traded:context.dates?.has(v)}]
                    }):h("span"))
                ]),
                h("div",{class:"tl-foot"},[...shortcuts.filter(([,v])=>v).map(([k,v])=>hint(k,()=>pick(v),{title:v})),hint("清空",clear)]),
                h("small","圆点为有记录日期 · 滚轮翻月 · Shift + 滚轮翻年")
            ],{class:"tl-pop tl-calendar",role:"dialog","aria-label":label(),onWheel:wheel,onKeydown:keys});
        }
        function showClock(e){
            const keepFocus=e?.target===clockEl.value;
            if(clockMode.value&&p.opened.value){if(!keepFocus)p.close();return;}
            switchMode(true,keepFocus);
        }
        function clockGrid(){
            const context=seed();
            const current=time()||context.base?.slice(11,19)||"00:00:00";
            const parts=current.split(":");
            const names=["时","分","秒"];
            function setUnit(i,n){
                if(!date.value.trim())date.value=context.base?.slice(0,10)||context.recent||context.today;
                const next=parts.slice();
                next[i]=pad(n);clock.value=next.join(":");bad.value=false;
            }
            function numbers(i){
                return h("div",{class:i===0?"tl-hours":"tl-minutes"},Array.from({length:i===0?24:60},(_,n)=>
                    button(pad(n),()=>setUnit(i,n),{
                        class:{marked:n===+parts[i],major:i>0&&n%5===0},
                        "aria-label":pad(n)+names[i],"aria-pressed":n===+parts[i]
                    })));
            }
            function done(){
                if(!clock.value)clock.value=current;
                if(!date.value.trim())date.value=context.base?.slice(0,10)||context.recent||context.today;
                if(host.check())p.close(true);
            }
            return p.menu([
                h("div",{class:"tl-head"},[hint("‹ "+(day()||"选择日期"),show),
                    h("strong",current),hint("清空",clear)]),
                h("small","小时 · 24 小时制"),numbers(0),
                h("div",{class:"tl-head"},[
                    h("small",seconds.value?"秒":"分钟"),
                    hint(seconds.value?"返回分钟":"选择秒数",()=>{seconds.value=!seconds.value;})
                ]),
                numbers(seconds.value?2:1),
                h("div",{class:"tl-foot"},[
                    hint("整点",()=>{setUnit(0,+parts[0]);clock.value=parts[0]+":00:00";}),
                    hint("秒归零",()=>setUnit(2,0)),button("确定",done,{class:"primary"})
                ])
            ],{class:"tl-pop tl-clock",role:"dialog","aria-label":title+"时分秒"});
        }
        function keyboard(e){
            if(e.key==="ArrowDown"){e.preventDefault();if(e.target===p.trigger.value)show();else showClock();}
            if(e.key==="Enter"&&!e.isComposing){e.preventDefault();p.close();e.target.blur();}
        }
        return ()=>[
            h("div",{class:["tl-stamp",{invalid:bad.value}]},[
                h("input",{ref:p.trigger,value:date.value,placeholder:"YYYY-MM-DD",autocomplete:"off","aria-label":label(),
                    onClick:show,onKeydown:keyboard,onInput:e=>{
                        const pair=e.target.value.trim().split(/[T\s]+/);
                        if(timed&&pair.length===2&&parseDate(pair[0])&&parseTime(pair[1])){
                            date.value=parseDate(pair[0]);clock.value=parseTime(pair[1]);
                        }else date.value=e.target.value;
                        bad.value=false;
                    },onBlur:()=>{if(day())date.value=day();}}),
                button("▦",show,{title:"选择"+label(),"aria-label":"选择"+label(),"aria-expanded":p.opened.value}),
                timed?h("input",{ref:clockEl,value:clock.value,class:"tl-time",placeholder:"HH:mm:ss",autocomplete:"off",
                    "aria-label":title+"时分秒",onClick:showClock,onFocus:e=>e.target.select(),onKeydown:keyboard,
                    onInput:e=>{clock.value=e.target.value;bad.value=false;},onBlur:()=>{if(time())clock.value=time();}}):null,
                timed?button("◷",showClock,{title:"选择时分秒","aria-label":"选择"+title+"时分秒","aria-expanded":p.opened.value&&clockMode.value}):null,
                hint("×",clear,{title:"清空"+title,"aria-label":"清空"+title})
            ]),
            bad.value?h("small",{class:"notice"},timed?"请输入完整日期和时间，或清空":"请输入有效日期"):null,
            p.opened.value?(clockMode.value?clockGrid():calendarGrid()):null
        ];
    }

    function register(name, setup){
        customElements.define(name,class extends HTMLElement{
            connectedCallback(){
                render(h({setup:()=>setup(this)}),this);
            }
            disconnectedCallback(){render(null,this);}
            get value(){return this.read();}
            set value(v){this.write(v);}
            checkValidity(){return this.check?.()??true;}
        });
    }
    register("tl-choice",choice);
    register("tl-date",calendar);
    return {close:()=>dismiss?.()};
})();
