import {apiRequest} from "../services/apiAuthClient.js";
import {getAmbassadorRequests,getAmbassadorRequestError} from "../services/ambassadorRequestsService.js";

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
      <h3>Add Ambassador</h3>
      <p>SHARE Service360 automatically issues a permanent, unique Ambassador ID. This is the Service360 login ID; it is NOT the SHARE programme membership ID. The membership ID is manually entered and may remain blank.</p>
      <form id="s360-add-ambassador" onsubmit="createAmbassadorFromForm(event)">
      <div class="s360-profile-grid">
      <label class="s360-form-field">Full name<input name="display_name" required maxlength="120"></label>
      <label class="s360-form-field">Country
        <select name="country" required>
          <option value="">Select country</option>
          <option value="UAE">United Arab Emirates</option>
          <option value="Saudi Arabia">Saudi Arabia</option>
          <option value="Oman">Oman</option>
          <option value="Bahrain">Bahrain</option>
          <option value="Kuwait">Kuwait</option>
          <option value="Qatar">Qatar</option>
          <option value="Egypt">Egypt</option>
        </select>
      </label>
      <label class="s360-form-field">Business Unit
        <select name="business_unit" id="s360-ambassador-bu" required onchange="s360ToggleTenantName()">
          <option value="">Select business unit</option>
          <option value="Shopping Malls">Shopping Malls</option>
          <option value="Carrefour">Carrefour</option>
          <option value="Entertainment">Entertainment</option>
          <option value="Lifestyle">Lifestyle</option>
          <option value="Tenant">Tenant / Third Party</option>
        </select>
      </label>
      <label class="s360-form-field" id="s360-employer-label">Employer / Organisation
        <input name="employer" id="s360-ambassador-employer" required maxlength="120" placeholder="Employer name">
      </label>
      <label class="s360-form-field">Brand<input name="brand" required maxlength="120"></label>
      <label class="s360-form-field">Store / Mall Location<input name="store" required maxlength="120" placeholder="Store, site or mall location"></label>
      <label class="s360-form-field">Employer Staff ID (optional)<input name="external_staff_id" maxlength="120"></label>
      <label class="s360-form-field">SHARE Programme Membership ID (optional)<input name="share_membership_id" maxlength="120" placeholder="Enter actual SHARE membership ID"></label>
      <label class="s360-form-field">Manager (optional)<input name="manager_name" maxlength="120"></label>
      <label class="s360-form-field">Temporary password (12+ characters)<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="128"></label>
      </div>
      <p>On first login, the Ambassador must replace the temporary password before accessing the platform.</p>
      <button class="primary-button" type="submit">Create Ambassador</button>
      </form>
    </section>
    <section class="dashboard-card" style="margin-bottom:18px">
      <h3>Pending Ambassador Requests (${pending.length})</h3>
      <p>Review nominations from BU/Programme Leads. Only the Platform Admin can set a temporary password and approve account creation or offboarding.</p>
      <p role="status">${safe(getAmbassadorRequestError())}</p>
      <div style="overflow-x:auto"><table class="s360-management-table">
        <thead><tr><th>Request</th><th>Ambassador</th><th>Location</th><th>Requested by</th><th>Admin decision</th></tr></thead>
        <tbody>${pending.map(r=>`<tr><td>${safe(r.request_type==="onboard"?"Onboarding":"Offboarding")}</td>
          <td>${safe(r.display_name||r.existing_ambassador_name)}<small style="display:block">${safe(r.employer||"")} ${safe(r.reason||"")}</small></td>
          <td>${safe(r.country)} / ${safe(r.business_unit)} / ${safe(r.brand)} / ${safe(r.store)}</td>
          <td>${safe(r.requested_by_name)}</td>
          <td>
            ${r.request_type==="onboard"?`<label class="s360-form-field">Temporary password
              <input type="password" id="s360-request-password-${safe(r.id)}" minlength="12" maxlength="128" autocomplete="new-password" placeholder="12+ characters">
              </label>`:""}
            <label class="s360-form-field">Decision note (optional)
              <input id="s360-request-note-${safe(r.id)}" maxlength="500">
            </label>
            <button type="button" onclick="s360DecideAmbassadorRequest('${safe(r.id)}','approve')">Approve</button>
            <button type="button" onclick="s360DecideAmbassadorRequest('${safe(r.id)}','reject')">Reject</button>
          </td></tr>`).join("")||'<tr><td colspan="5">No pending requests.</td></tr>'}</tbody></table></div>
    </section>
    <section class="dashboard-card">
      <h3>Ambassadors</h3>
      <label class="s360-form-field" style="max-width:260px">Filter by status
        <select onchange="s360SetAmbassadorStatusFilter(this.value)">
        ${["all","Pending Activation","Active","Offboarded"].map(item=>`<option value="${safe(item)}" ${ambassadorStatusFilter===item?"selected":""}>${item==="all"?"All Ambassadors":safe(item)}</option>`).join("")}
        </select>
      </label>
      <p id="s360-ambassador-message" role="status">${safe(errorMessage || (loading?"Loading...":ambassadors.length+" record(s) within your access scope"))}</p>
      <div style="overflow-x:auto"><table class="s360-management-table"><thead><tr><th>Name</th><th>Login ID</th><th>SHARE Membership ID</th><th>Employer</th><th>Store</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${ambassadors.filter(a=>ambassadorStatusFilter==="all"||ambassadorStatus(a)===ambassadorStatusFilter).map(a=>`<tr><td>${safe(a.display_name)}</td><td>${safe(a.login||a.share_ambassador_id)}</td><td>${safe(a.share_membership_id||"Not provided")}</td><td>${safe(a.employer)}</td><td>${safe(a.store)}</td><td>${safe(ambassadorStatus(a))}</td>
      <td><button type="button" onclick="s360EditAmbassador('${safe(a.id)}')">Edit</button> <button type="button" onclick="s360ResetAmbassadorPassword('${safe(a.user_id)}')">Reset password</button> <button type="button" onclick="changeAmbassadorStatus('${safe(a.id)}','${a.status==="active"?"deactivate":"activate"}')">${a.status==="active"?"Deactivate":"Activate"}</button></td></tr>`).join("")}</tbody></table></div>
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
 const fields=["display_name","employer","country","business_unit","brand","store","external_staff_id","manager_name","share_membership_id"];
 const data={};
 for(const field of fields){
   const next=prompt("Edit "+field.replaceAll("_"," "),a[field]||"");
   if(next===null)return;
   data[field]=next.trim();
 }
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
  const password=prompt("Enter a new temporary password (minimum 12 characters). It expires after 7 days.");
  if(password===null)return;
  if(password.length<12 || password.length>128){alert("Temporary password must be 12-128 characters.");return;}
  try{
    await apiRequest("/api/users/reset-password",{method:"POST",body:{user_id:userId,password}});
    alert("Temporary password saved. The user's previous sessions have been revoked. On next login they must change the password.");
  }catch(error){alert(error.message||"Password reset failed");}
}
