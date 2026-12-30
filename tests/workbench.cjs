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

module.exports={enterWorkbench,reloadWorkbench};
