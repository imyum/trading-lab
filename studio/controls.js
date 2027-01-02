"use strict";

function createControls({act,esc,uniq}) {
    const icons={
        entry:"M4 5v4m0 7v4M2 9h4v7H2zM11 2v3m0 5v2M9 5h4v5H9zM18 4v3M20 15a5 5 0 1 1-10 0 5 5 0 0 1 10 0M19 19l3 3",
        ladder:"M2 19h5v-5h5V9h5V4h5M3 11l8-8M5 3h6v6",
        training:"M12 2a10 10 0 1 0 10 10M12 7a5 5 0 1 0 5 5M12 12l8-8m-4-1v5h5",
        portrait:"M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a8 7 0 0 1 16 0M18 12l2 2 3-4",
        strategies:"M4 3v15a2 2 0 0 0 2 2h15M8 15l4-5 4 2 5-8m-5 0h5v5",
        home:"M3 3h7v7H3z M14 3h7v4h-7z M3 14h7v7H3z M14 11h7v10h-7z",
        contracts:"M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10",
        market:"M5 2v5m0 9v6M2 7h6v9H2zM16 2v3m0 10v7M13 5h6v10h-6z",
        compare:"M3 19V9h4v10z M10 19V3h4v16z M17 19v-6h4v6z",
        behavior:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 6v6l4 2",
        risk:"M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6",
        lab:"M8 3h8m-6 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8",
        calendar:"M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 14h1m5 0h1m-7 3h1",
        diary:"M5 3h13a2 2 0 0 1 2 2v16H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3M3 18q0-3 3-3h14M8 8h7M8 11h4",
        gallery:"M3 4h18v16H3z M3 17l6-6 4 4 3-3 5 5M16 8h.2",
        wallet:"M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h16V8h-1M21 12h-5v4h5",
        orders:"M5 3h14v18H5zM9 8h6M9 12h6M9 16h4",
        filter:"M2 5h20l-8 9v5l-4 2v-7z",plus:"M12 4v16M4 12h16",close:"M5 5l14 14M5 19 19 5",
        settings:"M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z",
        check:"M4 12l5 5L20 6", up:"m6 15 6-6 6 6", down:"m6 9 6 6 6-6",
        grip:"M9 5h.25M15 5h.25M9 12h.25M15 12h.25M9 19h.25M15 19h.25",
        theme:"M20 14a9 9 0 0 1-10-11A9.4 9.4 0 1 0 20 14z",sync:"M4 10a8 8 0 0 1 14-3l2 3m0-6v6h-6M20 14a8 8 0 0 1-14 3l-2-3m0 6v-6h6",
        arrow:"M5 12h14m-6-6 6 6-6 6",play:"M6 4v16l14-8z"
    };
    const icon=k=>k==="homepage" ? '<img class="icon" src="brand.svg" alt="" draggable="false">' :
        '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>';
    const btn=(s,fn,cls="",i="",pressed)=>'<button type="button" class="'+cls+'" '+(pressed==null?"":'aria-pressed="'+pressed+'" ')+act(fn)+'>'+(i?icon(i):"")+s+'</button>';
    const segments=(options,value,fn)=>'<div class="segments" role="group">'+options.map(v=>btn(esc(v),()=>fn(v),v===value?"active":"","",v===value)).join("")+'</div>';
    function choiceField(id,items,value,title,free=false,placeholder=""){
        return '<tl-choice id="'+id+'" data-items="'+esc(JSON.stringify(items))+'" data-value="'+esc(value)+
            '" data-title="'+esc(title)+'" data-placeholder="'+esc(placeholder)+'" '+(free?"data-free":"")+'></tl-choice>';
    }
    function sel(id,options,value="",blank=null){
        const items=options.map(v=>[v,v]);
        if(blank!=null)items.unshift(["",blank]);
        const title=({pickA:"对照组 A",pickB:"对照组 B",month:"月份"})[id]||"选择";
        return choiceField(id,items,items.some(([v])=>v===value)?value:items[0]?.[0]||"",title);
    }
    const suggest=(id,options,value,title,placeholder="")=>choiceField(id,uniq(options).map(v=>[v,v]),value,title,true,placeholder);
    const field=(label,input)=>input.startsWith("<tl-")?
        '<div class="tl-field">'+esc(label)+input.replace('data-title="选择"','data-title="'+esc(label)+'"')+'</div>':
        '<label>'+label+input+'</label>';
    function dateField(id,label,value="",timed=false){
        return field(label,'<tl-date id="'+id+'" data-title="'+label+'" data-value="'+esc(value)+'" '+(timed?'data-time':'')+'></tl-date>');
    }
    const inp=(id,v="",type="text",attr="")=>'<input id="'+id+'" type="'+type+'" value="'+esc(v)+'" '+attr+'>';
    const area=(id,v="",rows=3)=>'<textarea rows="'+rows+'" id="'+id+'">'+esc(v)+'</textarea>';
    function pageHeading(title, description, actions) {
        document.querySelector("main > header").innerHTML =
            '<div class="page-heading"><h1>'+esc(title)+'</h1>'+
            (description?'<small>'+esc(description)+'</small>':"")+
            '</div><div class="row page-actions">'+actions+'</div>';
    }
    return {icon,btn,segments,choiceField,sel,suggest,field,dateField,inp,area,pageHeading};
}
