import {matchesScope} from "./access.js";

const listLimit=1000;
const validUUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPROVED_AMBASSADOR_SCORE_DEFAULTS=Object.freeze({campaignThreshold:75,broadcastThreshold:80,feedbackMonthlyThreshold:2,wallMonthlyThreshold:1});
const short=(x,n=200)=>typeof x==="string"?x.trim().slice(0,n):"";
const hasRole=(a,...roles)=>roles.includes(a.role);
async function scopesFor(pool,actor) {
  if(hasRole(actor,"admin","service","ambassador"))return [];
  const result=await pool.query("SELECT country,business_unit,brand,store FROM s360_user_scopes WHERE user_id=$1",[actor.id]);
  return result.rows;
}
async function visibleAmbassadors(pool,actor) {
  const scopes=await scopesFor(pool,actor);
  if(actor.role==="ambassador"){
    const own=await pool.query("SELECT a.*,u.display_name,u.last_login_at,u.status FROM s360_ambassadors a JOIN s360_users u ON u.id=a.user_id WHERE a.user_id=$1",[actor.id]);
    return own.rows;
  }
  if(hasRole(actor,"admin","service")){
    const q=await pool.query("SELECT a.*,u.display_name,u.last_login_at,u.status FROM s360_ambassadors a JOIN s360_users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 10000");
    return q.rows;
  }
  const q=await pool.query(`SELECT a.*,u.display_name,u.last_login_at,u.status
    FROM s360_ambassadors a JOIN s360_users u ON u.id=a.user_id
    WHERE EXISTS (SELECT 1 FROM s360_user_scopes x WHERE x.user_id=$1
      AND (x.country='*' OR x.country=a.country)
      AND (x.business_unit='*' OR x.business_unit=a.business_unit)
      AND (x.brand='*' OR x.brand=a.brand)
      AND (x.store='*' OR x.store=a.store))
    ORDER BY a.created_at DESC LIMIT 10000`,[actor.id]);
  return q.rows;
}
async function accessibleIds(pool,actor){
  return (await visibleAmbassadors(pool,actor)).map(a=>a.id);
}
const idsToSet=arr=>new Set(arr.map(String));
export async function visibleAmbassadorIds(pool,actor){return accessibleIds(pool,actor);}
function audienceOK(audience, ambassador) {
  if(audience==="All Ambassadors")return true;
  if(audience==="Entertainment UAE")return ambassador.business_unit==="Entertainment"&&ambassador.country==="UAE";
  if(audience.startsWith("Brand:"))return ambassador.brand===audience.slice(6);
  if(audience.startsWith("Store:"))return ambassador.store===audience.slice(6);
  if(audience.startsWith("Country:"))return ambassador.country===audience.slice(8);
  if(audience.startsWith("BU:"))return ambassador.business_unit===audience.slice(3);
  // Never silently target "Selected Brand" or "Selected Store" without a selected value.
  return false;
}
async function communicationStats(pool,ids){
  const result=await pool.query(`SELECT a.communication_id,count(DISTINCT a.ambassador_id)::int AS sent,
    count(DISTINCT r.ambassador_id)::int AS participated
    FROM s360_communication_audience a
    LEFT JOIN s360_communication_responses r ON r.communication_id=a.communication_id AND r.ambassador_id=a.ambassador_id
    WHERE a.ambassador_id=ANY($1::uuid[])
    GROUP BY a.communication_id`,[ids]);
  return new Map(result.rows.map(x=>[String(x.communication_id),x]));
}
function legacyComm(c,participated=0,sent=0) {
  return {id:c.id,type:c.kind==="campaign"?"Campaign":"Broadcast",title:c.title,
    message:c.body,createdAt:c.created_at,status:c.status==="published"?"Live":c.status,
    audience:c.audience||"All Ambassadors",sent,participated,rate:sent?Math.round(100*participated/sent):0,
    publisherRole:c.publisher_role||"service",start:c.starts_at,end:c.ends_at};
}
const sendError=(fail,message,status=400)=>{throw fail(status,message)};
export async function handleCore({req,res,url,path,actor,pool,json,body,fail,audit}) {
  const method=req.method;
  if(path==="/api/core/notifications/read"&&method==="GET"){
    if(actor.role!=="ambassador")throw fail(403,"Ambassador only");
    const own=(await visibleAmbassadors(pool,actor))[0];
    const q=await pool.query("SELECT communication_id FROM s360_notification_reads WHERE ambassador_id=$1",[own?.id||null]);
    return json(res,200,{ids:q.rows.map(x=>x.communication_id)});
  }
  const readNotification=/^\/api\/core\/notifications\/([0-9a-f-]{36})\/read$/i.exec(path);
  if(readNotification&&method==="POST"){
    if(actor.role!=="ambassador")throw fail(403,"Ambassador only");
    const own=(await visibleAmbassadors(pool,actor))[0];
    if(!own)throw fail(403,"Ambassador profile missing");
    const id=readNotification[1];
    const assigned=await pool.query("SELECT 1 FROM s360_communication_audience WHERE communication_id=$1 AND ambassador_id=$2",[id,own.id]);
    if(!assigned.rowCount)throw fail(403,"Notification is not assigned to you");
    await pool.query("INSERT INTO s360_notification_reads(communication_id,ambassador_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,own.id]);
    return json(res,200,{ok:true});
  }
  if(path==="/api/core/bootstrap"&&method==="GET"){
    const visible=await visibleAmbassadors(pool,actor);
    const ids=visible.map(a=>a.id);
    const own=visible.find(a=>a.user_id===actor.id)||null;
    const [submissions,comms,training]=await Promise.all([
      pool.query("SELECT s.id,s.form_key,s.status,s.answers,s.activity_at,s.received_at,s.ambassador_id,a.share_ambassador_id,a.share_membership_id,a.user_id,a.country,a.business_unit,a.brand,a.store,d.state AS delivery_state,d.crm_reference FROM s360_submissions s JOIN s360_ambassadors a ON a.id=s.ambassador_id LEFT JOIN s360_manual_transaction_delivery d ON d.submission_id=s.id WHERE s.ambassador_id=ANY($1::uuid[]) ORDER BY s.activity_at DESC LIMIT 10000",[ids]),
      pool.query("SELECT c.*,count(distinct ca.ambassador_id)::int AS sent,count(distinct cr.ambassador_id)::int AS participated FROM s360_communications c LEFT JOIN s360_communication_audience ca ON ca.communication_id=c.id LEFT JOIN s360_communication_responses cr ON cr.communication_id=c.id GROUP BY c.id ORDER BY c.created_at DESC LIMIT 1000"),
      actor.role==="ambassador"
        ? pool.query("SELECT t.* FROM s360_training_events t JOIN s360_training_participation p ON p.event_id=t.id WHERE p.ambassador_id=$1 ORDER BY t.created_at DESC LIMIT 1000",[own?.id||null])
        : hasRole(actor,"admin","service")
          ? pool.query("SELECT * FROM s360_training_events ORDER BY created_at DESC LIMIT 1000")
          : pool.query("SELECT * FROM s360_training_events WHERE created_by=$1 ORDER BY created_at DESC LIMIT 1000",[actor.id])
    ]);
    const allow=idsToSet(ids);
    const myCommunicationIds=actor.role==="ambassador"?
      idsToSet((await pool.query("SELECT communication_id FROM s360_communication_audience WHERE ambassador_id=$1",[own?.id||null])).rows.map(x=>x.communication_id)):
      null;
    const items=submissions.rows.filter(x=>allow.has(String(x.ambassador_id))).slice(0,listLimit);
    const scopedCommunicationStats=await communicationStats(pool,ids);
    const communicationItems=comms.rows.filter(c=>actor.role==="ambassador"
      ? myCommunicationIds.has(String(c.id))
      : hasRole(actor,"admin","service")||scopedCommunicationStats.has(String(c.id))||c.created_by===actor.id)
      .map(c=>{const stat=scopedCommunicationStats.get(String(c.id))||{sent:0,participated:0};
        return legacyComm(c,stat.participated,stat.sent);});
    return json(res,200,{user:actor,ambassador:own,ambassadors:visible,submissions:items.map(x=>({
      submissionId:x.id,type:x.form_key,status:x.status,createdAt:x.received_at,activityAt:x.activity_at,
      context:{userId:x.user_id,staffId:x.share_ambassador_id,loginId:x.share_ambassador_id,shareId:x.share_membership_id||"",country:x.country,businessUnit:x.business_unit,brand:x.brand,store:x.store},
      data:x.answers,deliveryState:x.delivery_state,crmReference:x.crm_reference
    })),communications:communicationItems,training:training.rows});
  }
  if(path==="/api/core/communications"&&method==="GET"){
    const all=await pool.query("SELECT * FROM s360_communications ORDER BY created_at DESC LIMIT 1000");
    const visible=await accessibleIds(pool,actor);
    const stats=await communicationStats(pool,visible);
    const items=all.rows.filter(c=>hasRole(actor,"admin","service")
      ||stats.has(String(c.id))||(actor.role!=="ambassador"&&c.created_by===actor.id))
      .map(c=>{const row=stats.get(String(c.id))||{sent:0,participated:0};
        return legacyComm(c,row.participated,row.sent);});
    return json(res,200,{items});
  }
  if(path==="/api/core/communications"&&method==="POST"){
    if(!hasRole(actor,"admin","service","manager"))throw fail(403,"Permission denied");
    const data=await body(req);
    const kind=data.type==="Campaign"?"campaign":data.type==="Broadcast"?"broadcast":null;
    if(!kind||!short(data.title,200)||!short(data.message,4000))throw fail(400,"Type, title and message are required");
    const audience=short(data.audience||"All Ambassadors");
    const visible=await visibleAmbassadors(pool,actor);
    if(!["All Ambassadors","Entertainment UAE"].includes(audience)&&!(/^(Brand|Store|Country|BU):.{1,120}$/.test(audience)))throw fail(400,"Select an explicit audience");
    const matched=visible.filter(a=>a.status==='active'&&audienceOK(audience,a));
    if(!matched.length)throw fail(400,"No eligible Ambassadors in your permitted scope");
    const start=data.start?new Date(data.start):null,end=data.end?new Date(data.end):null;
    if((start&&Number.isNaN(start.getTime()))||(end&&Number.isNaN(end.getTime())))throw fail(400,"Invalid campaign dates");
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const result=await client.query(`INSERT INTO s360_communications(kind,title,body,status,created_by,published_at,starts_at,ends_at,audience,publisher_role)
         VALUES($1,$2,$3,'published',$4,now(),$5,$6,$7,$8) RETURNING *`,
        [kind,short(data.title,200),short(data.message,4000),actor.id,start,end,audience,actor.role]);
      const c=result.rows[0];
      for(const a of matched)await client.query("INSERT INTO s360_communication_audience(communication_id,ambassador_id) VALUES($1,$2)",[c.id,a.id]);
      await audit(client,actor,"communication.publish",actor.id,{communication_id:c.id,recipients:matched.length,audience});
      await client.query("COMMIT");
      return json(res,201,{item:legacyComm({...c,audience},0,matched.length),recipients:matched.length});
    }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  const reply=/^\/api\/core\/communications\/([a-f0-9-]{36})\/respond$/.exec(path);
  if(reply&&method==="POST"){
    if(actor.role!=="ambassador")throw fail(403,"Only Ambassadors respond to communications");
    const data=await body(req);
    const own=(await visibleAmbassadors(pool,actor))[0];
    if(!own)throw fail(403,"Ambassador profile missing");
    const command=await pool.query("SELECT c.kind FROM s360_communication_audience ca JOIN s360_communications c ON c.id=ca.communication_id WHERE ca.communication_id=$1 AND ca.ambassador_id=$2 AND c.status='published'",[reply[1],own.id]);
    if(!command.rowCount)throw fail(403,"Communication not assigned to you");
    const kind=command.rows[0].kind;
    const response=kind==="broadcast"?
      (["thumbs_up","thumbs_down","acknowledged"].includes(data.response_type)?data.response_type:null):
      "participated";
    if(!response)throw fail(400,"Invalid acknowledgement");
    if(kind==="campaign"&&!short(data.response,4000))throw fail(400,"Campaign response is required");
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const existing=await client.query("SELECT id FROM s360_communication_responses WHERE communication_id=$1 AND ambassador_id=$2 FOR UPDATE",[reply[1],own.id]);
      const result=await client.query(`INSERT INTO s360_communication_responses(communication_id,ambassador_id,response_type)
        VALUES($1,$2,$3) ON CONFLICT(communication_id,ambassador_id) DO UPDATE SET
        response_type=excluded.response_type,response_at=now() RETURNING id,response_at,response_type`,[reply[1],own.id,response]);
      const form=kind==="campaign"?"campaign-participation":"broadcast-acknowledgement";
      const answers={communicationId:reply[1],...(kind==="campaign"?{response:short(data.response,4000)}:{reaction:response==="thumbs_down"?"down":"up"})};
      if(!existing.rowCount){
        const saved=await client.query(`INSERT INTO s360_submissions
          (form_key,ambassador_id,created_by,activity_at,answers,country,business_unit,brand,store)
          VALUES($1,$2,$3,now(),$4,$5,$6,$7,$8) RETURNING id`,
          [form,own.id,actor.id,JSON.stringify(answers),own.country,own.business_unit,own.brand,own.store]);
        await client.query("INSERT INTO s360_activity_events(ambassador_id,event_type,activity_at,submission_id,eligible,eligibility_reason) VALUES($1,$2,now(),$3,true,'Recorded communication participation')",
          [own.id,form,saved.rows[0].id]);
      }else{
        await client.query(`UPDATE s360_submissions SET answers=$1,updated_at=now()
          WHERE ambassador_id=$2 AND form_key=$3 AND answers->>'communicationId'=$4`,
          [JSON.stringify(answers),own.id,form,reply[1]]);
      }
      await audit(client,actor,"communication.respond",actor.id,{communication_id:reply[1],response_type:response});
      await client.query("COMMIT");
      return json(res,200,{item:result.rows[0]});
    }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(path==="/api/core/training"&&method==="GET"){
    let q;
    if(actor.role==="ambassador"){
      const own=(await visibleAmbassadors(pool,actor))[0];
      q=await pool.query("SELECT t.* FROM s360_training_events t JOIN s360_training_participation p ON p.event_id=t.id WHERE p.ambassador_id=$1 ORDER BY t.created_at DESC LIMIT 1000",[own?.id||null]);
    }else if(hasRole(actor,"admin","service")){
      q=await pool.query("SELECT * FROM s360_training_events ORDER BY created_at DESC LIMIT 1000");
    }else{
      q=await pool.query("SELECT * FROM s360_training_events WHERE created_by=$1 ORDER BY created_at DESC LIMIT 1000",[actor.id]);
    }
    return json(res,200,{items:q.rows});
  }
  if(path==="/api/core/training"&&method==="POST"){
    if(!hasRole(actor,"admin","service","manager"))throw fail(403,"Permission denied");
    const data=await body(req);
    if(!short(data.topic)||!short(data.location))throw fail(400,"Training topic and location required");
    const audience=short(data.audience||"All Ambassadors");
    const visible=await visibleAmbassadors(pool,actor);
    if(!["All Ambassadors","Entertainment UAE"].includes(audience)&&!(/^(Brand|Store|Country|BU):.{1,120}$/.test(audience)))throw fail(400,"Select an explicit training audience");
    const matched=visible.filter(a=>a.status==='active'&&audienceOK(audience,a));
    if(!matched.length)throw fail(400,"No eligible Ambassadors in your permitted scope");
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const event=await client.query("INSERT INTO s360_training_events(title,training_type,scheduled_at,created_by) VALUES($1,$2,$3,$4) RETURNING *",
        [short(data.topic,200),short(data.type)||"in_store",data.date||null,actor.id]);
      for(const a of matched)await client.query("INSERT INTO s360_training_participation(event_id,ambassador_id) VALUES($1,$2)",[event.rows[0].id,a.id]);
      await audit(client,actor,"training.create",actor.id,{training_id:event.rows[0].id,recipients:matched.length});
      await client.query("COMMIT");
      return json(res,201,{item:{...data,id:event.rows[0].id,createdAt:event.rows[0].created_at,status:"Scheduled",assigned:matched.length}});
    }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(path==="/api/core/reviews"&&method==="POST"){
    if(!hasRole(actor,"admin","service","manager"))throw fail(403,"Permission denied");
    const data=await body(req);
    const visible=idsToSet(await accessibleIds(pool,actor));
    if(!validUUID.test(data.ambassadorId||"")||!visible.has(data.ambassadorId))throw fail(403,"Ambassador outside your scope");
    const q=await pool.query("INSERT INTO s360_ambassador_reviews(ambassador_id,reviewer_id,outcome) VALUES($1,$2,$3) RETURNING *",
      [data.ambassadorId,actor.id,short(data.outcome)||"Reviewed"]);
    return json(res,201,{item:{reviewId:q.rows[0].id,ambassadorId:data.ambassadorId,outcome:q.rows[0].outcome,reviewedAt:q.rows[0].reviewed_at}});
  }
  if(path==="/api/core/reviews"&&method==="GET"){
    const visible=await accessibleIds(pool,actor);
    const q=await pool.query("SELECT * FROM s360_ambassador_reviews WHERE ambassador_id=ANY($1::uuid[]) ORDER BY reviewed_at DESC LIMIT 500",[visible]);
    return json(res,200,{items:q.rows.map(x=>({reviewId:x.id,ambassadorId:x.ambassador_id,outcome:x.outcome,reviewedAt:x.reviewed_at}))});
  }
  if(path==="/api/core/dashboard"&&method==="GET"){
    const visible=await accessibleIds(pool,actor);
    const counts=await pool.query(`SELECT s.form_key,count(*)::int AS total FROM s360_submissions s
      WHERE s.ambassador_id=ANY($1::uuid[]) AND s.status NOT IN ('draft','rejected')
      GROUP BY s.form_key`,[visible]);
    const comm=await pool.query(`SELECT c.kind,count(DISTINCT r.id)::int AS responses,
      count(DISTINCT a.ambassador_id)::int AS assigned FROM s360_communications c
      JOIN s360_communication_audience a ON a.communication_id=c.id
      LEFT JOIN s360_communication_responses r ON r.communication_id=c.id AND r.ambassador_id=a.ambassador_id
      WHERE a.ambassador_id=ANY($1::uuid[]) AND c.status='published' GROUP BY c.kind`,[visible]);
    const map=Object.fromEntries(counts.rows.map(x=>[x.form_key,x.total]));
    const communications=Object.fromEntries(comm.rows.map(x=>[x.kind,{assigned:x.assigned,responses:x.responses}]));
    return json(res,200,{ambassadors:visible.length,submissions:map,communications,
      acquisition:{available:false,reason:"Gravity/Adjust integration pending"},
      sales:{available:false,reason:"Gravity integration pending"},
      generatedAt:new Date().toISOString()});
  }
  if(path==="/api/core/leaderboard"&&method==="GET"){
    // Programme Lead / Admin: programme-wide; BU Lead: assigned scopes.
    // Ambassador: their own country AND BU only, independently enforced by SQL.
    let visible=await visibleAmbassadors(pool,actor);
    let own=null;
    if(actor.role==="ambassador"){
      own=visible.find(a=>a.user_id===actor.id);
      if(!own)throw fail(403,"Ambassador profile not found");
      const q=await pool.query(`SELECT a.*,u.display_name
          FROM s360_ambassadors a JOIN s360_users u ON u.id=a.user_id
          WHERE a.business_unit=$1 AND a.country=$2 AND u.status='active'
          ORDER BY a.share_ambassador_id`,[own.business_unit,own.country]);
      visible=q.rows;
    }
    const ids=visible.map(a=>a.id);
    const q=await pool.query(`SELECT ambassador_id,count(*)::int AS engagement_count FROM (
       SELECT ambassador_id FROM s360_submissions WHERE ambassador_id=ANY($1::uuid[])
         AND status NOT IN ('draft','rejected')
         AND form_key NOT IN ('campaign-participation','broadcast-acknowledgement')
       UNION ALL
       SELECT ambassador_id FROM s360_communication_responses WHERE ambassador_id=ANY($1::uuid[])
     ) activity GROUP BY ambassador_id`,[ids]);
    const counts=new Map(q.rows.map(x=>[String(x.ambassador_id),x.engagement_count]));
    // Apply the same four-component scoring policy used on the Ambassador's own dashboard.
    // Without an approved policy, scores remain NULL and engagement counts remain visible.
    const storedPolicy=await pool.query("SELECT value FROM s360_platform_settings WHERE key='scoring.ambassador'");
    const policy=storedPolicy.rows[0]?.value||APPROVED_AMBASSADOR_SCORE_DEFAULTS;
    const validPolicy=policy&&["campaignThreshold","broadcastThreshold","feedbackMonthlyThreshold","wallMonthlyThreshold"]
      .every(k=>Number.isFinite(Number(policy[k]))&&Number(policy[k])>0);
    const scoreMap=new Map();
    if(validPolicy&&ids.length){
      const [assignments,monthly]=await Promise.all([
        pool.query(`SELECT ca.ambassador_id,c.kind,count(*)::int AS assigned,
          count(r.ambassador_id)::int AS responded
          FROM s360_communication_audience ca
          JOIN s360_communications c ON c.id=ca.communication_id
          LEFT JOIN s360_communication_responses r ON r.communication_id=ca.communication_id AND r.ambassador_id=ca.ambassador_id
          WHERE ca.ambassador_id=ANY($1::uuid[]) AND c.status='published'
          GROUP BY ca.ambassador_id,c.kind`,[ids]),
        pool.query(`SELECT ambassador_id,form_key,count(*)::int AS total
          FROM s360_submissions WHERE ambassador_id=ANY($1::uuid[])
          AND form_key IN ('feedback','suggestion','share-wall')
          AND activity_at >= date_trunc('month',now())
          AND activity_at < date_trunc('month',now()) + interval '1 month'
          AND status NOT IN ('draft','rejected')
          GROUP BY ambassador_id,form_key`,[ids])
      ]);
      const sums=new Map(ids.map(id=>[String(id),{campaign:{assigned:0,responded:0},broadcast:{assigned:0,responded:0},feedback:0,suggestion:0,wall:0}]));
      for(const x of assignments.rows){
        const row=sums.get(String(x.ambassador_id));if(row&&row[x.kind])row[x.kind]={assigned:x.assigned,responded:x.responded};
      }
      for(const x of monthly.rows){
        const row=sums.get(String(x.ambassador_id));if(row){
          if(x.form_key==='share-wall')row.wall=x.total;
          else row[x.form_key]=x.total;
        }
      }
      const cap=(actual,target)=>Math.min(100,100*actual/Number(target));
      for(const [id,x] of sums){
        const campaignRate=x.campaign.assigned?100*x.campaign.responded/x.campaign.assigned:0;
        const broadcastRate=x.broadcast.assigned?100*x.broadcast.responded/x.broadcast.assigned:0;
        scoreMap.set(id,Math.round(10*(cap(campaignRate,policy.campaignThreshold)+
          cap(broadcastRate,policy.broadcastThreshold)+cap(x.feedback+x.suggestion,policy.feedbackMonthlyThreshold)+
          cap(x.wall,policy.wallMonthlyThreshold))/4)/10);
      }
    }

    const items=visible.map(a=>({
      ambassadorId:actor.role==="ambassador"&&a.id!==own.id
        ?"Ambassador •••"+a.share_ambassador_id.slice(-4):a.share_ambassador_id,
      ambassadorUuid:actor.role==="ambassador"?undefined:a.id,
      isSelf:actor.role==="ambassador"&&a.id===own.id,
      brand:a.brand,country:a.country,businessUnit:a.business_unit,store:a.store,
      engagements:counts.get(String(a.id))||0,
      performanceScore:scoreMap.get(String(a.id))??null
    })).sort((x,y)=>validPolicy?(y.performanceScore-x.performanceScore||y.engagements-x.engagements||x.ambassadorId.localeCompare(y.ambassadorId)):(y.engagements-x.engagements||x.ambassadorId.localeCompare(y.ambassadorId)))
      .map((x,i)=>({...x,rank:i+1}));
    const ownRank=actor.role==="ambassador"?items.find(x=>x.isSelf)||null:null;
    return json(res,200,{
      metric:validPolicy?"ambassador_performance_score":"recorded_engagements",scope:actor.role==="ambassador"
        ?{country:own.country,businessUnit:own.business_unit}
        :{type:actor.role==="manager"?"assigned_scopes":"all_programme"},
      groupSize:items.length,own:ownRank,items
    });
  }
  if(path==="/api/core/admin/health"&&method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const check=await pool.query("SELECT 1");
    const tables=await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 's360_%' ORDER BY table_name");
    return json(res,200,{database:check.rowCount===1?"connected":"unavailable",tables:tables.rows.map(x=>x.table_name),
      integrations:{gravity:"not_connected",adjust:"not_connected",knowledge_s3:process.env.S360_KB_S3_BUCKET?"configured":"not_connected"}});
  }
  if(path==="/api/core/admin/audit"&&method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const q=await pool.query("SELECT id,actor_user_id,action,subject_user_id,details,created_at FROM s360_audit ORDER BY created_at DESC LIMIT 500");
    return json(res,200,{items:q.rows});
  }
  if(path==="/api/core/admin/manual-transaction-routing"&&method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const q=await pool.query("SELECT crm_enabled,fallback_enabled,fallback_email,updated_at FROM s360_manual_transaction_routing WHERE id=1");
    const status=await pool.query("SELECT state,count(*)::int AS total FROM s360_manual_transaction_delivery GROUP BY state");
    return json(res,200,{configuration:q.rows[0]||null,delivery_counts:status.rows,
      crm_connected:false,email_relay_configured:Boolean(process.env.S360_FALLBACK_SMTP_HOST),
      notice:"Saving a destination address does not dispatch mail. Email delivery requires an approved corporate SMTP relay."});
  }
  if(path==="/api/core/admin/manual-transaction-routing"&&method==="PATCH"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const data=await body(req);
    if(typeof data.crm_enabled!=="boolean"||typeof data.fallback_enabled!=="boolean")
      throw fail(400,"CRM and fallback enabled flags are required");
    const address=typeof data.fallback_email==="string"?data.fallback_email.trim().toLowerCase():"";
    if(address&&(address.length>254||!/^[A-Z0-9.!#$%&'*+\/?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}$/i.test(address)))
      throw fail(400,"Enter a valid contact-centre email address");
    if(data.fallback_enabled&&!address)throw fail(400,"Fallback email address is required when enabled");
    // Never allow Admin toggle to claim the CRM has been integrated.
    if(data.crm_enabled)throw fail(409,"CRM integration is not connected. It cannot be enabled until the adapter is deployed and tested.");
    const q=await pool.query(`UPDATE s360_manual_transaction_routing SET crm_enabled=false,
        fallback_enabled=$1,fallback_email=$2,updated_by=$3,updated_at=now()
        WHERE id=1 RETURNING crm_enabled,fallback_enabled,fallback_email,updated_at`,
      [data.fallback_enabled,address||null,actor.id]);
    await pool.query("INSERT INTO s360_audit(actor_user_id,action,subject_user_id,details) VALUES($1,'manual-transaction.routing-configured',$1,$2)",
      [actor.id,JSON.stringify({fallback_enabled:data.fallback_enabled,fallback_email:address||null})]);
    return json(res,200,{configuration:q.rows[0],email_relay_configured:Boolean(process.env.S360_FALLBACK_SMTP_HOST),
      notice:"Routing saved in PostgreSQL. Actual email dispatch requires the approved corporate relay and dispatch worker."});
  }
  // Metadata only. Passwords, API keys, bearer tokens, and client secrets are never
  // accepted here. Credential references identify separately managed Vault secrets.
  const integrationFields={
    sap_cpi_c4c:["cpi_base_url","cpi_operation_path","c4c_system","authentication","http_method","timeout_seconds","fallback_email","fallback_enabled","notes"],
    http_api:["base_url","endpoint_path","authentication","http_method","timeout_seconds","notes"],
    email:["recipient","sender_alias","delivery_service","notes"],
    s3:["bucket","region","prefix","access_mode","notes"],
    file_ingest:["source_system","file_format","drop_location","schedule","notes"]
  };
  const keyPattern="[a-z0-9][a-z0-9-]{1,79}";
  const integrationConfig=new RegExp("^/api/core/admin/integrations/("+keyPattern+")/config$").exec(path);
  if(integrationConfig&&["GET","PATCH"].includes(method)){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const key=integrationConfig[1];
    if(method==="GET"){
      const result=await pool.query("SELECT integration_key,display_name,integration_type,config,credential_ref,enabled,mode,changed_at,last_tested_at,last_test_status,last_test_reason FROM s360_integrations WHERE integration_key=$1",[key]);
      if(!result.rowCount)throw fail(404,"Integration not found");
      return json(res,200,{item:result.rows[0],secret_values_returned:false});
    }
    const data=await body(req);
    const row=await pool.query("SELECT integration_type FROM s360_integrations WHERE integration_key=$1",[key]);
    if(!row.rowCount)throw fail(404,"Integration not found");
    const type=row.rows[0].integration_type;
    const fields=integrationFields[type];
    if(!fields)throw fail(400,"Unsupported integration type");
    if(!data.config||typeof data.config!=="object"||Array.isArray(data.config))
      throw fail(400,"Integration configuration object required");
    if(Object.keys(data.config).some(k=>!fields.includes(k)))
      throw fail(400,"Unrecognized integration field. Secret values must be kept in Vault, not submitted here.");
    const config={};
    for(const field of fields){
      if(!Object.hasOwn(data.config,field))continue;
      let value=data.config[field];
      if(["fallback_enabled"].includes(field)){
        if(typeof value!=="boolean")throw fail(400,"Expected boolean: "+field);
      }else{
        if(typeof value!=="string"||value.length>1024)throw fail(400,"Invalid integration field: "+field);
        value=value.trim();
      }
      if(["base_url","cpi_base_url"].includes(field)&&value){
        let parsed;
        try{parsed=new URL(value);}catch{throw fail(400,"Invalid HTTPS endpoint");}
        if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.search||parsed.hash)
          throw fail(400,"Use HTTPS endpoint without credentials, query strings or fragments");
      }
      if(["fallback_email","recipient"].includes(field)&&value&&
         !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
        throw fail(400,"Invalid email address");
      if(field==="timeout_seconds"&&value&&(!/^\d{1,3}$/.test(value)||Number(value)>120||Number(value)<1))
        throw fail(400,"Timeout must be between 1 and 120 seconds");
      config[field]=value;
    }
    const ref=typeof data.credential_ref==="string"?data.credential_ref.trim():"";
    if(ref && (!/^secret\/data\/[a-zA-Z0-9_\/-]+#[A-Za-z0-9_]+$/.test(ref)||ref.length>256))
      throw fail(400,"Use an approved Vault secret reference, not a credential value");
    if(type==="sap_cpi_c4c"&&config.fallback_enabled&&!config.fallback_email)
      throw fail(400,"A fallback email destination is required when enabled");
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const result=await client.query(`UPDATE s360_integrations SET config=$1::jsonb,credential_ref=$2,
         mode='not_configured',enabled=false,changed_by=$3,changed_at=now()
         WHERE integration_key=$4
         RETURNING integration_key,display_name,integration_type,config,credential_ref,enabled,mode,changed_at`,
         [JSON.stringify(config),ref||null,actor.id,key]);
      if(type==="sap_cpi_c4c"&&key==="crm-manual-transactions"){
        await client.query(`UPDATE s360_manual_transaction_routing SET
          crm_enabled=false,fallback_enabled=$1,fallback_email=$2,updated_by=$3,updated_at=now() WHERE id=1`,
          [Boolean(config.fallback_enabled),config.fallback_email||null,actor.id]);
      }
      await audit(client,actor,"integration.configured",actor.id,{integration_key:key,configured_fields:Object.keys(config),has_credential_ref:Boolean(ref)});
      await client.query("COMMIT");
      return json(res,200,{item:result.rows[0],notice:"Configuration saved. Connection is not active until its approved adapter and authentication are verified."});
    }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(path==="/api/core/admin/integrations"&&method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const q=await pool.query("SELECT integration_key,display_name,integration_type,config,credential_ref,enabled,mode,changed_at,last_tested_at,last_test_status,last_test_reason FROM s360_integrations ORDER BY display_name");
    return json(res,200,{items:q.rows});
  }
  const integrationTest=new RegExp("^/api/core/admin/integrations/("+keyPattern+")/test$").exec(path);
  if(integrationTest&&method==="POST"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const key=integrationTest[1];
    const q=await pool.query("SELECT integration_key FROM s360_integrations WHERE integration_key=$1",[key]);
    if(!q.rowCount)throw fail(404,"Integration not found");
    // A configured endpoint is not proof of upstream connectivity. No outbound request
    // is made until an allowlisted adapter is implemented and approved.
    const status={integration:key,connected:false,reason:"adapter_not_connected"};
    await pool.query("UPDATE s360_integrations SET last_tested_at=now(),last_test_status='pending',last_test_reason=$1 WHERE integration_key=$2",[status.reason,key]);
    await pool.query("INSERT INTO s360_audit(actor_user_id,action,subject_user_id,details) VALUES($1,'integration.test',$1,$2)",
      [actor.id,JSON.stringify(status)]);
    return json(res,200,status);
  }
  if(path==="/api/core/admin/integrations"&&method==="PATCH"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const d=await body(req);
    if(typeof d.integration_key!=="string"||typeof d.enabled!=="boolean")
      throw fail(400,"Invalid integration setting");
    if(d.enabled)throw fail(409,"Integration cannot be enabled until the approved adapter passes a real connection test");
    const q=await pool.query("UPDATE s360_integrations SET enabled=false,mode='disabled',changed_by=$1,changed_at=now() WHERE integration_key=$2 RETURNING integration_key,enabled,mode",
      [actor.id,d.integration_key]);
    if(!q.rowCount)throw fail(404,"Integration not found");
    return json(res,200,{item:q.rows[0]});
  }
  if(path==="/api/core/scoring-policy"&&method==="GET"){
    const q=await pool.query("SELECT value FROM s360_platform_settings WHERE key='scoring.ambassador'");
    return json(res,200,{policy:q.rows[0]?.value||APPROVED_AMBASSADOR_SCORE_DEFAULTS,source:q.rowCount?"admin_override":"approved_baseline"});
  }
  if(path==="/api/core/scoring-policy"&&method==="PATCH"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const data=await body(req);
    const keys=["campaignThreshold","broadcastThreshold","feedbackMonthlyThreshold","wallMonthlyThreshold"];
    if(keys.some(k=>typeof data[k]!=="number"||!Number.isFinite(data[k])||data[k]<=0)||
       data.campaignThreshold>100||data.broadcastThreshold>100||
       data.feedbackMonthlyThreshold>1000||data.wallMonthlyThreshold>1000)
      throw fail(400,"Enter valid positive campaign/broadcast percentage targets and monthly contribution thresholds");
    const policy=Object.fromEntries(keys.map(k=>[k,data[k]]));
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      await client.query(`INSERT INTO s360_platform_settings(key,value,modified_by)
        VALUES('scoring.ambassador',$1,$2)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,modified_by=excluded.modified_by,updated_at=now()`,
        [JSON.stringify(policy),actor.id]);
      await audit(client,actor,"scoring.policy-updated",actor.id,policy);
      await client.query("COMMIT");
      return json(res,200,{policy});
    }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(path==="/api/core/admin/settings"&&method==="GET"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const q=await pool.query("SELECT key,value,updated_at FROM s360_platform_settings ORDER BY key");
    return json(res,200,{items:q.rows});
  }
  if(path==="/api/core/admin/settings"&&method==="PATCH"){
    if(actor.role!=="admin")throw fail(403,"Admin only");
    const d=await body(req);
    if(!/^ui\.[a-z0-9_-]{1,60}$/.test(d.key||"")||!d.value||typeof d.value!=="object"||JSON.stringify(d.value).length>4000)throw fail(400,"Only safe UI settings are editable via the API");
    const q=await pool.query("INSERT INTO s360_platform_settings(key,value,modified_by) VALUES($1,$2,$3) ON CONFLICT(key) DO UPDATE SET value=excluded.value,modified_by=excluded.modified_by,updated_at=now() RETURNING key,value",
      [d.key,JSON.stringify(d.value),actor.id]);
    return json(res,200,{item:q.rows[0]});
  }
  return false;
}
