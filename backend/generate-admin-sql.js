/**
 * One-time UAT bootstrap; no Helm/Vault changes or unauthenticated setup API.
 * Run locally after npm install in backend:
 *   node generate-admin-sql.js uat-admin
 * Then run ONLY the emitted INSERT in corporate pgAdmin Query Tool.
 * The temporary password is printed once; store it in an approved password manager.
 */
import {randomBytes} from "node:crypto";
import argon2 from "argon2";
const login=String(process.argv[2]||"uat-admin").trim().toLowerCase();
if(!/^[a-z0-9][a-z0-9._-]{2,79}$/.test(login))throw Error("Use a 3–80 character login, letters, numbers, dots, underscores or hyphens");
const password=randomBytes(24).toString("base64url");
const hash=await argon2.hash(password,{type:argon2.argon2id});
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
console.log("Temporary Admin login:",login);
console.log("Temporary Admin password:",password);
console.log("\nExecute this statement in pgAdmin AFTER the 001–006 migrations have been applied:\n");
console.log(`INSERT INTO s360_users(login,password_hash,role,status,display_name,identity_provider,must_change_password,temporary_password_expires_at)
SELECT ${quote(login)},${quote(hash)},'admin','active','UAT Platform Administrator','local',true,now()+interval '7 days'
WHERE NOT EXISTS (SELECT 1 FROM s360_users WHERE role='admin');`);
console.log("\nPassword change will be required at first sign-in. Do not commit the generated SQL or temporary password.");
