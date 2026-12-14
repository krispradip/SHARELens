import {readFile} from "node:fs/promises";
import {resolve, extname} from "node:path";
import {fileURLToPath} from "node:url";
import http from "node:http";
import {randomBytes, createHash, timingSafeEqual, createCipheriv, createDecipheriv} from "node:crypto";
import argon2 from "argon2";
import pg from "pg";
import {handleCore,visibleAmbassadorIds} from "./core.js";
import {runMigrations} from "./migrate.js";
import {handleRoles,enforceProfile,profileFor,roleBounds} from "./rbac.js";
import {emailReady,sendWelcomeEmail,sendResetEmail} from "./email.js";
import {canManageAmbassadors,mayReadAmbassador,mayManageAmbassador,matchesScope} from "./access.js";

const pool = new pg.Pool({connectionString:process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX || 5),
  connectionTimeoutMillis:5000,
  ssl: process.env.PG_SSL === "require" ? {rejectUnauthorized:true} : undefined});
const port = Number(process.env.PORT || 8080);
const secureCookie = process.env.COOKIE_SECURE !== "false";
const sessionHours = 8;
const cookieName="s360_session";
const cookieHeader=(token,maxAge)=>`${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureCookie?"; Secure":""}`;
function sessionToken(req){
 const bearer=/^Bearer ([A-Za-z0-9_-]{32,})$/.exec(req.headers.authorization||"");
 if(bearer)return bearer[1];
 const cookie=(req.headers.cookie||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(cookieName+"="));
 return cookie?.slice(cookieName.length+1)||null;
}

const webRoot = resolve(fileURLToPath(new URL("../", import.meta.url)));
const allowedTopLevel = new Set(["index.html","app.js","style.css","showcase.html"]);
const allowedFolders = new Set(["pages","data","styles","services"]);
const mime = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8",".svg":"image/svg+xml"};
async function serveFrontend(url,res){
  let pathname;
  try { pathname=decodeURIComponent(url.pathname); }
  catch { return json(res,400,{error:"Invalid path"}); }
  if(pathname==="/" || pathname==="/share-service360" || pathname==="/share-service360/") pathname="/index.html";
  if(pathname.startsWith("/share-service360/"))pathname=pathname.slice("/share-service360".length);
  const parts=pathname.slice(1).split("/");
  const allowed = parts.length===1 ? allowedTopLevel.has(parts[0]) :
    parts.length===2 && allowedFolders.has(parts[0]) && /^[a-zA-Z0-9._-]+$/.test(parts[1]);
  if(!allowed || parts.some(x=>x===".." || x.startsWith("."))) return json(res,404,{error:"Not found"});
  const file=resolve(webRoot,"."+pathname);
  if(!file.startsWith(webRoot+"/"))return json(res,404,{error:"Not found"});
  const type=mime[extname(file)];
  if(!type)return json(res,404,{error:"Not found"});
  try{
    let data=await readFile(file);
    if(parts[0]==="index.html"){
      let html=data.toString("utf8");
      if(process.env.S360_API_MODE==="enabled" || (process.env.NODE_ENV==="production"&&Boolean(process.env.DATABASE_URL))){
        html=html.replace('name="share-service360-api-mode" content="disabled"','name="share-service360-api-mode" content="enabled"');
        html=html.replace(/<div class="test-accounts">[\s\S]*?<\/div>\s*<\/section>/,
          '<\/section>'); // Later replace the entire demo login markup in the dedicated UAT frontend.
      }
      data=Buffer.from(html);
    }
    res.writeHead(200,{"content-type":type,"cache-control":"no-store","x-content-type-options":"nosniff","x-frame-options":"DENY","referrer-policy":"no-referrer"});
    res.end(data);
  }catch(e){return json(res,404,{error:"Not found"});}
}

const sha = value => createHash("sha256").update(value).digest("hex");
const json = (res,status,obj,headers={}) => {
  res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff",...headers});
  res.end(JSON.stringify(obj));
};
const fail=(status,message)=>Object.assign(new Error(message),{status});
function dbFailureCategory(error) {
  const code=String(error?.code||"");
  if(code==="ENOTFOUND"||code==="EAI_AGAIN")return "db_dns";
  if(code==="ECONNREFUSED")return "db_connection_refused";
  if(code==="ETIMEDOUT"||code==="ETIMEOUT")return "db_timeout";
  if(code==="28P01"||code==="28000")return "db_authentication";
  if(code==="3D000")return "db_name";
  if(code==="42501")return "db_permission";
  if(code==="57P03"||code.startsWith("08"))return "db_unavailable";
  if(["DEPTH_ZERO_SELF_SIGNED_CERT","SELF_SIGNED_CERT_IN_CHAIN","UNABLE_TO_VERIFY_LEAF_SIGNATURE","ERR_TLS_CERT_ALTNAME_INVALID"].includes(code))return "db_tls";
  if(/ssl|tls|certificate/i.test(String(error?.message||"")))return "db_tls";
  return "db_query_failed";
}
async function body(req,maxBytes=32768){
  let chunks=[],len=0;
  for await(const part of req){len+=part.length;if(len>maxBytes)throw fail(413,"Request too large");chunks.push(part);}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw fail(400,"Invalid JSON");}
}
const clean=(s,max=120)=>typeof s==="string" ? s.trim().slice(0,max) : "";
const assertValue=(v,name)=>{const x=clean(v);if(!x)throw fail(400,name+" is required");return x;};
const INITIAL_SETUP_CODE_SHA256="74ad88426159e6f41fd9063dd715380b3878071cc546ab1e3e82e85a4b3ae16c";
const initialSetupAttempts=new Map();
const passwordResetAttempts=new Map();
const scopeColumns=["country","business_unit","brand","store"];
const emailRE=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const countries=["UAE","Saudi Arabia","Oman","Bahrain","Kuwait","Qatar","Egypt"];
const mafBUs=["Shopping Malls","Carrefour","Entertainment","Lifestyle"];
const tempPassword=()=>randomBytes(24).toString("base64url");
// Use automatic one-time handover when mail is not configured; no UAT feature toggle.
const canExposeUatPassword=()=>!emailReady();
// UAT-only encryption key is derived from the existing Vault-managed DB secret.
// A future production mail integration supersedes this handover flow.
const credentialKey=()=>{
 if(!process.env.DATABASE_URL)throw fail(503,"Database configuration unavailable");
 return createHash("sha256").update("share-service360:uat-credential:v2:").update(process.env.DATABASE_URL).digest();
};
function encryptCredential(password,userId){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",credentialKey(),iv);
 cipher.setAAD(Buffer.from(String(userId)));
 const encrypted=Buffer.concat([cipher.update(password,"utf8"),cipher.final()]);
 return "v2."+iv.toString("hex")+"."+cipher.getAuthTag().toString("hex")+"."+encrypted.toString("hex");
}
function decryptCredential(value,userId){
 if(!value)return tempPassword(); // legacy pending item created before encrypted handover
 const parts=String(value).split(".");
 if(parts.length!==4||parts[0]!=="v2")throw fail(409,"This handover predates the current format; submit a new password request.");
 try{
  const dec=createDecipheriv("aes-256-gcm",credentialKey(),Buffer.from(parts[1],"hex"));
  dec.setAAD(Buffer.from(String(userId)));
  dec.setAuthTag(Buffer.from(parts[2],"hex"));
  return Buffer.concat([dec.update(Buffer.from(parts[3],"hex")),dec.final()]).toString("utf8");
 }catch{throw fail(409,"Handover could not be decrypted; please request another temporary password.");}
}
const normalizeProfile=input=>{
 const email_address=assertValue(input.email_address,"Email address").toLowerCase(),employment_type=assertValue(input.employment_type,"Employment type"),country=assertValue(input.country,"Country");
 if(email_address.length>254||!emailRE.test(email_address))throw fail(400,"Enter a valid email");
 if(!["MAF","Tenant"].includes(employment_type))throw fail(400,"Employment type must be MAF or Tenant");
 if(!countries.includes(country))throw fail(400,"Select a valid country");
 if(employment_type==="MAF"&&!mafBUs.includes(input.business_unit))throw fail(400,"Select a valid MAF BU");
 if(employment_type==="Tenant"&&clean(input.business_unit)&&input.business_unit!=="Tenant")throw fail(400,"BU is not applicable for Tenant");
 return {email_address,employment_type,
  employer:employment_type==="MAF"?"MAF":assertValue(input.employer,"Tenant company"),
  business_unit:employment_type==="Tenant"?"Tenant":input.business_unit,
  brand:assertValue(input.brand,"brand"),
  store:assertValue(input.store,"store"),
  country:assertValue(input.country,"country"),
  external_staff_id:clean(input.external_staff_id)||null,
  share_membership_id:clean(input.share_membership_id)||null,
  manager_name:clean(input.manager_name)||null
 };
};
async function getScopes(client,user){
  if(user.role==="admin")return [];
  const q=await client.query("SELECT country,business_unit,brand,store FROM s360_user_scopes WHERE user_id=$1",[user.id]);
  return q.rows;
}
async function actorFrom(req){
  const token=sessionToken(req);
  if(!token||!/^[A-Za-z0-9_-]{32,}$/.test(token))throw fail(401,"Authentication required");
  const result=await pool.query(`SELECT u.id,u.login,u.role,u.status,u.display_name,u.must_change_password,u.last_login_at,
     u.role_profile_id,rp.name AS role_profile_name,rp.permissions,rp.is_system AS role_profile_system FROM s360_sessions s
     JOIN s360_users u ON u.id=s.user_id
     LEFT JOIN s360_role_profiles rp ON rp.id=u.role_profile_id
     WHERE s.token_hash=$1 AND s.expires_at>now() AND u.status='active'`,[sha(token)]);
  if(!result.rowCount)throw fail(401,"Session expired or invalid");
  return result.rows[0];
}
async function audit(client,actor,action,subject,details={}){
  await client.query("INSERT INTO s360_audit(actor_user_id,action,subject_user_id,details) VALUES ($1,$2,$3,$4)",[actor?.id||null,action,subject||null,JSON.stringify(details)]);
}
async function bootstrap(){
  const login=process.env.BOOTSTRAP_ADMIN_LOGIN;
  const password=process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if(!login||!password)return;
  if(password.length<16)throw Error("Bootstrap password must have at least 16 characters");
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(360001)");
    const count=await client.query("SELECT 1 FROM s360_users WHERE role='admin' LIMIT 1");
    if(!count.rowCount){
      const hashed=await argon2.hash(password,{type:argon2.argon2id});
      const row=await client.query("INSERT INTO s360_users(login,password_hash,role,display_name) VALUES ($1,$2,'admin','Platform Administrator') RETURNING id",[login.toLowerCase(),hashed]);
      await audit(client,null,"admin.bootstrap",row.rows[0].id);
      console.log("Initial admin created");
    }
    await client.query("COMMIT");
  }catch(err){await client.query("ROLLBACK");throw err;}finally{client.release();}
}
async function transaction(run){
  const client=await pool.connect();
  try{await client.query("BEGIN");const result=await run(client);await client.query("COMMIT");return result;}
  catch(err){await client.query("ROLLBACK");throw err;}finally{client.release();}
}

async function provisionAmbassador(actor,data){

 const p=normalizeProfile(data),name=assertValue(data.display_name,"Full name"),password=tempPassword();
 const created=await transaction(async client=>{
  const roleProfile=await profileFor(client,data.role_profile_id,"ambassador",fail);
  const seq=await client.query("SELECT nextval(\'s360_ambassador_login_seq\') AS n");
  const loginId="SA-"+String(seq.rows[0].n).padStart(6,"0");
  const check=await client.query("SELECT id FROM s360_ambassadors WHERE lower(email_address)=$1",[p.email_address]);
  if(check.rowCount)throw fail(409,"Email already registered");
  const hash=await argon2.hash(password,{type:argon2.argon2id});
  const q=await client.query("INSERT INTO s360_users(login,password_hash,role,display_name,must_change_password,temporary_password_expires_at,role_profile_id) VALUES($1,$2,'ambassador',$3,true,now()+interval '7 days',$4) RETURNING id",[loginId.toLowerCase(),hash,name,roleProfile.id]);
  const uid=q.rows[0].id;
  const a=await client.query(`INSERT INTO s360_ambassadors
  (user_id,share_ambassador_id,employer,business_unit,brand,store,country,external_staff_id,manager_name,share_membership_id,email_address,employment_type)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,share_ambassador_id,email_address`,
  [uid,loginId,p.employer,p.business_unit,assertValue(data.brand,"Brand"),assertValue(data.store,"Store / Mall Location"),p.country,p.external_staff_id,p.manager_name,p.share_membership_id,p.email_address,p.employment_type]);
  if(canExposeUatPassword())await client.query("INSERT INTO s360_uat_credential_handover(user_id,credential_encrypted,expires_at) VALUES($1,$2,now()+interval '7 days')",[uid,encryptCredential(password,uid)]);
  await audit(client,actor,"ambassador.create",uid,{ambassadorId:loginId});
  return {ambassador:a.rows[0],user_id:uid,loginId};
 });
 if(canExposeUatPassword())return {...created,email_status:"queued_uat"};
 try{await sendWelcomeEmail({email:p.email_address,name,login:created.loginId,password});return {...created,email_status:"accepted"};}
 catch(e){console.error("Ambassador invitation failed",{user_id:created.user_id});await audit(pool,actor,"ambassador.invitation-failed",created.user_id);return {...created,email_status:"failed",warning:"Account created, invitation failed. Reset password to resend."};}
}

async function handler(req,res){
  const url=new URL(req.url,"http://localhost");
  const path=url.pathname;
  if(path==="/health/live"&&req.method==="GET")return json(res,200,{ok:true});
  if(path==="/health/ready"&&req.method==="GET"){
    if(!process.env.DATABASE_URL){
      return json(res,503,{ok:false,database:"unavailable",reason:"db_configuration_missing"});
    }
    try{
      await pool.query("SELECT 1");
      return json(res,200,{ok:true,database:"connected"});
    }catch(error){
      const reason=dbFailureCategory(error);
      // Never return connection strings, user names, passwords, hostnames or raw DB errors.
      console.error("Database readiness check failed", {reason,code:String(error?.code||"unknown")});
      return json(res,503,{ok:false,database:"unavailable",reason});
    }
  }
  if(!path.startsWith("/api/"))return req.method==="GET" ? serveFrontend(url,res) : json(res,405,{error:"Method not allowed"});
  // One-time, browser-based initial Admin setup. The activation code itself is never stored in GitHub.
  if(path==="/api/auth/initial-setup"&&req.method==="GET"){
    const result=await pool.query("SELECT 1 FROM s360_users WHERE role='admin' LIMIT 1");
    return json(res,200,{setupRequired:result.rowCount===0});
  }
  if(path==="/api/auth/initial-setup"&&req.method==="POST"){
    const ip=req.socket.remoteAddress||"unknown";
    const now=Date.now();
    const previous=initialSetupAttempts.get(ip)||{count:0,until:now+900000};
    const attempt=previous.until<=now?{count:0,until:now+900000}:previous;
    if(attempt.count>=5)throw fail(429,"Too many setup attempts. Try again later.");
    const data=await body(req);
    const displayName=assertValue(data.display_name,"Name");
    const login=assertValue(data.login,"Login").toLowerCase();
    const password=data.password;
    const activationCode=typeof data.activation_code==="string"?data.activation_code.trim():"";
    if(displayName.length<2||login.length<3||login.length>120||!/^[a-z0-9][a-z0-9._@-]*$/.test(login))throw fail(400,"Use a valid name and login (at least 3 characters).");
    if(typeof password!=="string"||password.length<12||password.length>128)throw fail(400,"Password must have 12-128 characters.");
    const providedHash=createHash("sha256").update(activationCode).digest();
    const expectedHash=Buffer.from(INITIAL_SETUP_CODE_SHA256,"hex");
    if(!activationCode||!timingSafeEqual(providedHash,expectedHash)){
      initialSetupAttempts.set(ip,{count:attempt.count+1,until:attempt.until});
      throw fail(403,"Invalid activation code.");
    }
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(360001)");
      const exists=await client.query("SELECT 1 FROM s360_users WHERE role='admin' LIMIT 1");
      if(exists.rowCount)throw fail(409,"Initial setup is already complete. Sign in.");
      const hash=await argon2.hash(password,{type:argon2.argon2id});
      const created=await client.query("INSERT INTO s360_users(login,password_hash,role,display_name,must_change_password) VALUES ($1,$2,'admin',$3,false) RETURNING id",[login,hash,displayName]);
      await audit(client,null,"admin.initial-setup",created.rows[0].id);
      await client.query("COMMIT");
      initialSetupAttempts.delete(ip);
      return json(res,201,{ok:true,login});
    }catch(err){await client.query("ROLLBACK");throw err;}
    finally{client.release();}
  }
  if(req.method==="POST"&&path==="/api/auth/login"){
    const data=await body(req),login=clean(data.login).toLowerCase(),password=data.password;
    if(!login||typeof password!=="string")throw fail(400,"Login and password are required");
    const q=await pool.query("SELECT id,login,role,status,display_name,password_hash,identity_provider,must_change_password,temporary_password_expires_at FROM s360_users WHERE login=$1",[login]);
    const user=q.rows[0];
    // Uniform invalid-login response; no account enumeration.
    if(!user||user.status!=="active"||user.identity_provider!=="local"||!user.password_hash||
       !(await argon2.verify(user.password_hash,password)))throw fail(401,"Invalid credentials");
    if(user.must_change_password && user.temporary_password_expires_at && new Date(user.temporary_password_expires_at)<new Date())throw fail(401,"Temporary password expired. Contact an administrator.");
    await pool.query("UPDATE s360_users SET last_login_at=now() WHERE id=$1",[user.id]);
    const token=randomBytes(32).toString("base64url");
    await pool.query("INSERT INTO s360_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",[sha(token),user.id]);
    const rp=(await pool.query("SELECT p.id,p.name,p.permissions,p.is_system FROM s360_users u LEFT JOIN s360_role_profiles p ON p.id=u.role_profile_id WHERE u.id=$1",[user.id])).rows[0]||{};
    return json(res,200,{token,expiresInSeconds:sessionHours*3600,user:{id:user.id,login:user.login,display_name:user.display_name,role:user.role,must_change_password:user.must_change_password,role_profile_id:rp.id,role_profile_name:rp.name,role_profile_system:rp.is_system??true,permissions:rp.permissions||roleBounds[user.role]}},{"set-cookie":cookieHeader(token,sessionHours*3600)});
  }
  if(path==="/api/auth/forgot-password"&&req.method==="POST"){
    const ip=req.socket.remoteAddress||"unknown",now=Date.now(),prior=passwordResetAttempts.get(ip)||{count:0,until:now+900000};
    const state=prior.until<now?{count:0,until:now+900000}:prior;
    if(state.count>=5)throw fail(429,"Too many requests");
    passwordResetAttempts.set(ip,{count:state.count+1,until:state.until});
    const input=await body(req),identifier=clean(input.identifier,254).toLowerCase();
    const generic={ok:true,message:"If this account exists, recovery has been requested."};
    if(!identifier)return json(res,200,generic);
    const q=await pool.query(`SELECT u.id,u.login,u.role,u.display_name,
      COALESCE(a.email_address,u.email_address,CASE WHEN position('@' in u.login)>0 THEN u.login ELSE NULL END) AS email_address
      FROM s360_users u LEFT JOIN s360_ambassadors a ON a.user_id=u.id
      WHERE u.status='active' AND u.identity_provider='local' AND
      (lower(u.login)=$1 OR lower(a.email_address)=$1 OR lower(u.email_address)=$1) LIMIT 1`,[identifier]);
    if(!q.rowCount)return json(res,200,generic);
    const user=q.rows[0];
    if(emailReady()){
      if(user.email_address){
        const token=randomBytes(32).toString("base64url");
        await pool.query("DELETE FROM s360_password_reset_tokens WHERE user_id=$1",[user.id]);
        await pool.query("INSERT INTO s360_password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 minutes')",[user.id,sha(token)]);
        try{await sendResetEmail({email:user.email_address,name:user.display_name,token});}
        catch(e){console.error("Recovery email failed",{user_id:user.id});}
      }
    }else if(canExposeUatPassword()){
      
      await transaction(async client=>{
        await client.query("SELECT id FROM s360_users WHERE id=$1 FOR UPDATE",[user.id]);
        const pending=await client.query("SELECT id FROM s360_uat_credential_handover WHERE user_id=$1 AND viewed_at IS NULL AND expires_at>now() LIMIT 1 FOR UPDATE",[user.id]);
        // Generate and encrypt the replacement immediately; do not activate it until reveal.
        const secret=encryptCredential(tempPassword(),user.id);
        if(pending.rowCount)await client.query("UPDATE s360_uat_credential_handover SET credential_encrypted=$2,requested_at=now(),expires_at=now()+interval '24 hours' WHERE id=$1",[pending.rows[0].id,secret]);
        else await client.query("INSERT INTO s360_uat_credential_handover(user_id,credential_encrypted,expires_at) VALUES($1,$2,now()+interval '24 hours')",[user.id,secret]);
        await audit(client,null,"ambassador.forgot-password.uat",user.id);
      });
    }
    return json(res,200,generic);
  }
  if(path==="/api/auth/confirm-reset"&&req.method==="POST"){
   const input=await body(req),token=clean(input.token,256),password=input.new_password;
   if(!/^[A-Za-z0-9_-]{40,}$/.test(token)||typeof password!=="string"||password.length<12||password.length>128)
     throw fail(400,"Invalid recovery token or new password");
   await transaction(async client=>{
     const row=await client.query(`SELECT t.user_id FROM s360_password_reset_tokens t
       JOIN s360_users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.used_at IS NULL
       AND t.expires_at>now() AND u.status='active' FOR UPDATE OF t`,[sha(token)]);
     if(!row.rowCount)throw fail(400,"Reset link invalid or expired");
     const uid=row.rows[0].user_id,hash=await argon2.hash(password,{type:argon2.argon2id});
     await client.query("UPDATE s360_users SET password_hash=$1,must_change_password=false,temporary_password_expires_at=null,password_changed_at=now(),updated_at=now() WHERE id=$2",[hash,uid]);
     await client.query("DELETE FROM s360_sessions WHERE user_id=$1",[uid]);
     await client.query("DELETE FROM s360_password_reset_tokens WHERE user_id=$1",[uid]);
     await audit(client,null,"user.self-reset",uid);
   });
   return json(res,200,{ok:true});
  }
  const actor=await actorFrom(req);
  if(actor.must_change_password&&!path.startsWith("/api/auth/"))throw fail(403,"Change your temporary password before accessing programme data");
  if(!path.startsWith("/api/auth/")&&!path.startsWith("/api/rbac/"))enforceProfile(actor,path,req.method,fail);
  if(await handleRoles({req,res,path,actor,pool,body,json,fail,audit,transaction}))return;
  if(path==="/api/auth/me"&&req.method==="GET")return json(res,200,{user:actor});
  if(path==="/api/uat/password-handovers"&&req.method==="GET"){
    if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin only");
    if(!canExposeUatPassword())return json(res,200,{items:[],delivery_mode:"email"});
    const q=await pool.query(`SELECT h.id,h.user_id,h.requested_at,h.expires_at,u.display_name,u.login,COALESCE(a.email_address,u.email_address) AS email_address
      FROM s360_uat_credential_handover h JOIN s360_users u ON u.id=h.user_id
      LEFT JOIN s360_ambassadors a ON a.user_id=u.id
      WHERE h.viewed_at IS NULL AND h.expires_at>now() AND ($1='admin' OR u.role='ambassador') ORDER BY h.requested_at DESC LIMIT 100`,[actor.role]);
    return json(res,200,{items:q.rows,delivery_mode:"manual"});
  }
  if(path.startsWith("/api/uat/password-handovers/")&&path.endsWith("/reveal")&&req.method==="POST"){
    if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin only");
    if(!canExposeUatPassword())throw fail(403,"UAT credential handover disabled");
    const id=path.split("/")[4];
    if(!/^[a-f0-9-]{36}$/.test(id))throw fail(400,"Invalid recovery reference");
    const result=await transaction(async client=>{
      const q=await client.query(`SELECT h.id,h.user_id,h.credential_encrypted,u.login,u.role,COALESCE(a.email_address,u.email_address) AS email_address
        FROM s360_uat_credential_handover h JOIN s360_users u ON u.id=h.user_id
        LEFT JOIN s360_ambassadors a ON a.user_id=u.id
        WHERE h.id=$1 AND h.viewed_at IS NULL AND h.expires_at>now() FOR UPDATE OF h`,[id]);
      if(!q.rowCount)throw fail(410,"Already viewed or expired");
      const record=q.rows[0];
      if(actor.role==="service"&&record.role!=="ambassador")throw fail(403,"Programme Leads may hand over Ambassador credentials only");
      const password=decryptCredential(record.credential_encrypted,record.user_id);
      const hash=await argon2.hash(password,{type:argon2.argon2id});
      await client.query("UPDATE s360_users SET password_hash=$1,must_change_password=true,temporary_password_expires_at=now()+interval '7 days',updated_at=now() WHERE id=$2",[hash,record.user_id]);
      await client.query("DELETE FROM s360_sessions WHERE user_id=$1",[record.user_id]);
      await client.query("DELETE FROM s360_password_reset_tokens WHERE user_id=$1",[record.user_id]);
      await client.query("UPDATE s360_uat_credential_handover SET viewed_at=now(),viewed_by=$1,credential_encrypted='' WHERE id=$2",[actor.id,id]);
      await audit(client,actor,"ambassador.uat-password-viewed",record.user_id);
      return {login:record.login,email:record.email_address,temporary_password:password};
    });
    return json(res,200,result);
  }

  if(path==="/api/auth/change-password"&&req.method==="POST"){
    const data=await body(req);
    if(typeof data.current_password!=="string"||typeof data.new_password!=="string"||data.new_password.length<12||data.new_password.length>128)throw fail(400,"Current password and a new password of 12-128 characters are required");
    if(data.current_password===data.new_password)throw fail(400,"New password must be different");
    const row=await pool.query("SELECT password_hash FROM s360_users WHERE id=$1 AND identity_provider='local'",[actor.id]);
    if(!row.rowCount||!await argon2.verify(row.rows[0].password_hash,data.current_password))throw fail(401,"Current password is incorrect");
    await transaction(async client=>{
      const hash=await argon2.hash(data.new_password,{type:argon2.argon2id});
      await client.query("UPDATE s360_users SET password_hash=$1,must_change_password=false,temporary_password_expires_at=null,password_changed_at=now(),updated_at=now() WHERE id=$2",[hash,actor.id]);
      await client.query("DELETE FROM s360_sessions WHERE user_id=$1 AND token_hash<>$2",[actor.id,sha(sessionToken(req))]);
      await audit(client,actor,"user.password-changed",actor.id);
    });
    return json(res,200,{ok:true,must_change_password:false});
  }
  if(actor.must_change_password)throw fail(403,"Password change required before using the application");
  if(path==="/api/auth/logout"&&req.method==="POST"){
    const token=sessionToken(req);
    await pool.query("DELETE FROM s360_sessions WHERE token_hash=$1",[sha(token)]);
    return json(res,200,{ok:true},{"set-cookie":cookieHeader("",0)});
  }
  if(path==="/api/users"&&req.method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Permission denied");
    const q=await pool.query("SELECT id,login,email_address,role,role_profile_id,status,display_name,identity_provider FROM s360_users ORDER BY created_at DESC LIMIT 500");
    return json(res,200,{items:q.rows});
  }
  if(path==="/api/users"&&req.method==="POST"){
    if(actor.role!=="admin")throw fail(403,"Permission denied");
    const data=await body(req),login=assertValue(data.login,"login").toLowerCase();
    const name=assertValue(data.display_name,"display_name"),role=data.role;
    const email=assertValue(data.email_address,"Email address").toLowerCase();
    if(email.length>254||!emailRE.test(email))throw fail(400,"Enter a valid email address");
    if(!["service","manager"].includes(role))throw fail(400,"Only Programme Leads and BU Leads may be created here");
    const newPassword=tempPassword();
    // Programme Lead has one fixed programme identity and unrestricted country coverage.
    const scopes=role==="service"?[{country:"*",business_unit:"SHARE",brand:"SHARE",store:"*"}]:(Array.isArray(data.scopes)?data.scopes:[]);
    if(!scopes.length||scopes.length>20)throw fail(400,"One or more organization scopes are required");
    for(const scope of scopes){
      if(!scopeColumns.every(k=>typeof scope[k]==="string"&&scope[k].trim()&&scope[k].length<=120))throw fail(400,"Each scope requires country, business_unit, brand and store");
    }
    return json(res,201,await transaction(async client=>{
      const roleProfile=await profileFor(client,data.role_profile_id,role,fail);
      const hash=await argon2.hash(newPassword,{type:argon2.argon2id});
      const u=await client.query("INSERT INTO s360_users(login,password_hash,role,display_name,must_change_password,temporary_password_expires_at,role_profile_id,email_address) VALUES($1,$2,$3,$4,true,now()+interval '7 days',$5,$6) RETURNING id",[login,hash,role,name,roleProfile.id,email]);
      const uid=u.rows[0].id;
      for(const scope of scopes)await client.query(
        "INSERT INTO s360_user_scopes(user_id,country,business_unit,brand,store) VALUES($1,$2,$3,$4,$5)",
        [uid,...scopeColumns.map(k=>scope[k].trim())]
      );
      if(canExposeUatPassword())await client.query("INSERT INTO s360_uat_credential_handover(user_id,credential_encrypted,expires_at) VALUES($1,$2,now()+interval '7 days')",[uid,encryptCredential(newPassword,uid)]);
      await audit(client,actor,"user.create",uid,{role,scopes,email_address:email});
      return {id:uid,login,role,email_status:canExposeUatPassword()?"queued_uat":"email_pending"};
    }));
  }
  const editUser=/^\/api\/users\/([a-f0-9-]{36})$/.exec(path);
  if(editUser&&req.method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const q=await pool.query("SELECT id,login,email_address,role,role_profile_id,status,display_name FROM s360_users WHERE id=$1",[editUser[1]]);
    if(!q.rowCount)throw fail(404,"User not found");
    const scope=await pool.query("SELECT country,business_unit,brand,store FROM s360_user_scopes WHERE user_id=$1",[editUser[1]]);
    return json(res,200,{user:q.rows[0],scopes:scope.rows});
  }
  if(editUser&&req.method==="PATCH"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const data=await body(req);
    const q=await pool.query("SELECT id,role,status,role_profile_id FROM s360_users WHERE id=$1",[editUser[1]]);
    if(!q.rowCount)throw fail(404,"User not found");
    if(q.rows[0].role==="admin")throw fail(403,"Administrator accounts require a separate privileged change process");
    const name=assertValue(data.display_name,"display_name");
    const role=data.role||q.rows[0].role;
    const status=data.status||q.rows[0].status;
    const email=assertValue(data.email_address,"Email address").toLowerCase();
    if(email.length>254||!emailRE.test(email))throw fail(400,"Enter a valid email address");
    if(!["service","manager"].includes(role)||!["active","inactive"].includes(status))throw fail(400,"Invalid lead role or status");
    const scopes=role==="service"?[{country:"*",business_unit:"SHARE",brand:"SHARE",store:"*"}]:(Array.isArray(data.scopes)?data.scopes:[]);
    if(scopes.length<1||scopes.length>20||scopes.some(x=>!scopeColumns.every(k=>typeof x[k]==="string"&&x[k].trim().length>0&&x[k].length<=120)))throw fail(400,"One or more valid organisation scopes are required");
    await transaction(async client=>{
      const roleProfile=await profileFor(client,data.role_profile_id||q.rows[0].role_profile_id,role,fail);
      await client.query("UPDATE s360_users SET display_name=$1,role=$2,status=$3,role_profile_id=$5,email_address=$6,updated_at=now() WHERE id=$4",[name,role,status,editUser[1],roleProfile.id,email]);
      await client.query("DELETE FROM s360_user_scopes WHERE user_id=$1",[editUser[1]]);
      for(const x of scopes)await client.query("INSERT INTO s360_user_scopes(user_id,country,business_unit,brand,store) VALUES($1,$2,$3,$4,$5)",
        [editUser[1],...scopeColumns.map(k=>x[k].trim())]);
      await client.query("DELETE FROM s360_sessions WHERE user_id=$1",[editUser[1]]);
      await audit(client,actor,"user.update",editUser[1],{role,status,scopes,email_address:email});
    });
    return json(res,200,{ok:true});
  }
  if(path==="/api/users/reset-password"&&req.method==="POST"){
   if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin required");

   const data=await body(req),row=await pool.query(`SELECT u.id,u.login,u.role,u.display_name,COALESCE(a.email_address,u.email_address) AS email_address FROM s360_users u
      LEFT JOIN s360_ambassadors a ON a.user_id=u.id WHERE u.id=$1 OR a.id=$1`,[data.user_id||data.ambassador_id]);
   if(!row.rowCount)throw fail(404,"User not found");
   const person=row.rows[0];
   if(actor.role==="service"&&person.role!=="ambassador")throw fail(403,"Programme Leads may reset Ambassador accounts only");
   if(canExposeUatPassword()){
     await transaction(async client=>{
       await client.query("SELECT id FROM s360_users WHERE id=$1 FOR UPDATE",[person.id]);
       const pending=await client.query("SELECT id FROM s360_uat_credential_handover WHERE user_id=$1 AND viewed_at IS NULL AND expires_at>now() FOR UPDATE",[person.id]);
       const secret=encryptCredential(tempPassword(),person.id);
       if(pending.rowCount)await client.query("UPDATE s360_uat_credential_handover SET credential_encrypted=$2,requested_at=now(),expires_at=now()+interval '24 hours' WHERE id=$1",[pending.rows[0].id,secret]);
       else await client.query("INSERT INTO s360_uat_credential_handover(user_id,credential_encrypted,expires_at) VALUES($1,$2,now()+interval '24 hours')",[person.id,secret]);
       await audit(client,actor,"ambassador.password-reset.queued",person.id);
     });
     return json(res,200,{ok:true,email_status:"queued_uat",login:person.login});
   }
   if(!person.email_address)throw fail(400,"Email not registered");
   const password=tempPassword();
   await transaction(async client=>{
      const hash=await argon2.hash(password,{type:argon2.argon2id});
      await client.query("UPDATE s360_users SET password_hash=$1,must_change_password=true,temporary_password_expires_at=now()+interval '7 days',updated_at=now() WHERE id=$2",[hash,person.id]);
      await client.query("DELETE FROM s360_sessions WHERE user_id=$1",[person.id]);
      await client.query("DELETE FROM s360_password_reset_tokens WHERE user_id=$1",[person.id]);
      await audit(client,actor,"user.password-reset",person.id);
   });
   try{await sendWelcomeEmail({email:person.email_address,name:person.display_name,login:person.login,password});return json(res,200,{ok:true,email_status:"accepted"});}
   catch(e){return json(res,503,{error:"Password reset saved, but notification failed. Retry password reset."});}
  }
  // Submission identity and scope are derived from the server session, never browser form metadata.
  const fileMatch=/^\/api\/submissions\/([a-f0-9-]{36})\/files(?:\/([a-f0-9-]{36}))?$/.exec(path);
  if(fileMatch){
    const record=await pool.query("SELECT s.id,a.user_id,a.country,a.business_unit,a.brand,a.store FROM s360_submissions s JOIN s360_ambassadors a ON a.id=s.ambassador_id WHERE s.id=$1",[fileMatch[1]]);
    if(!record.rowCount)throw fail(404,"Submission not found");
    const scopes=await getScopes(pool,actor);
    if(!mayReadAmbassador(actor,scopes,record.rows[0]))throw fail(403,"Permission denied");
    if(req.method==="POST"&&!fileMatch[2]){
      if(actor.role!=="ambassador"||record.rows[0].user_id!==actor.id)throw fail(403,"Only the submitting Ambassador can attach evidence");
      const input=await body(req,8*1024*1024);
      const filename=clean(input.filename,150);
      const mime=clean(input.mime_type,80);
      const allowed=new Set(["image/jpeg","image/png","image/webp","application/pdf"]);
      if(!filename||!allowed.has(mime)||typeof input.base64!=="string"||input.base64.length>7500000)throw fail(400,"Unsupported or oversized evidence");
      const content=Buffer.from(input.base64,"base64");
      if(!content.length||content.length>5*1024*1024||content.toString("base64")!==input.base64.replace(/\s/g,""))throw fail(400,"Evidence must be valid base64 and at most 5 MiB");
      const signature=mime==="application/pdf"?content.subarray(0,5).toString()==="%PDF-":
        mime==="image/png"?content.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
        mime==="image/jpeg"?content[0]===255&&content[1]===216&&content[2]===255:
        content.subarray(0,4).toString()==="RIFF"&&content.subarray(8,12).toString()==="WEBP";
      if(!signature)throw fail(400,"File contents do not match the declared file type");
      const result=await pool.query(`INSERT INTO s360_submission_files(submission_id,storage_key,filename,mime_type,byte_size,file_data,sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,filename,mime_type,byte_size`,
        [record.rows[0].id,"postgresql",filename,mime,content.length,content,sha(content)]);
      return json(res,201,{item:result.rows[0]});
    }
    if(req.method==="GET"&&fileMatch[2]){
      const file=await pool.query("SELECT filename,mime_type,file_data FROM s360_submission_files WHERE submission_id=$1 AND id=$2",[fileMatch[1],fileMatch[2]]);
      if(!file.rowCount)throw fail(404,"Evidence not found");
      const f=file.rows[0],safeName=String(f.filename).replace(/[^a-zA-Z0-9._-]/g,"_");
      res.writeHead(200,{"content-type":"application/octet-stream","content-disposition":'attachment; filename="'+safeName+'"',"cache-control":"no-store","x-content-type-options":"nosniff"});
      return res.end(f.file_data);
    }
    return json(res,405,{error:"Method not allowed"});
  }
  const submissionEdit=/^\/api\/submissions\/([a-f0-9-]{36})$/.exec(path);
  if(submissionEdit&&req.method==="PATCH"){
    const q=await pool.query("SELECT s.*,a.user_id FROM s360_submissions s JOIN s360_ambassadors a ON a.id=s.ambassador_id WHERE s.id=$1",[submissionEdit[1]]);
    if(!q.rowCount)throw fail(404,"Submission not found");
    const record=q.rows[0],scopes=await getScopes(pool,actor);
    if(!mayReadAmbassador(actor,scopes,record))throw fail(403,"Permission denied");
    const data=await body(req);
    if(actor.role==="ambassador"&&record.user_id!==actor.id)throw fail(403,"Permission denied");
    if(actor.role==="ambassador"&&!["closed","submitted"].includes(String(data.status||"").toLowerCase()))throw fail(403,"Only closing or resubmitting your own form is permitted");
    const status=String(data.status||record.status).toLowerCase().includes("closed")?"closed":
      String(data.status||record.status).toLowerCase();
    if(!["submitted","under_review","verified","rejected","closed"].includes(status))throw fail(400,"Invalid submission status");
    const additional=data.data&&typeof data.data==="object"&&!Array.isArray(data.data)?data.data:{};
    const answers={...record.answers,...additional};
    if(JSON.stringify(answers).length>24000)throw fail(413,"Form too large");
    const updated=await transaction(async client=>{
      const result=await client.query("UPDATE s360_submissions SET status=$1,answers=$2,updated_at=now() WHERE id=$3 RETURNING id,status,answers,updated_at",
        [status,JSON.stringify(answers),record.id]);
      await client.query("INSERT INTO s360_submission_reviews(submission_id,reviewer_id,previous_status,new_status,notes) VALUES($1,$2,$3,$4,$5)",
        [record.id,actor.id,record.status,status,null]);
      await audit(client,actor,"submission.update",actor.id,{submission_id:record.id,status});
      return result.rows[0];
    });
    return json(res,200,{item:updated});
  }
  if(path==="/api/submissions"&&req.method==="GET"){
    const ids=await visibleAmbassadorIds(pool,actor);
    const result=await pool.query(`SELECT s.id,s.form_key,s.form_version,s.status,s.answers,s.activity_at,s.received_at,
        s.country,s.business_unit,s.brand,s.store,s.ambassador_id,a.share_ambassador_id,a.share_membership_id,a.user_id,d.state AS delivery_state,d.crm_reference
      FROM s360_submissions s JOIN s360_ambassadors a ON a.id=s.ambassador_id
      LEFT JOIN s360_manual_transaction_delivery d ON d.submission_id=s.id
      WHERE s.ambassador_id=ANY($1::uuid[])
      ORDER BY s.activity_at DESC LIMIT 500`,[ids]);
    return json(res,200,{items:result.rows});
  }
  if(path==="/api/submissions"&&req.method==="POST"){
    if(actor.role!=="ambassador")throw fail(403,"Only Ambassador accounts can submit programme forms");
    const input=await body(req);
    const key=clean(input.form_key,80);
    if(!key||!/^[a-z0-9-]+$/.test(key))throw fail(400,"Invalid form type");
    const answers=input.answers;
    if(!answers||typeof answers!=="object"||Array.isArray(answers))throw fail(400,"Form answers must be an object");
    if(JSON.stringify(answers).length>24000)throw fail(413,"Form too large");
    const at=input.activity_at?new Date(input.activity_at):new Date();
    if(Number.isNaN(at.getTime())||at.getTime()>Date.now()+86400000)throw fail(400,"Invalid activity date");
    const row=await pool.query("SELECT * FROM s360_ambassadors WHERE user_id=$1",[actor.id]);
    if(!row.rowCount)throw fail(403,"Ambassador profile missing");
    const a=row.rows[0];
    return json(res,201,await transaction(async client=>{
      const available=await client.query("SELECT form_version FROM s360_form_definitions WHERE form_key=$1 AND enabled=true",[key]);
      if(!available.rowCount)throw fail(400,"Form is not enabled");
      const created=await client.query(`INSERT INTO s360_submissions
        (form_key,form_version,ambassador_id,created_by,activity_at,answers,country,business_unit,brand,store)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,status,activity_at`,
        [key,available.rows[0].form_version,a.id,actor.id,at.toISOString(),JSON.stringify(answers),a.country,a.business_unit,a.brand,a.store]);
      const sub=created.rows[0];
      if(key==="manual-transaction"){
        const routing=await client.query("SELECT crm_enabled,fallback_enabled,fallback_email FROM s360_manual_transaction_routing WHERE id=1");
        const config=routing.rows[0];
        // A pending fallback is a queue state, NOT evidence that an email was delivered.
        const state=config?.crm_enabled?"pending_crm":
          config?.fallback_enabled&&config?.fallback_email?"fallback_pending":"manual_attention";
        await client.query("INSERT INTO s360_manual_transaction_delivery(submission_id,state,last_error_code) VALUES($1,$2,$3)",
          [sub.id,state,state==="manual_attention"?"routing_not_configured":state==="fallback_pending"?"crm_not_connected":null]);
      }
      await client.query("INSERT INTO s360_activity_events(ambassador_id,event_type,activity_at,submission_id,eligible,eligibility_reason) VALUES($1,$2,$3,$4,false,$5)",
        [a.id,key,at.toISOString(),sub.id,"Pending approved scoring/verification rules"]);
      await audit(client,actor,"submission.create",actor.id,{submission_id:sub.id,form_key:key});
      return {submission:sub};
    }));
  }
  if(path.startsWith("/api/core/")){
    const handled=await handleCore({req,res,url,path,actor,pool,json,body,fail,audit});
    if(handled===false)return json(res,404,{error:"Not found"});
    return;
  }
  // Requests are nominations, never credentials. Only Admin can approve and issue a password.
  if(path==="/api/ambassador-requests"&&req.method==="GET"){
    if(!["admin","service","manager"].includes(actor.role))throw fail(403,"Permission denied");
    const q=await pool.query(`SELECT r.*,u.display_name AS requested_by_name,
      d.display_name AS decided_by_name,a.share_ambassador_id,
      au.display_name AS existing_ambassador_name
      FROM s360_ambassador_requests r
      JOIN s360_users u ON u.id=r.requested_by
      LEFT JOIN s360_users d ON d.id=r.decided_by
      LEFT JOIN s360_ambassadors a ON a.id=r.ambassador_id
      LEFT JOIN s360_users au ON au.id=a.user_id
      ORDER BY r.requested_at DESC LIMIT 500`);
    const scopes=await getScopes(pool,actor);
    const items=actor.role==="manager"?q.rows.filter(r=>matchesScope(scopes,r)):q.rows;
    return json(res,200,{items});
  }
  // Legacy nomination/approval endpoints are read-only after v0.14.6.
  // Existing request history remains available, but new accounts use Programme Lead provisioning.
  if((path==="/api/ambassador-requests"&&req.method!=="GET")||
     (path.startsWith("/api/ambassador-requests/")&&
       (path.endsWith("/approve")||path.endsWith("/reject"))))
    throw fail(410,"Approval queue retired. Programme Lead creates accounts directly.");
  if(path==="/api/ambassadors"&&req.method==="GET"){
    const ids=await visibleAmbassadorIds(pool,actor);
    const q=await pool.query(`SELECT a.*,u.display_name,u.login,u.status,u.must_change_password,u.role_profile_id FROM s360_ambassadors a
      JOIN s360_users u ON u.id=a.user_id WHERE a.id=ANY($1::uuid[])
      ORDER BY a.created_at DESC LIMIT 500`,[ids]);
    return json(res,200,{items:q.rows});
  }
  if(path==="/api/ambassadors"&&req.method==="POST"){
   if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin required");
   return json(res,201,await provisionAmbassador(actor,await body(req)));
  }
  if(path==="/api/ambassadors/bulk"&&req.method==="POST"){
   if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin required");
   const data=await body(req,300000);
   if(!Array.isArray(data.items)||!data.items.length||data.items.length>100)throw fail(400,"Provide 1-100 records");
   const seen=new Set(),errors=[];
   for(let i=0;i<data.items.length;i++){try{
     const p=normalizeProfile(data.items[i]);assertValue(data.items[i].display_name,"Full name");assertValue(data.items[i].brand,"Brand");assertValue(data.items[i].store,"Store / Mall Location");
     if(seen.has(p.email_address))throw fail(400,"Duplicate email in upload");seen.add(p.email_address);
   }catch(e){errors.push({row:i+2,error:e.message});}}
   if(errors.length)return json(res,422,{errors});
   const results=[];
   for(let i=0;i<data.items.length;i++){try{const result=await provisionAmbassador(actor,data.items[i]);results.push({row:i+2,ok:true,login:result.ambassador.share_ambassador_id,email_status:result.email_status,...(result.temporary_password?{temporary_password:result.temporary_password}:{}),email:data.items[i].email_address});}
    catch(e){results.push({row:i+2,ok:false,error:e.message});}}
   return json(res,207,{results,created:results.filter(x=>x.ok).length});
  }
  const match=/^\/api\/ambassadors\/([a-f0-9-]{36})(?:\/(deactivate|activate))?$/.exec(path);
  if(match){
    const id=match[1],action=match[2];
    const q=await pool.query("SELECT a.*,u.status,u.display_name,u.login,u.role_profile_id FROM s360_ambassadors a JOIN s360_users u ON u.id=a.user_id WHERE a.id=$1",[id]);
    if(!q.rowCount)throw fail(404,"Ambassador not found");
    const ambassador=q.rows[0],scopes=await getScopes(pool,actor);
    if(req.method==="GET"&&!action){
      if(!mayReadAmbassador(actor,scopes,ambassador))throw fail(403,"Permission denied");
      return json(res,200,{ambassador});
    }
    if(req.method==="PATCH"&&!action){
      if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin required");
      const input=await body(req);
      const updatedProfile=normalizeProfile({...ambassador,...input});
      if(!["admin","service"].includes(actor.role)&&!matchesScope(scopes,updatedProfile))throw fail(403,"Cannot transfer an Ambassador outside your authorised scope");
      const name=assertValue(input.display_name||ambassador.display_name,"display_name");
      await transaction(async client=>{
        await client.query(`UPDATE s360_ambassadors SET employer=$1,business_unit=$2,brand=$3,store=$4,country=$5,
          external_staff_id=$6,manager_name=$7,share_membership_id=$8,email_address=$10,employment_type=$11,updated_at=now() WHERE id=$9`,
          [updatedProfile.employer,updatedProfile.business_unit,updatedProfile.brand,updatedProfile.store,updatedProfile.country,
          updatedProfile.external_staff_id,updatedProfile.manager_name,updatedProfile.share_membership_id,id,updatedProfile.email_address,updatedProfile.employment_type]);
        const profile=await profileFor(client,input.role_profile_id||ambassador.role_profile_id,"ambassador",fail);
         await client.query("UPDATE s360_users SET display_name=$1,role_profile_id=$3,updated_at=now() WHERE id=$2",[name,ambassador.user_id,profile.id]);
        await client.query("DELETE FROM s360_sessions WHERE user_id=$1",[ambassador.user_id]);
        await audit(client,actor,"ambassador.update",ambassador.user_id,{ambassadorId:id,from:{country:ambassador.country,business_unit:ambassador.business_unit,brand:ambassador.brand,store:ambassador.store},to:updatedProfile});
      });
      return json(res,200,{ok:true});
    }
    if(req.method==="POST"&&action){
      if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin required");
      await transaction(async client=>{
        await client.query("UPDATE s360_users SET status=$1,updated_at=now() WHERE id=$2",[action==="activate"?"active":"inactive",ambassador.user_id]);
        await client.query("DELETE FROM s360_sessions WHERE user_id=$1",[ambassador.user_id]);
        await audit(client,actor,"ambassador."+action,ambassador.user_id);
      });
      return json(res,200,{ok:true,status:action==="activate"?"active":"inactive"});
    }
  }
  return json(res,404,{error:"Not found"});
}
const server=http.createServer(async(req,res)=>{
  try{await handler(req,res);}
  catch(e){
    if(e.code==="23505")return json(res,409,{error:"Login or SHARE Ambassador ID already exists"});
    if(e.code==="23503")return json(res,400,{error:"Invalid reference"});
    if(!e.status)console.error("API error",e);
    return json(res,e.status||500,{error:e.status?e.message:"Internal server error"});
  }
});
await runMigrations();
await bootstrap();
server.listen(port,"0.0.0.0",()=>console.log(`SHARE Service360 API listening on ${port}`));
process.on("SIGTERM",()=>server.close(()=>pool.end()));
