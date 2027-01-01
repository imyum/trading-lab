"use strict";

async function enterWorkbench(page){
    const splash=page.locator("#splash");
    await splash.getByRole("button",{name:"点击进入",exact:true}).click({timeout:7000});
    await splash.waitFor({state:"detached"});
}

async function reloadWorkbench(page){
    await page.reload();
    await enterWorkbench(page);
}

// Use the same launcher and tab switch as the desktop client.
async function openTool(page,name){
    const tab=page.getByRole("tab",{name,exact:true});
    if(await tab.count()){
        await tab.click();
        return page.getByRole("tab",{name,exact:true,selected:true}).waitFor();
    }
    const home=page.locator("#launchpad");
    if(!await home.isVisible())await page.keyboard.press("Control+t");
    await home.locator("#show-tools").click();
    await page.locator("#tool-drawer [data-tool]").filter({hasText:name}).click();
    await page.locator("#tool-drawer").waitFor({state:"hidden"});
    await home.waitFor({state:"hidden"});
    await page.locator("#tabs [role=tab][aria-selected=true]").filter({hasText:name}).waitFor();
}

async function toggleTheme(page){
    await page.locator("#more-menu").click();
    const saved=page.waitForResponse(r=>r.url().endsWith("/preferences")&&r.request().postDataJSON().light!=null);
    await page.locator("#theme-toggle").click();
    if(!(await saved).ok())throw new Error("无法保存主题");
}

module.exports={enterWorkbench,reloadWorkbench,openTool,toggleTheme};
