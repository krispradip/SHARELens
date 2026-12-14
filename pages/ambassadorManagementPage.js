import {apiRequest} from "../services/apiAuthClient.js";
import {renderRoleAssignmentSelect,getRoleProfiles} from "../services/roleManagementService.js";
import {getAmbassadorRequests,getAmbassadorRequestError,renderUatRecoveryPanel,getPendingHandoverForUser} from "../services/ambassadorRequestsService.js";

let ambassadors=[];
let loading=false;
let errorMessage="";
let ambassadorStatusFilter="all";
const ambassadorStatus=a=>a.status==="inactive"?"Offboarded":a.must_change_password?"Pending Activation":"Active";
const safe=value=>String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export function renderAmbassadorManagementPage(){
  const pending=getAmbassadorRequests().filter(r=>r.state==="pending");
  return `<section class="page-heading"><span class="section-label">PROGRAMME OPERATIONS</span>
    <h1>Ambassador Management</h1>
    <p>Add, activate and deactivate SHARE Ambassadors. Existing history is retained.</p></section>
    <section class="dashboard-card" style="margin-bottom:18px">
      <h3>Individual Ambassador Onboarding</h3>
      <p>The login ID is generated automatically; credentials appear in the pending handover queue for one-time reveal.</p>
      <form id="s360-lifecycle-onboard" class="s360-profile-grid" onsubmit="s360SubmitAmbassadorRequest(event)">
        <input type="hidden" name="request_type" value="onboard">
        ${renderRoleAssignmentSelect("ambassador")}
        <label class="s360-form-field">Full Name *<input name="display_name" required maxlength="120"></label>
        <label class="s360-form-field">Email Address *<input name="email_address" required type="email" maxlength="254"></label>
        <label class="s360-form-field">Employment Type *<select name="employment_type" onchange="s360SetEmploymentType(this.value)" required><option value="MAF">MAF</option><option value="Tenant">Tenant</option></select></label>
        <label class="s360-form-field">Country *<select name="country" required><option value="">Select Country</option>${["UAE","Saudi Arabia","Oman","Bahrain","Kuwait","Qatar","Egypt"].map(x=>'<option value="'+x+'">'+x+'</option>').join("")}</select></label>
        <label class="s360-form-field">Business Unit (MAF only) *<select name="business_unit" required><option value="">Select BU</option>${["Shopping Malls","Carrefour","Entertainment","Lifestyle"].map(x=>'<option value="'+x+'">'+x+'</option>').join("")}</select></label>
        <label class="s360-form-field" hidden>Tenant Company Name *<input name="employer" value="MAF" maxlength="120"></label>
        <label class="s360-form-field">Brand *<input name="brand" required maxlength="120"></label>
        <label class="s360-form-field">Store / Mall Location *<input name="store" required maxlength="120"></label>
        <label class="s360-form-field">Employer Staff ID<input name="external_staff_id" maxlength="120"></label>
        <label class="s360-form-field">SHARE Programme Membership ID<input name="share_membership_id" maxlength="120"></label>
        <label class="s360-form-field">Manager Name<input name="manager_name" maxlength="120"></label>
        <div class="s360-form-actions"><button type="submit" class="primary-button">Create Ambassador & Queue Credentials</button></div>
      </form>
      <p id="s360-lifecycle-message" role="status"></p>
    </section>
    <section class="dashboard-card" style="margin-bottom:18px">
      <h3>Bulk Ambassador Onboarding</h3>
      <p>Import up to 100 accounts from the shared Excel or CSV template. The selected role applies to all imported Ambassadors.</p>
      ${renderRoleAssignmentSelect("ambassador","","bulk_role_profile_id")}
      <button type="button" class="small-button" onclick="s360DownloadOnboardingXlsxTemplate()">Download Excel Template</button>
      <button type="button" class="small-button" onclick="s360DownloadOnboardingTemplate()">Download CSV Template</button>
      <label class="s360-form-field">Completed Excel or CSV file<input type="file" accept=".xlsx,.csv" onchange="s360PreviewAmbassadorBulk(event)"></label>
      <p id="s360-bulk-status" role="status"></p>
      <button id="s360-bulk-submit" type="button" disabled class="primary-button" onclick="s360SubmitAmbassadorBulk()">Create Accounts & Queue Credentials</button>
    </section>
    ${renderUatRecoveryPanel()}
    <section class="dashboard-card" style="margin-bottom:18px">
      <p><strong>Programme Lead owns Ambassador onboarding and offboarding.</strong> Use this view for exceptional account assistance and password resets.</p>
    </section>
    <section class="dashboard-card">
      <h3>Ambassadors</h3>
      <label class="s360-form-field" style="max-width:260px">Filter by status
        <select onchange="s360SetAmbassadorStatusFilter(this.value)">
        ${["all","Pending Activation","Active","Offboarded"].map(item=>`<option value="${safe(item)}" ${ambassadorStatusFilter===item?"selected":""}>${item==="all"?"All Ambassadors":safe(item)}</option>`).join("")}
        </select>
      </label>
      <p id="s360-ambassador-message" role="status">${safe(errorMessage || (loading?"Loading...":ambassadors.length+" record(s) within your access scope"))}</p>
      <div style="overflow-x:auto"><table class="s360-management-table"><thead><tr><th>Name</th><th>Login ID</th><th>SHARE Membership ID</th><th>Email</th><th>Employer</th><th>Store</th><th>Assigned Role</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${ambassadors.filter(a=>ambassadorStatusFilter==="all"||ambassadorStatus(a)===ambassadorStatusFilter).map(a=>`<tr><td>${safe(a.display_name)}</td><td>${safe(a.login||a.share_ambassador_id)}</td><td>${safe(a.share_membership_id||"Not provided")}</td><td>${safe(a.email_address||"Not provided")}</td><td>${safe(a.employer)}</td><td>${safe(a.store)}</td><td>${safe(getRoleProfiles().find(p=>p.id===a.role_profile_id)?.name||"Ambassador")}</td><td>${safe(ambassadorStatus(a))}</td>
      <td><button type="button" onclick="s360EditAmbassador('${safe(a.id)}')">Edit</button> <button type="button" onclick="s360ResetAmbassadorPassword('${safe(a.user_id)}')">Reset password</button> <button type="button" data-s360-user-reveal="${safe(a.user_id)}" onclick="s360RevealUserTempPassword('${safe(a.user_id)}')" ${getPendingHandoverForUser(a.user_id)?"":"disabled"} title="${getPendingHandoverForUser(a.user_id)?"Reveal pending temporary password once":"No pending temporary password"}">Reveal Temp Password</button> <button type="button" onclick="changeAmbassadorStatus('${safe(a.id)}','${a.status==="active"?"deactivate":"activate"}')">${a.status==="active"?"Deactivate":"Activate"}</button></td></tr>`).join("")}</tbody></table></div>
    </section>`;
}
export async function loadAmbassadorManagement(){
  loading=true;errorMessage="";
  try{const r=await apiRequest("/api/ambassadors");ambassadors=r.items||[];}
  catch(err){errorMessage=err.message;}finally{loading=false;}
  window.refreshAmbassadorManagementPage?.();
}
export async function createAmbassadorFromForm(event){
  event.preventDefault();
  const form=event.currentTarget;
  const body=Object.fromEntries(new FormData(form).entries());
  const status=document.getElementById("s360-ambassador-message");
  if(status)status.textContent="Saving Ambassador...";
  try{
    const created=await apiRequest("/api/ambassadors",{method:"POST",body});
    alert("Ambassador created. Permanent login ID: "+created.ambassador.share_ambassador_id+"\\nGive this ID and the temporary password to the Ambassador securely.");
    form.reset();
    await loadAmbassadorManagement();
  }catch(err){if(status)status.textContent=err.message;}
}
export async function changeAmbassadorStatus(id,action){
  if(!["activate","deactivate"].includes(action))return;
  if(!confirm("Are you sure you want to "+action+" this Ambassador?"))return;
  try{await apiRequest("/api/ambassadors/"+encodeURIComponent(id)+"/"+action,{method:"POST"});await loadAmbassadorManagement();}
  catch(err){const status=document.getElementById("s360-ambassador-message");if(status)status.textContent=err.message;}
}
export function resetAmbassadorManagement(){ambassadors=[];loading=false;errorMessage="";ambassadorStatusFilter="all";}
export function setAmbassadorStatusFilter(value){ambassadorStatusFilter=value;window.refreshAmbassadorManagementPage?.();}

export async function editAmbassador(id){
 const a=ambassadors.find(x=>x.id===id);
 if(!a)return;
 const fields=["display_name","employer","country","business_unit","brand","store","external_staff_id","manager_name","share_membership_id","email_address","employment_type"];
 const data={};
 for(const field of fields){
   const next=prompt("Edit "+field.replaceAll("_"," "),a[field]||"");
   if(next===null)return;
   data[field]=next.trim();
 }
 const profiles=getRoleProfiles().filter(p=>p.base_role==="ambassador");
 const selected=prompt("Assigned role: "+profiles.map((p,i)=>(i+1)+". "+p.name).join(" | ")+"\nEnter role number",String(Math.max(0,profiles.findIndex(p=>p.id===a.role_profile_id))+1));
 if(selected===null)return;
 const profile=profiles[Number(selected)-1];if(!profile){alert("Choose a valid role number");return;}
 data.role_profile_id=profile.id;
 try{
   await apiRequest("/api/ambassadors/"+encodeURIComponent(id),{method:"PATCH",body:data});
   await loadAmbassadorManagement();
 }catch(e){alert(e.message);}
}

export function toggleTenantName(){
  const isTenant=document.getElementById("s360-ambassador-bu")?.value==="Tenant";
  const label=document.getElementById("s360-employer-label");
  if(label)label.firstChild.textContent=isTenant?"Tenant name ":"Employer / Organisation ";
  const input=document.getElementById("s360-ambassador-employer");
  if(input)input.placeholder=isTenant?"Enter tenant company name":"Employer name";
}
export async function resetAmbassadorPassword(userId){
 if(!confirm("Request temporary password reset for this Ambassador?"))return;
 try{
  const result=await apiRequest("/api/users/reset-password",{method:"POST",body:{user_id:userId}});
  if(result.email_status==="queued_uat"){
    alert("Password reset queued. Use Forgot Password — UAT Recovery Requests above, then Reveal Once to generate and securely share the temporary password. The existing password remains active until reveal.");
    await window.s360LoadUatRecovery?.();
  }else if(result.email_status==="accepted"){
    alert("New temporary credentials accepted for email delivery. Existing sessions revoked.");
  }else{
    alert("Password reset could not be completed.");
  }
 }catch(error){alert(error.message||"Password reset failed");}
}
