"use strict";

// Measure slots once, before the cards start moving. A preview changes only
// grid placement, never the order of the saved layout or of the DOM nodes.
function launcherDragLayer(grid, source, start, layout, section, key) {
    const menu = section==="tools";
    const cards = new Map([...grid.children].map(card=>[card.dataset.tool || card.dataset.metric,card]));
    const layer = document.createElement("div");
    layer.className = "launch-drag";
    layer.setAttribute("aria-hidden","true");
    layer.innerHTML = '<div class="drag-actions">'+
        '<span data-drop="delete">Delete</span><span data-drop="cancel">Cancel</span></div>';
    grid.append(layer);
    const actions = layer.querySelectorAll("[data-drop]");
    const band = layer.firstElementChild.getBoundingClientRect();
    const title = $("#titlebar").getBoundingClientRect().bottom;
    const top = menu ? title : band.bottom, bottom = menu ? band.top : innerHeight;
    // Don't remove a card on a small sideways move if it started under the band.
    let armed = start.clientY>=top && start.clientY<bottom;
    const base = grid.getBoundingClientRect(), box = source.getBoundingClientRect();
    const original = layoutRows(layout,section);
    const sourceRow = original.findIndex(row=>row.includes(key));
    const sourceIndex = original[sourceRow].indexOf(key);
    const rows = original.map(ids=>{
        const cells = ids.map(id=>cards.get(id).getBoundingClientRect());
        return {top:cells[0].top-base.top,bottom:cells[0].bottom-base.top,cells};
    });
    const ghost = source.cloneNode(true);
    ghost.removeAttribute("data-tool");
    ghost.removeAttribute("data-metric");
    ghost.removeAttribute("title");
    ghost.inert = true;
    ghost.classList.add("drag-copy");
    ghost.style.width = box.width+"px";
    ghost.style.height = box.height+"px";
    layer.append(ghost);
    source.classList.add("drag-source");
    const outline = document.createElement("div");
    outline.className = "row-drop";
    const animate = matchMedia("(prefers-reduced-motion:no-preference)").matches;
    const motions = new Map();
    let preview, timer, expanded, displaced;

    function place(target) {
        const next = typeof target==="object" ? moveLayoutCard(layout,section,key,target) : layout;
        const before = new Map();
        if (animate) for (const card of cards.values()) {
            before.set(card,[card.offsetLeft,card.offsetTop]);
        }
        layoutRows(next,section).forEach((row,i)=>row.forEach((id,j)=>{
            const card = cards.get(id);
            card.style.gridRowStart = i+1;
            card.style.gridColumnStart = j+1;
        }));
        expanded = null;
        outline.remove();
        if (target?.newRow) {
            const y = source.offsetTop, height = source.offsetHeight;
            outline.style.top = y+"px";
            outline.style.height = height+"px";
            layer.append(outline);
            expanded = {target,top:y-16,bottom:y+height+6};
        }
        for (const [card,[left,top]] of before) {
            const dx = left-card.offsetLeft, dy = top-card.offsetTop;
            if (card===source || (!dx && !dy)) continue;
            motions.get(card)?.cancel();
            motions.set(card,card.animate([{translate:dx+"px "+dy+"px"},{translate:"0 0"}],
                {duration:140,easing:"ease-out"}));
        }
    }
    function hitTest(x,y) {
        if (x<band.left || x>=band.right || y<title || y>=innerHeight) return;
        if (y<top || y>=bottom) {
            if (armed) return x<band.width/2 ? "delete" : "cancel";
            return;
        }
        armed = true;
        const area = grid.getBoundingClientRect();
        if (x<area.left || x>area.right || y<area.top) return;
        y -= area.top;
        if (expanded) {
            if (y>=expanded.top && y<=expanded.bottom) return expanded.target;
            // The next row is now one pitch lower. Keep a direct hit on it
            // stable while the temporary row folds away and through mouseup.
            const next = rows[expanded.target.row];
            if (next && y>expanded.bottom && y<=area.height && area.height>base.height) {
                displaced = {top:expanded.bottom,bottom:expanded.bottom+next.bottom-next.top+10,
                    center:(next.top+next.bottom)/2};
            }
        }
        if (displaced && y>displaced.top && y<=displaced.bottom) y = displaced.center;
        else displaced = null;
        for (const [row,{bottom,cells}] of rows.entries()) {
            const next = rows[row+1];
            if (menu && y>=bottom-8 && y<=(next ? next.top+8 : bottom+40)) {
                return {row:row+1,newRow:true};
            }
            if (y>bottom) continue;
            // A direct hit refers to the desired cell. If the source is
            // earlier in the same flow, removing it shifts that cell left.
            // Dropping into a gap always uses the original insertion slot.
            let index = cells.findIndex(cell=>x<=cell.right);
            if (index<0) index = cells.length;
            else if (x>=cells[index].left) {
                const shifts = row===sourceRow ? sourceIndex<index : row>sourceRow &&
                    !original.slice(sourceRow+1,row+1).some(ids=>menu && layout.toolBreaks?.includes(ids[0]));
                if (shifts) index++;
            }
            return {row,index};
        }
    }
    function locate(x,y) {
        const scale = menu ? .55 : .7;
        const left = x+box.width*scale+14<band.right ? x+12 : x-box.width*scale-12;
        const above = y+box.height*scale+14>bottom;
        ghost.style.transform = "translate3d("+left+"px,"+(above?y-box.height*scale-12:y+12)+"px,0) scale("+scale+")";
        const target = hitTest(x,y);
        const token = typeof target==="object" ? target.row+":"+(target.newRow?"new":target.index) : target;
        if (preview!==token) {
            preview = token;
            clearTimeout(timer);
            if (!target || typeof target==="string") displaced = null;
            for (const action of actions) action.classList.toggle("is-target",action.dataset.drop===target);
            // Passing quickly through a gap to an existing row must not move
            // that row out from under the pointer. A direct drop still works.
            if (target?.newRow && target.row<rows.length) timer = setTimeout(()=>place(target),90);
            else place(target);
        }
        return target;
    }
    function remove() {
        clearTimeout(timer);
        for (const motion of motions.values()) motion.cancel();
        for (const [id,card] of cards) {
            card.style.gridRowStart = "";
            card.style.gridColumnStart = menu && layout.toolBreaks?.includes(id) ? "1" : "";
        }
        layer.remove();
        source.classList.remove("drag-source");
    }
    return {locate,remove,top,bottom,margin:menu?40:0};
}

function bindLauncherDrag(grid, section, getLayout, drop) {
    const selector = section==="tools" ? "[data-tool]" : "[data-metric]";
    // Pointer capture can produce a click on the original shortcut even on
    // Escape or a drop outside. Keyboard activation has no click count.
    let moved = false, cancel;
    grid.addEventListener("click",event=>{
        if (!moved || !event.detail) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    },true);
    grid.addEventListener("pointerdown",start=>{
        if (!start.isPrimary || start.button!==0 || grid.classList.contains("is-held")) return;
        moved = false;
        const source = start.target.closest(selector);
        const layout = getLayout();
        if (!source || !layout) return;
        const key = source.dataset.metric || source.dataset.tool;
        const id = start.pointerId, controller = new AbortController();
        const opts = {signal:controller.signal};
        let x = start.clientX, y = start.clientY, layer, frame;
        grid.classList.add("is-held");
        source.setPointerCapture(id);

        function track() {
            frame = null;
            layer.locate(x,y);
            if (y<layer.top || y>=layer.bottom) return;
            const area = grid.getBoundingClientRect();
            if (x<area.left || x>area.right) return;
            const dy = y<layer.top+40 && area.top<layer.top ? -12
                : y>layer.bottom-40 && area.bottom+layer.margin>layer.bottom ? 12 : 0;
            if (!dy) return;
            const before = scrollY;
            window.scrollBy(0,dy);
            if (scrollY!==before) frame = requestAnimationFrame(track);
        }
        function move(event) {
            if (event.pointerId!==id) return;
            if (!(event.buttons & 1)) return finish(event);
            x = event.clientX;
            y = event.clientY;
            if (!layer) {
                if (Math.hypot(x-start.clientX,y-start.clientY)<6) return;
                moved = true;
                layer = launcherDragLayer(grid,source,start,layout,section,key);
            }
            if (!frame) track();
        }
        function finish(event) {
            if (event?.pointerId!=null && event.pointerId!==id) return;
            const target = event?.type==="pointerup" && layer?.locate(event.clientX,event.clientY);
            cancel = null;
            controller.abort();
            cancelAnimationFrame(frame);
            layer?.remove();
            grid.classList.remove("is-held");
            if (source.hasPointerCapture(id)) source.releasePointerCapture(id);
            if (target && target!=="cancel") drop(section,key,target);
        }
        cancel = finish;
        window.addEventListener("pointermove",move,opts);
        window.addEventListener("pointerup",finish,opts);
        window.addEventListener("pointercancel",finish,opts);
        source.addEventListener("lostpointercapture",finish,opts);
        window.addEventListener("blur",finish,opts);
        window.addEventListener("resize",finish,opts);
        window.addEventListener("scroll",()=>{ if (layer && !frame) track(); },opts);
        window.addEventListener("keydown",event=>{
            if (event.key==="Enter" || event.key===" ") event.preventDefault();
            if (event.key==="Escape" || event.key==="Tab" || event.ctrlKey) finish(event);
        },{...opts,capture:true});
    });
    return ()=>cancel?.();
}
