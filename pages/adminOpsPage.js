import {apiRequest} from "../services/apiAuthClient.js";
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
let integrations=[],health=null,audit=[],settings=[],manualRouting=null,scorePolicy=null,error="",loaded=false;
export async function loadAdminOperations(){
  try{
    const [a,b,c,d,e,f]=await Promise.all([
      apiRequest("/api/core/admin/integrations"),apiRequest("/api/core/admin/health"),
      apiRequest("/api/core/admin/audit"),apiRequest("/api/core/admin/settings"),
      apiRequest("/api/core/admin/manual-transaction-routing"),
      apiRequest("/api/core/scoring-policy")
    ]);
    integrations=a.items||[];health=b;audit=c.items||[];settings=d.items||[];manualRouting=e;scorePolicy=f.policy;error="";loaded=true;
  }catch(e){error=e.message;loaded=true;}
  window.refreshAdminOps?.();
}
export function clearAdminOperations(){integrations=[];health=null;audit=[];settings=[];manualRouting=null;scorePolicy=null;loaded=false;error="";}
const INTEGRATION_FIELDS={
  sap_cpi_c4c:[["cpi_base_url","CPI HTTPS base URL"],["cpi_operation_path","CPI API resource/path"],["c4c_system","Target SAP C4C system"],["authentication","Auth method (OAuth2 / client certificate)"],["http_method","HTTP method"],["timeout_seconds","Timeout (seconds)"],["fallback_email","Contact-centre fallback email"],["fallback_enabled","Enable fallback queue","checkbox"],["notes","Notes"]],
  http_api:[["base_url","HTTPS base URL"],["endpoint_path","API path"],["authentication","Authentication method"],["http_method","HTTP method"],["timeout_seconds","Timeout (seconds)"],["notes","Notes"]],
  email:[["recipient","Destination email address"],["sender_alias","Approved sender alias"],["delivery_service","Corporate SMTP/Email API"],["notes","Notes"]],
  s3:[["bucket","Bucket"],["region","AWS region"],["prefix","Key prefix"],["access_mode","Read / Write / Read-write"],["notes","Notes"]],
  file_ingest:[["source_system","Source system"],["file_format","File format"],["drop_location","Approved file location"],["schedule","Expected frequency"],["notes","Notes"]]
};
function integrationEditor(entry){
  const fields=INTEGRATION_FIELDS[entry.integration_type]||INTEGRATION_FIELDS.http_api;
  const key=esc(entry.integration_key);
  return `<section class="dashboard-card" style="margin-top:14px">
     <span class="section-label">INTEGRATION CONFIGURATION</span>
     <h3>${esc(entry.display_name)}</h3>
     <p>Configuration is saved in PostgreSQL. Credentials must remain in Vault. A saved endpoint does not establish a live connection.</p>
     <form id="s360-integration-form" onsubmit="event.preventDefault();s360SaveIntegrationConfig()">
      <div class="s360-profile-grid">
       ${fields.map(([field,label,kind])=>`<label class="s360-form-field">${esc(label)}
         <input name="${esc(field)}" ${kind==="checkbox"?'type="checkbox"': 'type="text"'}
          ${kind==="checkbox"&&entry.config?.[field]?"checked":""}
          ${kind==="checkbox"?"":'value="'+esc(entry.config?.[field]||"")+'"'}
          autocomplete="off" maxlength="1024"></label>`).join("")}
       <label class="s360-form-field">Approved Vault reference (not the secret)
         <input name="credential_ref" type="text" maxlength="256" autocomplete="off"
          placeholder="secret/data/path#FIELD" value="${esc(entry.credential_ref||"")}"></label>
      </div>
      <button class="primary-button" type="submit">Save configuration</button>
      <button class="small-button" type="button" onclick="s360TestIntegration('${key}')">Test availability</button>
     </form>
     <p>Connection: ${entry.enabled?"Enabled":"Not operational"} · Last check: ${esc(entry.last_test_status||"Never checked")}</p>
    </section>`;
}
let selectedIntegrationKey="";
export function selectIntegrationConfig(key){
  selectedIntegrationKey=key;
  window.refreshAdminOps?.();
}
export async function saveIntegrationConfig(){
  const entry=integrations.find(i=>i.integration_key===selectedIntegrationKey);
  const form=document.getElementById("s360-integration-form");
  if(!entry||!form)return;
  const config={};
  for(const [field,,kind] of INTEGRATION_FIELDS[entry.integration_type]||INTEGRATION_FIELDS.http_api){
    const input=form.elements.namedItem(field);
    config[field]=kind==="checkbox"?Boolean(input.checked):input.value.trim();
  }
  try{
    await apiRequest("/api/core/admin/integrations/"+encodeURIComponent(entry.integration_key)+"/config",
      {method:"PATCH",body:{config,credential_ref:form.elements.namedItem("credential_ref").value.trim()}});
    await loadAdminOperations();
    alert("Integration settings saved. Connection is not activated until the approved adapter passes verification.");
  }catch(e){alert(e.message);}
}
export function renderAdminIntegrations(){
  return `<section class="page-heading"><span class="section-label">PLATFORM</span>
    <h1>Integrations & Health</h1><p>Manage external integration readiness and inspect SHARE Service360 diagnostics.</p></section>
    ${error?'<p role="alert">'+esc(error)+'</p>':""}
    <div class="dashboard-grid three">
      ${integrations.map(x=>`<section class="dashboard-card">
        <span class="section-label">INTEGRATION</span>
        <h3>${esc(x.display_name)}</h3>
        <p>${esc(x.mode)}</p>
        <p>${x.enabled?"Enabled in registry":"Disabled / awaiting integration"}</p>
        <button class="small-button" type="button" onclick="s360TestIntegration('${esc(x.integration_key)}')">Test connection</button>
        <button class="small-button" type="button" onclick="s360SelectIntegrationConfig('${esc(x.integration_key)}')">Configure</button>
        ${x.enabled?`<button class="small-button" type="button" onclick="s360SetIntegration('${esc(x.integration_key)}',false)">Disable</button>`:""}
      </section>`).join("")||'<section class="dashboard-card">No configured integration records.</section>'}
    </div>
    ${integrations.find(x=>x.integration_key===selectedIntegrationKey)?integrationEditor(integrations.find(x=>x.integration_key===selectedIntegrationKey)):""}
    <section class="dashboard-card" style="margin-top:18px">
      <h3>Manual Transaction delivery queue</h3>
      <p>Primary CPI → C4C and fallback email destinations are configured in the integration cards above. No email is sent until an approved delivery adapter is connected.</p>
      <p>Pending fallback: ${(manualRouting?.delivery_counts||[]).find(x=>x.state==="fallback_pending")?.total||0} · Manual attention: ${(manualRouting?.delivery_counts||[]).find(x=>x.state==="manual_attention")?.total||0}</p>
    </section>
    <section class="dashboard-card" style="margin-top:18px">
      <h3>Application Health</h3>
      <p id="s360-admin-health-message">${loaded?"Database: "+esc(health?.database||"Not available"):"Loading..."}</p>
      <p>PostgreSQL schema tables: ${esc((health?.tables||[]).length)}</p>
      <p>External Gravity, Adjust and KB health checks cannot pass until their credentials and integrations are configured.</p>
      <button type="button" class="small-button" onclick="s360ReloadAdminOps()">Refresh health</button>
    </section>
    <section class="dashboard-card" style="margin-top:18px">
      <span class="section-label">PROGRAMME CONFIGURATION</span>
      <h3>Ambassador scoring policy</h3>
      <p>Only approved targets stored in PostgreSQL determine the composite score. There are no demonstration score baselines.</p>
      <div class="dashboard-grid two">
        ${[
          ["campaignThreshold","Campaign participation target (%)"],
          ["broadcastThreshold","Broadcast acknowledgement target (%)"],
          ["feedbackMonthlyThreshold","Feedback + suggestions monthly target"],
          ["wallMonthlyThreshold","SHARE Wall monthly target"]
        ].map(([key,label])=>`<label>${label}<input id="s360-score-${key}" type="number" min="1" step="1"
          style="display:block;width:100%;padding:9px"
          value="${scorePolicy?.[key]??""}" placeholder="Not configured"></label>`).join("")}
      </div>
      <button type="button" class="small-button" onclick="s360SaveScorePolicy()">Save scoring policy</button>
    </section>
    <section class="dashboard-card" style="margin-top:18px">
      <h3>Platform Settings</h3><p>Safe UI settings are stored in PostgreSQL. Secrets must remain in Vault.</p>
      <div>${settings.map(x=>`<p><strong>${esc(x.key)}</strong>: ${esc(JSON.stringify(x.value))}</p>`).join("")||"No custom settings configured."}</div>
    </section>`;
}
export function renderAdminAudit(){
  return `<section class="page-heading"><span class="section-label">PLATFORM</span><h1>Audit Log</h1><p>Saved platform activity and administrative changes.</p></section>
  <section class="dashboard-card"><p>${esc(error)}</p>
  <div style="overflow:auto"><table class="s360-management-table"><thead><tr><th>Date</th><th>Action</th><th>Actor</th><th>Details</th></tr></thead><tbody>
  ${audit.map(x=>`<tr><td>${esc(x.created_at)}</td><td>${esc(x.action)}</td>
    <td>${esc(x.actor_user_id||"system")}</td><td>${esc(JSON.stringify(x.details||{}))}</td></tr>`).join("")}
  </tbody></table></div></section>`;
}
export async function testAdminIntegration(key){
  try{const result=await apiRequest("/api/core/admin/integrations/"+encodeURIComponent(key)+"/test",{method:"POST"});
    alert(result.connected?"Connection verified": "Not connected: "+result.reason);
  }catch(error){alert(error.message);}
}
export async function setAdminIntegration(key,enabled){
  if(!confirm("Change "+key+" registry setting? This does not connect an external service."))return;
  try{await apiRequest("/api/core/admin/integrations",{method:"PATCH",body:{integration_key:key,enabled}});await loadAdminOperations();}
  catch(error){alert(error.message);}
}

export async function saveManualRouting(){
  const address=document.getElementById("s360-manual-fallback-email")?.value?.trim()||"";
  const enabled=Boolean(document.getElementById("s360-manual-fallback-enabled")?.checked);
  try{
    const result=await apiRequest("/api/core/admin/manual-transaction-routing",{method:"PATCH",
      body:{crm_enabled:false,fallback_enabled:enabled,fallback_email:address}});
    await loadAdminOperations();
    alert(result.notice||"Fallback routing settings saved.");
  }catch(error){alert(error.message);}
}

export async function saveScoringPolicy(){
  const keys=["campaignThreshold","broadcastThreshold","feedbackMonthlyThreshold","wallMonthlyThreshold"];
  const values=Object.fromEntries(keys.map(k=>[k,Number(document.getElementById("s360-score-"+k)?.value)]));
  if(keys.some(k=>!Number.isFinite(values[k])||values[k]<=0)){alert("All four targets must be greater than zero.");return;}
  if(!confirm("Save these programme scoring targets to PostgreSQL? This changes live Ambassador performance calculations."))return;
  try{
    await apiRequest("/api/core/scoring-policy",{method:"PATCH",body:values});
    await loadAdminOperations();
  }catch(error){alert(error.message);}
}
