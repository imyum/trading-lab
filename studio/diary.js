"use strict";
const DiaryUI=(()=>{
    const types=["image/png","image/jpeg","image/webp","image/gif","image/bmp"];
    const labels={header:"小标题",bold:"加粗",italic:"斜体",underline:"下划线",strike:"删除线",
        blockquote:"引用",ordered:"编号列表",bullet:"项目符号",center:"居中",right:"右对齐",clean:"清除格式",image:"插入图片"};
    const time=iso=>iso?new Date(Date.parse(iso)+offset).toISOString().slice(0,19).replace("T"," "):"—";
    const blank=()=>({id:crypto.randomUUID(),title:"",body:[{insert:"\n"}]});
    let session=null;

    function mount(){
        pageHeading(nav.diary,"正在读取日记…",`<span id="diary-state" role="status"></span>
            <button id="diary-save" title="Ctrl + S">保存</button>
            <button id="diary-new" class="primary">${icon("plus")}写日记</button>`);
        const summary=$(".page-heading small");
        page.innerHTML=`<div id="diary">
            <section class="diary-shelf" aria-label="日记列表">
                <label class="diary-search">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                        <circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>
                    </svg>
                    <input type="search" id="diary-search" placeholder="搜索标题或正文" aria-label="搜索日记">
                </label>
                <div id="diary-list"></div>
            </section>
            <section class="diary-paper" aria-label="编辑日记">
                <input id="diary-title" placeholder="标题" aria-label="标题" autocomplete="off">
                <div class="diary-meta"><span>创建于 <time id="diary-created"></time></span>
                    <span>最后编辑于 <time id="diary-updated"></time></span></div>
                <div id="diary-body"></div>
                <div class="diary-bottom"><small id="diary-count"></small>
                    <small class="diary-hint">可粘贴截图或拖入图片</small>
                    <button id="diary-trash" class="flat">移到回收站</button></div>
            </section>
            <input id="diary-file" type="file" hidden multiple accept="${types.join(",")}">
        </div>`;
        const root=$("#diary"),title=$("#diary-title"),search=$("#diary-search"),list=$("#diary-list");
        const file=$("#diary-file"),save=$("#diary-save"),state=$("#diary-state"),trash=$("#diary-trash");
        const Delta=Quill.import("delta");
        let current=blank(),items=[],dirty=false,timer,saving,uploading,busy=false,closeState="",selection;
        const editor=new Quill("#diary-body",{
            theme:"snow",placeholder:"写下今天的想法…",
            formats:["bold","italic","underline","strike","header","blockquote","align","list","indent","image"],
            modules:{
                toolbar:{container:[[{header:2},"bold","italic","underline","strike"],
                    ["blockquote",{list:"ordered"},{list:"bullet"}],[{align:"center"},{align:"right"}],
                    ["image"],["clean"]],
                    handlers:{image:()=>{selection=editor.getSelection(true);file.click();}}},
                uploader:{mimetypes:types,handler:insertImages}
            }
        });
        editor.root.setAttribute("aria-label","正文");
        root.querySelector(".ql-toolbar").setAttribute("aria-label","正文格式");
        for(const button of root.querySelectorAll(".ql-toolbar button")){
            const name=labels[button.value]||labels[button.className.slice(3)];
            button.title=name;
            button.setAttribute("aria-label",name);
        }
        // Paste formatted text, but only allow already-local image references.
        editor.clipboard.addMatcher("IMG",node=>{
            const src=node.getAttribute("src")||"";
            return /^diary-image\/[a-f0-9]{64}\.png$/.test(src)?new Delta().insert({image:src}):new Delta();
        });
        function status(text,error=false){
            state.textContent=text;
            state.classList.toggle("notice",error);
        }
        function showTimes(){
            $("#diary-created").textContent=time(current.created_at);
            $("#diary-updated").textContent=time(current.updated_at);
            $("#diary-count").textContent=editor.getText().replace(/\s/g,"").length+" 字　·　"+
                editor.root.querySelectorAll("img").length+" 张图片";
            trash.disabled=!current.revision;
        }
        function showList(){
            const query=search.value.trim().toLowerCase();
            const found=items.filter(x=>!query||(x.title+"\n"+x.text).toLowerCase().includes(query));
            summary.textContent=items.length+" 篇　·　按最后编辑排序　·　"+db.settings.time_zone;
            list.innerHTML=found.map(x=>`<button data-id="${esc(x.id)}" aria-current="${current.id===x.id}">
                <strong>${esc(x.title.trim()||"无标题")}</strong>
                <span>${esc(x.text.trim().replace(/\s+/g," ").slice(0,100)||"暂无正文")}</span>
                <time>${time(x.updated_at).slice(0,16)}</time></button>`).join("")||
                `<p>${query?"没有匹配的日记":"写下第一篇后，它会出现在这里。"}</p>`;
        }
        function changed(){
            const now=new Date().toISOString();
            current.created_at??=now;
            current.updated_at=now;
            dirty=true;
            status("待保存");
            showTimes();
            clearTimeout(timer);
            timer=setTimeout(flush,550);
        }
        title.oninput=changed;
        title.onkeydown=e=>{
            if(e.key==="Enter"&&!e.isComposing){
                e.preventDefault();
                requestAnimationFrame(()=>editor.focus());
            }
        };
        editor.on("text-change",(_,__,source)=>{if(source==="user")changed();});

        async function persist(){
            while(dirty){
                clearTimeout(timer);
                const doc={...current,title:title.value,body:editor.getContents().ops};
                if(!doc.revision&&!doc.title.trim()&&!editor.getText().trim()&&!editor.root.querySelector("img")){
                    dirty=false;
                    current=blank();
                    showTimes();status("");
                    return true;
                }
                status("保存中…");
                dirty=false;
                try{
                    const saved=await api("diary-save",doc);
                    current.revision=saved.revision;
                    current.created_at=saved.created_at;
                    if(!dirty)current.updated_at=saved.updated_at;
                    items=[saved,...items.filter(x=>x.id!==saved.id)].sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
                    showList();showTimes();
                    status("已保存");
                }catch(err){
                    dirty=true;
                    status("保存失败",true);toast(err.message);
                    return false;
                }
            }
            return true;
        }
        async function flush(){
            if(uploading)await uploading;
            if(!saving)saving=persist().finally(()=>{saving=null;});
            return saving;
        }
        save.onclick=()=>flush();
        function shortcut(e){
            if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){
                e.preventDefault();flush();
            }
        }
        function blockOutsideDrop(e){
            if(e.dataTransfer.types.includes("Files"))e.preventDefault();
        }
        document.addEventListener("dragover",blockOutsideDrop);
        document.addEventListener("drop",blockOutsideDrop);
        document.addEventListener("keydown",shortcut);
        function display(doc){
            current={id:doc.id,created_at:doc.created_at,updated_at:doc.updated_at,revision:doc.revision};
            title.value=doc.title;
            editor.setContents(doc.body,"silent");
            editor.history.clear();
            editor.setSelection(0,0,"silent");
            editor.blur();
            editor.root.scrollTop=0;
            showList();showTimes();
            status(doc.revision?"已保存":"");
        }
        async function switchTo(uid,remove=false){
            if(busy||closeState||uid===current.id)return;
            root.inert=busy=true;
            try{
                if(!await flush())return;
                if(remove){
                    await api("diary-trash",current);
                    items=items.filter(x=>x.id!==current.id);
                    display(blank());toast("已移到本地回收站");
                }else if(uid){
                    display(await api("diary/"+uid));
                }else{
                    search.value="";
                    display(blank());
                }
            }catch(err){toast(err.message);}
            finally{root.inert=busy=false;}
            if(!uid&&!current.revision)title.focus();
        }
        list.onclick=e=>{
            const button=e.target.closest("[data-id]");
            if(button)switchTo(button.dataset.id);
        };
        search.oninput=showList;
        $("#diary-new").onclick=()=>switchTo();
        trash.onclick=()=>modal("移到回收站",()=>`<p>将《${esc(title.value||"无标题")}》移出日记列表？文件将保留在本地 diary/trash 目录。</p>`,{
            className:"small-dialog",
            footer:()=>cancelDialog()+btn("移到回收站",()=>{panel.close();switchTo(null,true);},"primary")
        });
        function readFile(f){
            return new Promise((resolve,reject)=>{
                const reader=new FileReader();
                reader.onload=()=>resolve(reader.result.split(",")[1]);
                reader.onerror=()=>reject(Error("图片读取失败"));
                reader.readAsDataURL(f);
            });
        }
        async function upload(range,files){
            editor.enable(false);
            status("插图中…");
            try{
                const change=new Delta().retain(range.index).delete(range.length);
                for(const f of files){
                    if(f.size>10*1024**2)throw Error("每张图片最多 10 MB");
                    const {src}=await api("diary-photo",{image:await readFile(f)});
                    change.insert({image:src});
                }
                editor.enable();
                editor.history.cutoff();
                editor.updateContents(change,"user");
                editor.setSelection(range.index+files.length,0,"silent");
                editor.history.cutoff();
            }catch(err){
                editor.enable();status(dirty?"待保存":current.revision?"已保存":"");toast(err.message);
            }
        }
        function insertImages(range,files){
            if(busy||uploading||!files.length)return;
            uploading=upload(range||{index:editor.getLength()-1,length:0},files).finally(()=>{uploading=null;});
        }
        file.onchange=()=>{insertImages(selection,Array.from(file.files));file.value="";};
        editor.root.addEventListener("paste",e=>{
            const pictures=Array.from(e.clipboardData.files).filter(f=>types.includes(f.type));
            if(pictures.length){
                e.preventDefault();e.stopImmediatePropagation();
                insertImages(editor.getSelection(true),pictures);
            }
        },true);
        async function init(){
            root.inert=busy=true;
            try{
                const data=await api("diary");
                items=data.items;
                display(items.length?await api("diary/"+items[0].id):blank());
                if(data.errors.length)toast(data.errors.length+" 篇日记无法读取，原文件已保留");
            }catch(err){toast(err.message);showList();showTimes();}
            finally{root.inert=busy=false;}
            if(!items.length)title.focus();
        }
        init();
        return {
            refresh(){showTimes();showList();},
            async leave(){
                if(busy||closeState)return false;
                root.inert=busy=true;
                if(!await flush()){root.inert=busy=false;return false;}
                clearTimeout(timer);
                document.removeEventListener("keydown",shortcut);
                document.removeEventListener("dragover",blockOutsideDrop);
                document.removeEventListener("drop",blockOutsideDrop);
                return true;
            },
            close(){
                if(closeState==="failed"){closeState="";return "failed";}
                if(closeState)return closeState;
                if(!dirty&&!saving&&!uploading&&!busy)return "ready";
                if(busy)return "saving";
                closeState="saving";root.inert=true;
                flush().then(ok=>{
                    closeState=ok?"ready":"failed";
                    if(!ok)root.inert=false;
                });
                return closeState;
            }
        };
    }
    window.diaryClose=()=>session?.close()||"ready";
    return {
        show(){if(session)session.refresh();else session=mount();},
        async leave(){if(session&&!await session.leave())return false;session=null;return true;}
    };
})();
