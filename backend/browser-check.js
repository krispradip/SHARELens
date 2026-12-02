import {chromium} from "playwright";
import {spawn} from "node:child_process";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
if(process.env.S360_CI_TEST_ONLY!=="1")throw Error("isolated CI only");
const port=18081,base="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["backend/server.js"],{
  cwd:new URL("../",import.meta.url),
  env:{...process.env,PORT:String(port),NODE_ENV:"production",COOKIE_SECURE:"false"},
  stdio:"ignore"
});
let browser;
try{
  for(let i=0;i<80;i++){
    try{if((await fetch(base+"/health/ready")).ok)break;}catch{}
    await sleep(350);
  }
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  async function login(loginId,secret,role){
    const page=await browser.newPage();
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/",{waitUntil:"domcontentloaded"});
    await page.locator("#login-id").fill(loginId);
    await page.locator("#login-password").fill(secret);
    await page.locator(".login-method-card .primary-button").first().click();
    await page.waitForTimeout(2800);
    const errorMessage=await page.locator("#login-error").textContent().catch(()=>"none");
    const workspace=await page.locator("#workspace").count();
    console.log(role+" login UI:",JSON.stringify({workspace,errorMessage,errors}));
    assert.equal(workspace,1,role+" did not render the authenticated workspace");
    return page;
  }
  const admin=await login("uat-admin",process.env.S360_TEST_ADMIN_PASSWORD,"Admin");
  assert.match(await admin.locator("main.content").innerText(),/Engagement Leaderboard/);
  const ambassador=await login("uat.amb.a",process.env.S360_TEST_AMB_PASSWORD,"Ambassador");
  const txt=await ambassador.locator("main.content").innerText();
  assert.match(txt,/Entertainment/);
  assert.match(txt,/UAE/);
  assert.match(txt,/Leaderboard/);
  assert.ok(!txt.includes("UAT-AMB-003"));
  console.log("PASS browser login, all-home leaderboard, country+BU scope");
}finally{
  if(browser)await browser.close();
  server.kill("SIGTERM");
}
