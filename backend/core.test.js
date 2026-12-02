import test from "node:test";
import assert from "node:assert/strict";
import {handleCore} from "./core.js";

const fail=(status,message)=>Object.assign(new Error(message),{status});
function invocation(path,actor,pool,{method="GET",data={}}={}){
 const res={};
 const ctx={req:{method},res,url:new URL("http://localhost"+path),path,actor,pool,
   json:(response,status,payload)=>{response.response={status,payload};},
   body:async()=>data,fail,audit:async()=>{}};
 return {ctx,res};
}
test("Admin health reads PostgreSQL status without disclosing secrets",async()=>{
 const pool={query:async sql=>sql==="SELECT 1"?{rowCount:1}:{
   rows:[{table_name:"s360_users"},{table_name:"s360_submissions"}]
 }};
 const {ctx,res}=invocation("/api/core/admin/health",{id:"admin",role:"admin"},pool);
 await handleCore(ctx);
 assert.equal(res.response.status,200);
 assert.equal(res.response.payload.database,"connected");
 assert.deepEqual(res.response.payload.tables,["s360_users","s360_submissions"]);
 assert.ok(!JSON.stringify(res.response).includes("DATABASE_URL"));
});
test("BU Lead cannot read the Admin health dashboard",async()=>{
 const {ctx}=invocation("/api/core/admin/health",{id:"lead",role:"manager"},{query:async()=>{throw Error("must not query");}});
 await assert.rejects(()=>handleCore(ctx),error=>error.status===403);
});
test("Ambassador cannot publish a campaign",async()=>{
 const {ctx}=invocation("/api/core/communications",{id:"a",role:"ambassador"},{query:async()=>{throw Error("must not query");}},
   {method:"POST",data:{type:"Campaign",title:"A",message:"B"}});
 await assert.rejects(()=>handleCore(ctx),error=>error.status===403);
});
test("BU Lead cannot publish to an audience outside assigned store",async()=>{
 const actor={id:"lead",role:"manager"};
 const pool={query:async sql=>{
   if(sql.includes("s360_user_scopes"))return {rows:[{country:"UAE",business_unit:"Retail",brand:"Carrefour",store:"Store 1"}]};
   if(sql.includes("FROM s360_ambassadors a"))return {rows:[
     {id:"amb1",country:"UAE",business_unit:"Retail",brand:"Carrefour",store:"Store 1"},
     {id:"amb2",country:"KSA",business_unit:"Entertainment",brand:"VOX",store:"Store 2"}
   ]};
   throw new Error("Unexpected query: "+sql);
 }};
 const {ctx}=invocation("/api/core/communications",actor,pool,{
   method:"POST",data:{type:"Campaign",title:"Test",message:"Participate",audience:"Store:Store 2"}
 });
 await assert.rejects(()=>handleCore(ctx),error=>error.status===400&&/No eligible/.test(error.message));
});
test("Admin integration test reports pending adapter instead of invented connectivity",async()=>{
 let auditLogged=false;
 const pool={query:async sql=>{
   if(sql.includes("SELECT integration_key FROM s360_integrations"))return {rowCount:1,rows:[{integration_key:"adjust-acquisition"}]};
   if(sql.includes("s360_audit"))auditLogged=true;
   return {rowCount:1,rows:[]};
 }};
 const {ctx,res}=invocation("/api/core/admin/integrations/adjust-acquisition/test",
   {id:"admin",role:"admin"},pool,{method:"POST"});
 await handleCore(ctx);
 assert.equal(res.response.status,200);
 assert.equal(res.response.payload.connected,false);
 assert.equal(res.response.payload.reason,"adapter_not_connected");
 assert.equal(auditLogged,true);
});
test("BU Lead cannot save integration API details",async()=>{
 const {ctx}=invocation("/api/core/admin/integrations/crm-manual-transactions/config",
    {id:"lead",role:"manager"},{query:async()=>{throw Error("must not access database");}},
    {method:"PATCH",data:{config:{cpi_base_url:"https://example.invalid"}}});
 await assert.rejects(()=>handleCore(ctx),e=>e.status===403);
});
test("Admin integration configuration rejects raw credential fields",async()=>{
 const pool={query:async()=>({rowCount:1,rows:[{integration_type:"sap_cpi_c4c"}]})};
 const {ctx}=invocation("/api/core/admin/integrations/crm-manual-transactions/config",
   {id:"admin",role:"admin"},pool,
   {method:"PATCH",data:{config:{client_secret:"sensitive"}}});
 await assert.rejects(()=>handleCore(ctx),e=>e.status===400);
});

test("Ambassador leaderboard is restricted to their own country AND business unit",async()=>{
  const actor={id:"user-1",role:"ambassador"};
  const own={id:"id-1",user_id:"user-1",share_ambassador_id:"SHARE-001",
    country:"UAE",business_unit:"Entertainment",brand:"VOX",store:"Store A"};
  const other={...own,id:"id-2",user_id:"user-2",share_ambassador_id:"SHARE-002",store:"Store B"};
  let countryScope=false;
  const pool={query:async(sql,args)=>{
    if(sql.includes("WHERE a.user_id=$1"))return {rows:[own]};
    if(sql.includes("WHERE a.business_unit=$1 AND a.country=$2")){
      countryScope=true;
      assert.deepEqual(args,["Entertainment","UAE"]);
      return {rows:[own,other]};
    }
    if(sql.includes("engagement_count")){
      assert.match(sql,/form_key NOT IN/);
      return {rows:[{ambassador_id:"id-1",engagement_count:2},{ambassador_id:"id-2",engagement_count:4}]};
    }
    throw Error("Unexpected SQL "+sql);
  }};
  const {ctx,res}=invocation("/api/core/leaderboard",actor,pool);
  await handleCore(ctx);
  assert.equal(countryScope,true);
  assert.equal(res.response.payload.scope.country,"UAE");
  assert.equal(res.response.payload.scope.businessUnit,"Entertainment");
  assert.equal(res.response.payload.items.length,2);
  assert.equal(res.response.payload.own.rank,2);
  assert.equal(res.response.payload.items[0].ambassadorUuid,undefined);
  assert.match(res.response.payload.items[0].ambassadorId,/•••/);
});
test("Programme Lead leaderboard includes all assigned programme records",async()=>{
  const actor={id:"programme",role:"service"};
  const pool={query:async(sql)=>{
    if(sql.includes("FROM s360_ambassadors a"))return {rows:[
      {id:"id-a",share_ambassador_id:"SHARE-A",country:"UAE",business_unit:"Retail",brand:"Carrefour",store:"A"},
      {id:"id-b",share_ambassador_id:"SHARE-B",country:"KSA",business_unit:"Entertainment",brand:"VOX",store:"B"}
    ]};
    if(sql.includes("engagement_count"))return {rows:[]};
    throw Error("Unexpected query "+sql);
  }};
  const {ctx,res}=invocation("/api/core/leaderboard",actor,pool);
  await handleCore(ctx);
  assert.equal(res.response.payload.items.length,2);
  assert.equal(res.response.payload.scope.type,"all_programme");
});
