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
        <button class="small-button" type="button" onclick="s360SetIntegration('${esc(x.integration_key)}',${!x.enabled})">
          ${x.enabled?"Disable":"Enable registry entry"}</button>
      </section>`).join("")||'<section class="dashboard-card">No configured integration records.</section>'}
    </div>
    <section class="dashboard-card" style="margin-top:18px">
      <span class="section-label">MANUAL TRANSACTION INTEGRATION</span>
      <h3>CRM routing and contact-centre email fallback</h3>
      <p>Every request is saved to PostgreSQL first. CRM routing takes priority when connected; the configured email is a fallback if CRM delivery fails or is unavailable.</p>
      <p><strong>CRM:</strong> Not connected
      · <strong>Corporate email relay:</strong> ${manualRouting?.email_relay_configured?"Configured":"Not configured"}</p>
      <label for="s360-manual-fallback-email">Contact-centre fallback email address</label>
      <input id="s360-manual-fallback-email" type="email" autocomplete="off"
        style="display:block;width:min(100%,460px);padding:10px;margin:8px 0"
        placeholder="Enter approved contact-centre email address"
        value="${esc(manualRouting?.configuration?.fallback_email||"")}">
      <label><input id="s360-manual-fallback-enabled" type="checkbox"
        ${manualRouting?.configuration?.fallback_enabled?"checked":""}> Enable fallback routing when delivery is operational</label>
      <p>Queued: ${(manualRouting?.delivery_counts||[]).filter(x=>x.state==="fallback_pending").reduce((n,x)=>n+x.total,0)}
       · Manual attention: ${(manualRouting?.delivery_counts||[]).filter(x=>x.state==="manual_attention").reduce((n,x)=>n+x.total,0)}</p>
      <button class="small-button" type="button" onclick="s360SaveManualRouting()">Save fallback configuration</button>
      <small style="display:block;margin-top:10px">Saving this address does not send an email. Actual dispatch requires the approved corporate mail relay and tested delivery worker.</small>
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
