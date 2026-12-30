"use strict";
// Read only pixels and the workspace's symbol vocabulary. Scoring runs separately.
const {chromium}=require("playwright-core");
const fs=require("node:fs");
const path=require("node:path");

(async()=>{
    const {files,symbols}=JSON.parse(fs.readFileSync(0,"utf8"));
    const browser=await chromium.launch({channel:"msedge"});
    try{
        const page=await browser.newPage();
        await page.addScriptTag({path:process.argv[2]||path.join(__dirname,"../studio/trade-image.js")});
        for(const file of files){
            if(!file){console.log("null");continue;}
            const url="data:image/png;base64,"+fs.readFileSync(file).toString("base64");
            const result=await page.evaluate(async ([src,contracts])=>{
                const img=new Image();
                img.src=src;
                await img.decode();
                const canvas=document.createElement("canvas");
                canvas.width=img.width;canvas.height=img.height;
                const ctx=canvas.getContext("2d",{willReadFrequently:true});
                ctx.drawImage(img,0,0);
                return LabTradeImage.read(ctx.getImageData(0,0,img.width,img.height),contracts);
            },[url,symbols]);
            console.log(JSON.stringify(result));
        }
    }finally{await browser.close();}
})();
