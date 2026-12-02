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
test("Admin integration test explicitly reports unavailable provider",async()=>{
 let auditLogged=false;
 const pool={query:async()=>{auditLogged=true;return {rows:[]};}};
 const {ctx,res}=invocation("/api/core/admin/integrations/adjust-acquisition/test",
   {id:"admin",role:"admin"},pool,{method:"POST"});
 await handleCore(ctx);
 assert.equal(res.response.status,200);
 assert.equal(res.response.payload.connected,false);
 assert.equal(res.response.payload.reason,"external_integration_pending");
 assert.equal(auditLogged,true);
});
