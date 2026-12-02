// End-to-end UAT smoke tests against an isolated PostgreSQL 16 test database.
// This script creates test accounts and data. NEVER run against corporate DEV/UAT.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {setTimeout as sleep} from "node:timers/promises";

if(process.env.S360_CI_TEST_ONLY!=="1")throw Error("S360_CI_TEST_ONLY=1 required; never run this against corporate data");
if(!process.env.DATABASE_URL?.includes("@localhost:"))throw Error("Expected a local isolated test database");
const port=18080;
const base="http://127.0.0.1:"+port;
const password="Temporary#UAT-Only-12345";
let serverLog="";
const child=spawn(process.execPath,["backend/server.js"],{
  cwd:new URL("../",import.meta.url),
  env:{...process.env,PORT:String(port),COOKIE_SECURE:"false",
    NODE_ENV:"production",BOOTSTRAP_ADMIN_LOGIN:"uat-admin",
    BOOTSTRAP_ADMIN_PASSWORD:password},
  stdio:["ignore","pipe","pipe"]
});
child.stdout.on("data",d=>{serverLog+=String(d);});
child.stderr.on("data",d=>{serverLog+=String(d);});
const request=async(method,path,body,token)=>{
  const res=await fetch(base+path,{method,headers:{"accept":"application/json",
    ...(token?{"authorization":"Bearer "+token}:{}),
    ...(body!==undefined?{"content-type":"application/json"}:{})},
    ...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await res.json().catch(()=>null);
  return {status:res.status,data};
};
const good=(result,status=200)=>{assert.equal(result.status,status,JSON.stringify(result.data));return result.data;};
async function main(){
  let ready=false;
  for(let i=0;i<90;i++){
    if(child.exitCode!==null)throw Error("Server exited: "+serverLog);
    try{
      const r=await request("GET","/health/ready");
      if(r.status===200){ready=true;break;}
    }catch{}
    await sleep(500);
  }
  if(!ready)throw Error("Server failed to initialize: "+serverLog);
  const admin=good(await request("POST","/api/auth/login",{login:"uat-admin",password})).token;
  const user=good(await request("POST","/api/users",{
    login:"uat.manager",display_name:"UAT BU Lead",role:"manager",
    password,scopes:[{country:"UAE",business_unit:"Entertainment",brand:"*",store:"*"}]
  },admin),201);
  const mgrLogin=good(await request("POST","/api/auth/login",{login:"uat.manager",password}));
  assert.equal(mgrLogin.user.must_change_password,true);
  good(await request("POST","/api/auth/change-password",
    {current_password:password,new_password:"Manager#Safe-987654"},mgrLogin.token));
  const mgr=good(await request("POST","/api/auth/login",{login:"uat.manager",password:"Manager#Safe-987654"})).token;
  const createAmb=async(login,id,country,brand,store)=>{
    return good(await request("POST","/api/ambassadors",{
      login,display_name:login,share_ambassador_id:id,password,
      employer:"UAT Tenant",country,business_unit:"Entertainment",brand,store
    },admin),201).ambassador;
  };
  const ae1=await createAmb("uat.amb.a","UAT-AMB-001","UAE","VOX","UAT Store 1");
  await createAmb("uat.amb.b","UAT-AMB-002","UAE","VOX","UAT Store 2");
  const ksa=await createAmb("uat.amb.c","UAT-AMB-003","KSA","VOX","UAT Store 3");
  let aLogin=good(await request("POST","/api/auth/login",{login:"uat.amb.a",password}));
  assert.equal(aLogin.user.must_change_password,true);
  good(await request("GET","/api/auth/me",undefined,aLogin.token));
  assert.equal(good(await request("GET","/api/ambassadors",undefined,aLogin.token)).items.length,1);
  good(await request("POST","/api/auth/change-password",
    {current_password:password,new_password:"Ambassador#Safe-9876"},aLogin.token));
  const ambassador=good(await request("POST","/api/auth/login",
    {login:"uat.amb.a",password:"Ambassador#Safe-9876"})).token;
  const scoped=good(await request("GET","/api/ambassadors",undefined,mgr));
  assert.equal(scoped.items.length,2);
  assert.ok(!scoped.items.some(x=>x.id===ksa.id));
  const rank=good(await request("GET","/api/core/leaderboard",undefined,ambassador));
  assert.equal(rank.groupSize,2);
  assert.ok(rank.items.every(x=>x.country==="UAE"&&x.businessUnit==="Entertainment"));
  assert.ok(!rank.items.some(x=>x.ambassadorUuid===ksa.id));
  assert.equal(rank.own.ambassadorId,"UAT-AMB-001");
  const f=good(await request("POST","/api/submissions",{
    form_key:"feedback",answers:{feedback:"UAT test"},activity_at:new Date().toISOString()
  },ambassador),201).submission;
  assert.ok(f.id);
  for(const [form,answers] of [
    ["suggestion",{suggestion:"UAT proposal"}],
    ["share-wall",{topicsAdded:"UAT wall"}],
    ["service-pulse",{scenario:"UAT",answers:[]}],
    ["physical-training",{topics:"UAT training",teamMembersReached:3}],
    ["manual-transaction",{customerShareId:"TEST-NONCUSTOMER",notes:"UAT"}]
  ])good(await request("POST","/api/submissions",{form_key:form,answers},ambassador),201);
  const delivery=good(await request("GET","/api/core/admin/manual-transaction-routing",undefined,admin));
  assert.ok(delivery.delivery_counts.some(x=>x.state==="manual_attention"));
  const comm=good(await request("POST","/api/core/communications",{
    type:"Campaign",title:"UAT campaign",message:"Reply to this",audience:"All Ambassadors"
  },mgr),201).item;
  assert.ok(comm.id);
  good(await request("POST","/api/core/communications/"+comm.id+"/respond",
    {response_type:"participated",response:"Done"},ambassador));
  good(await request("POST","/api/core/notifications/"+comm.id+"/read",{},ambassador));
  const read=good(await request("GET","/api/core/notifications/read",undefined,ambassador));
  assert.ok(read.ids.includes(comm.id));
  assert.equal((await request("POST","/api/core/notifications/"+comm.id+"/read",{},mgr)).status,403);
  assert.equal((await request("GET","/api/core/admin/integrations",undefined,mgr)).status,403);
  const ranks=good(await request("GET","/api/core/leaderboard",undefined,ambassador));
  assert.equal(ranks.own.engagements,7); // Six distinct forms plus one campaign response.
  const dash=good(await request("GET","/api/core/dashboard",undefined,ambassador));
  assert.equal(dash.submissions.feedback,1);
  assert.equal(dash.submissions["manual-transaction"],1);
  good(await request("GET","/api/core/scoring-policy",undefined,ambassador));
  const policy=good(await request("PATCH","/api/core/scoring-policy",{
    campaignThreshold:75,broadcastThreshold:80,feedbackMonthlyThreshold:2,wallMonthlyThreshold:1
  },admin));
  assert.equal(policy.policy.campaignThreshold,75);
  assert.equal((await request("PATCH","/api/core/scoring-policy",{
    campaignThreshold:1,broadcastThreshold:1,feedbackMonthlyThreshold:1,wallMonthlyThreshold:1
  },mgr)).status,403);
  const reset=good(await request("POST","/api/users/reset-password",
    {user_id:user.id,password:"Reset#Temporary-123456"},admin));
  assert.equal(reset.ok,true);
  assert.equal((await request("GET","/api/auth/me",undefined,mgr)).status,401);
  console.log("PASS: migrations, first login, Admin, RBAC, 6 form types, delivery queue, campaign, notifications, scoring, leaderboard, password reset");
}
try{await main();}
catch(e){console.error("UAT smoke FAILED:",e);console.error(serverLog.slice(-7000));process.exitCode=1;}
finally{child.kill("SIGTERM");}
