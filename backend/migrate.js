import {readFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import pg from "pg";

/**
 * Safe additive schema upgrades. Uses the existing DATABASE_URL, no Helm changes.
 * The DB account must have CREATE/ALTER rights for the initial UAT bootstrap.
 * Applied migrations are versioned, checksummed and serialized across pods.
 */
const checksum=value=>createHash("sha256").update(value).digest("hex");
export async function runMigrations(){
  if(!process.env.DATABASE_URL)throw new Error("DATABASE_URL is required");
  const client=new pg.Client({connectionString:process.env.DATABASE_URL,
    ssl:process.env.PG_SSL==="require"?{rejectUnauthorized:true}:undefined});
  const folder=new URL("./sql/",import.meta.url);
  let locked=false;
  try{
    await client.connect();
    await client.query("SELECT pg_advisory_lock(360002)");
    locked=true;
    await client.query(`CREATE TABLE IF NOT EXISTS s360_schema_migrations (
      filename text PRIMARY KEY,checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const names=(await readdir(folder)).filter(x=>/^\d{3,4}_[a-z0-9_-]+\.sql$/.test(x)).sort((a,b)=>Number(a.split("_")[0])-Number(b.split("_")[0]));
    if(!names.length)throw new Error("No SQL migrations found");
    for(const name of names){
      const sql=await readFile(new URL(name,folder),"utf8");
      const hash=checksum(sql);
      const old=await client.query("SELECT checksum FROM s360_schema_migrations WHERE filename=$1",[name]);
      if(old.rowCount){
        if(old.rows[0].checksum!==hash)throw new Error("Already-applied SQL migration changed: "+name);
        continue;
      }
      // Existing migrations contain standalone BEGIN/COMMIT; normalize to a
      // single atomic migration+checksum transaction.
      const cleaned=sql.replace(/^\s*BEGIN\s*;\s*$/gmi,"").replace(/^\s*COMMIT\s*;\s*$/gmi,"");
      await client.query("BEGIN");
      try{
        await client.query(cleaned);
        await client.query("INSERT INTO s360_schema_migrations(filename,checksum) VALUES($1,$2)",[name,hash]);
        await client.query("COMMIT");
        console.log("Applied migration",name);
      }catch(e){await client.query("ROLLBACK");throw e;}
    }
    console.log("SHARE Service360 database schema ready");
  }finally{
    if(locked)await client.query("SELECT pg_advisory_unlock(360002)").catch(()=>{});
    await client.end();
  }
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]){
  await runMigrations();
}
