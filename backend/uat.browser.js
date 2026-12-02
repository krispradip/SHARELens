// Browser-level smoke after isolated PostgreSQL API test.
// Run ONLY in GitHub CI against localhost (never corporate).
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {setTimeout as sleep} from "node:timers/promises";
import {chromium} from "playwright";
if(process.env.S360_CI_TEST_ONLY!=="1"||!process.env.DATABASE_URL?.includes("@localhost:"))
  throw Error("Local isolated test database required");
const port=18081,base="http://127.0.0.1:"+port;
const child=spawn(process.execPath,["backend/server.js"],{
  cwd:new URL("../",import.meta.url),
  env:{...process.env,PORT:String(port),NODE_ENV:"production",COOKIE_SECURE:"false"},
  stdio:["ignore","pipe","pipe"]
});
let log="";child.stdout.on("data",d=>log+=String(d));child.stderr.on("data",d=>log+=String(d));
let browser;
try{
  let ready=false;
  for(let i=0;i<90;i++){
    if(child.exitCode!==null)throw Error(log);
    try{const r=await fetch(base+"/health/ready");if(r.ok){ready=true;break;}}catch{}
    await sleep(450);
  }
  if(!ready)throw Error("App not ready: "+log);
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const errors=[];
  const admin=await browser.newPage({viewport:{width:1440,height:900}});
  admin.on("pageerror",e=>errors.push("Admin: "+e.message));
  await admin.goto(base+"/",{waitUntil:"networkidle"});
  assert.equal(await admin.locator('meta[name="share-service360-api-mode"]').getAttribute("content"),"enabled");
  await admin.locator("#login-id").fill("uat-admin");
  await admin.locator("#login-password").fill("Temporary#UAT-Only-12345");
  await admin.locator(".login-method-card .primary-button").first().click();
  await admin.getByText("Engagement Leaderboard",{exact:false}).first().waitFor({timeout:15000});
  await admin.getByText("UAT-AMB-001",{exact:false}).first().waitFor({timeout:10000});
  const adminHtml=await admin.locator("main.content").innerText();
  assert.match(adminHtml,/Engagement Leaderboard/);
  assert.ok(!adminHtml.includes("Layla Haddad"),"Admin homepage must not show seeded demo user");
  // User creation screen must be connected to the real API.
  await admin.evaluate(()=>window.navigateTo("users-access"));
  await admin.getByText("Create Lead Account",{exact:false}).first().waitFor({timeout:10000});
  await admin.locator('input[name="login"]').fill("uat.browser.lead");
  await admin.locator('input[name="display_name"]').fill("Browser UAT Lead");
  await admin.locator('input[name="password"]').fill("Browser#Temporary-123456");
  await admin.locator('input[name="country"]').fill("UAE");
  await admin.locator('input[name="business_unit"]').fill("Entertainment");
  await admin.locator('input[name="brand"]').fill("*");
  await admin.locator('input[name="store"]').fill("*");
  await admin.locator('#s360-create-user-form button[type="submit"]').click();
  await admin.getByText("uat.browser.lead",{exact:false}).first().waitFor({timeout:10000});
  const ambassador=await browser.newPage({viewport:{width:1440,height:900}});
  ambassador.on("pageerror",e=>errors.push("Ambassador: "+e.message));
  await ambassador.goto(base+"/",{waitUntil:"networkidle"});
  await ambassador.locator("#login-id").fill("uat.amb.a");
  await ambassador.locator("#login-password").fill("Ambassador#Safe-9876");
  await ambassador.locator(".login-method-card .primary-button").first().click();
  await ambassador.getByText("Engagement Leaderboard",{exact:false}).first().waitFor({timeout:15000});
  const text=await ambassador.locator("main.content").innerText();
  assert.match(text,/Entertainment · UAE/);
  assert.match(text,/UAT-AMB-001/);
  assert.ok(!text.includes("UAT-AMB-003"),"KSA Ambassador must not appear in UAE Ambassador ranking");
  assert.ok(!errors.length,"Browser JavaScript errors: "+errors.join("; "));
  console.log("PASS: browser login, corporate API mode, Admin home leaderboard, UI user creation, Ambassador BU+country home leaderboard");
}finally{
  if(browser)await browser.close();
  child.kill("SIGTERM");
}
