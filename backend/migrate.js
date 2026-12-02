import {readFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import pg from "pg";

if(!process.env.DATABASE_URL)throw new Error("DATABASE_URL is required for migration");
const sqlDir=new URL("./sql/",import.meta.url);
const client=new pg.Client({
  connectionString:process.env.DATABASE_URL,
  ssl:process.env.PG_SSL==="require"?{rejectUnauthorized:true}:undefined
});
const checksum=content=>createHash("sha256").update(content).digest("hex");
let locked=false;
try{
  await client.connect();
  await client.query("SELECT pg_advisory_lock(360002)");
  locked=true;
  await client.query(`CREATE TABLE IF NOT EXISTS s360_schema_migrations (
    filename text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const names=(await readdir(sqlDir))
    .filter(name=>/^\d{3}_[a-z0-9_-]+\.sql$/.test(name))
    .sort();
  if(!names.length)throw new Error("No SQL migrations available");
  for(const name of names){
    const content=await readFile(new URL(name,sqlDir),"utf8");
    const hash=checksum(content);
    const existing=await client.query("SELECT checksum FROM s360_schema_migrations WHERE filename=$1",[name]);
    if(existing.rowCount){
      if(existing.rows[0].checksum!==hash)throw new Error("Applied migration changed: "+name);
      console.log("Already applied:",name);
      continue;
    }
    // The existing SQL files have their own BEGIN/COMMIT transactions.
    await client.query(content);
    await client.query("INSERT INTO s360_schema_migrations(filename,checksum) VALUES($1,$2)",[name,hash]);
    console.log("Applied SHARE Service360 migration:",name);
  }
  console.log("SHARE Service360 migrations completed");
}finally{
  if(locked)await client.query("SELECT pg_advisory_unlock(360002)").catch(()=>{});
  await client.end();
}
