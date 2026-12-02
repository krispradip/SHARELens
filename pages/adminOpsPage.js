import {apiRequest} from "../services/apiAuthClient.js";
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
let integrations=[],health=null,audit=[],settings=[],error="",loaded=false;
export async function loadAdminOperations(){
  try{
    const [a,b,c,d]=await Promise.all([
      apiRequest("/api/core/admin/integrations"),apiRequest("/api/core/admin/health"),
      apiRequest("/api/core/admin/audit"),apiRequest("/api/core/admin/settings")
    ]);
    integrations=a.items||[];health=b;audit=c.items||[];settings=d.items||[];error="";loaded=true;
  }catch(e){error=e.message;loaded=true;}
  window.refreshAdminOps?.();
}
export function clearAdminOperations(){integrations=[];health=null;audit=[];settings=[];loaded=false;error="";}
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
      <h3>Application Health</h3>
      <p id="s360-admin-health-message">${loaded?"Database: "+esc(health?.database||"Not available"):"Loading..."}</p>
      <p>PostgreSQL schema tables: ${esc((health?.tables||[]).length)}</p>
      <p>External Gravity, Adjust and KB health checks cannot pass until their credentials and integrations are configured.</p>
      <button type="button" class="small-button" onclick="s360ReloadAdminOps()">Refresh health</button>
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
