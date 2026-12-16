import {apiRequest} from "../services/apiAuthClient.js";
import {getRoleProfiles,renderRoleAssignmentSelect,renderRoleProfileOptions} from "../services/roleManagementService.js";
import {renderUatRecoveryPanel,loadUatRecovery,getPendingHandoverForUser} from "../services/ambassadorRequestsService.js";
let users=[],message="Open this page to manage accounts.";
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export function renderUserManagementPage(){
  return `<section class="page-heading"><span class="section-label">IDENTITY & ACCESS</span><h1>Users & Access</h1>
  <p>Create Programme Lead and BU Lead logins, and reset credentials. Ambassador accounts are managed separately.</p></section>
  <section class="dashboard-card"><h3>Create User</h3>
    <form id="s360-create-user-form" onsubmit="createLeadAccount(event)">
      <div class="s360-profile-grid">
        <label class="s360-form-field">Role
          <select name="role" id="s360-lead-role" onchange="s360LeadRoleChanged()" required>
            <option value="service">Programme Lead</option>
            <option value="manager">BU Lead</option>
          </select>
        </label>
        <div id="s360-lead-role-assignment">${renderRoleAssignmentSelect("service")}</div>
        <label class="s360-form-field">Full name<input name="display_name" required maxlength="120"></label>
        <label class="s360-form-field">Email Address *<input name="email_address" type="email" autocomplete="email" required maxlength="254" placeholder="name@company.com"></label>
        <label class="s360-form-field">Login username<input name="login" autocomplete="username" required maxlength="120"></label>

      </div>
      <div id="s360-programme-lead-scope">
        <p><strong>Programme:</strong> SHARE &nbsp; · &nbsp; <strong>Brand:</strong> SHARE &nbsp; · &nbsp; <strong>Country coverage:</strong> All countries</p>
        <p class="s360-muted">These values are assigned automatically to Programme Leads.</p>
      </div>
      <div id="s360-bu-lead-scope" hidden>
        <h4>BU Lead access scope</h4>
        <p class="s360-muted">Assign the country, business unit, brand and location this BU Lead can access. Use All for wider coverage; a specific selection restricts access.</p>
        <div class="s360-profile-grid">
          <label class="s360-form-field">Country<select name="country" disabled required>
            <option value="">Select country</option>
            <option value="UAE">United Arab Emirates</option>
            <option value="Saudi Arabia">Saudi Arabia</option>
            <option value="Oman">Oman</option>
            <option value="Bahrain">Bahrain</option>
            <option value="Kuwait">Kuwait</option>
            <option value="Qatar">Qatar</option>
            <option value="Egypt">Egypt</option>
            <option value="*">All countries</option>
          </select></label>
          <label class="s360-form-field">Business Unit<select name="business_unit" disabled required>
            <option value="">Select business unit</option>
            <option value="Shopping Malls">Shopping Malls</option>
            <option value="Carrefour">Carrefour</option>
            <option value="Entertainment">Entertainment</option>
            <option value="Lifestyle">Lifestyle</option>
            <option value="Tenant">Tenant</option>
            <option value="*">All business units</option>
          </select></label>
          <label class="s360-form-field">Brand<input name="brand" value="*" disabled required maxlength="120" placeholder="Brand name, or * for all"></label>
          <label class="s360-form-field">Store / Mall Location<input name="store" value="*" disabled required maxlength="120" placeholder="Store or mall name, or * for all"></label>
        </div>
      </div>
      <p class="s360-muted">Login username and email are separate. Until email delivery is configured, Admin can reveal and copy the automatically generated temporary password. Users must change it on first sign-in.</p>
      <div class="s360-form-actions"><button type="submit" class="primary-button s360-compact-button">Create User</button></div>
    </form></section>
  ${renderUatRecoveryPanel()}
  <section class="dashboard-card" style="margin-top:18px"><h3>Existing Users</h3><p id="s360-users-message" role="status">${esc(message)}</p>
   <div style="overflow-x:auto"><table class="s360-management-table"><thead><tr><th>Name</th><th>Email</th><th>Login</th><th>Role</th><th>Status</th><th>Reset</th></tr></thead><tbody>
   ${users.map(u=>`<tr><td>${esc(u.display_name)}</td><td>${esc(u.email_address||"Not provided")}</td><td>${esc(u.login)}</td><td>${esc(getRoleProfiles().find(p=>p.id===u.role_profile_id)?.name||u.role)}</td><td>${esc(u.status)}</td><td><button onclick="s360EditLead('${esc(u.id)}')">Edit</button> <button onclick="resetLeadPassword('${esc(u.id)}')">Reset password</button> <button type="button" data-s360-user-reveal="${esc(u.id)}" onclick="s360RevealUserTempPassword('${esc(u.id)}')" ${getPendingHandoverForUser(u.id)?"":"disabled"} title="${getPendingHandoverForUser(u.id)?"Reveal pending temporary password once":"No pending temporary password"}">Reveal Temp Password</button></td></tr>`).join("")}</tbody></table></div>
  </section>`;
}
export async function loadUserManagement(){
 try{let result=await apiRequest("/api/users");users=result.items||[];message=users.length+" account(s)";}catch(e){message=e.message;}
 window.refreshUserManagementPage?.();
}
export async function createLeadAccount(event){
 event.preventDefault();const form=event.currentTarget;const d=Object.fromEntries(new FormData(form).entries());
 const scope=d.role==="service"?{country:"*",business_unit:"SHARE",brand:"SHARE",store:"*"}:{country:d.country,business_unit:d.business_unit,brand:d.brand,store:d.store};
 const body={login:d.login,email_address:d.email_address,display_name:d.display_name,role:d.role,role_profile_id:d.role_profile_id,scopes:[scope]};
 try{const result=await apiRequest("/api/users",{method:"POST",body});form.reset();toggleLeadRoleFields();await loadUserManagement();if(result.email_status==="queued_uat")await loadUatRecovery();}
 catch(e){const node=document.getElementById("s360-users-message");if(node)node.textContent=e.message;}
}
export async function resetLeadPassword(id){
 if(!confirm("Queue a temporary password for authorised Admin/Programme Lead handover?"))return;
 try{const result=await apiRequest("/api/users/reset-password",{method:"POST",body:{user_id:id}});
   if(result.email_status==="queued_uat"){alert("Recovery queued. Reveal Once under Credential Handover to copy and share the generated password.");await loadUatRecovery();}
   else alert("Password instructions accepted for email delivery.");
 }catch(e){alert(e.message||"Reset failed");}
}
export function clearUserManagement(){users=[];message="";}

export async function editLeadUser(id){
  try{
    const result=await apiRequest("/api/users/"+encodeURIComponent(id));
    const u=result.user;
    if(!["service","manager"].includes(u.role)){alert("Administrator and Ambassador profiles use their dedicated management screens.");return;}
    const scope=result.scopes?.[0]||{country:"*",business_unit:"*",brand:"*",store:"*"};
    const name=prompt("Full name",u.display_name);if(name===null)return;
    const email=prompt("Email address",u.email_address||"");if(email===null)return;
    const role=prompt("Role (service = Programme Lead; manager = BU Lead)",u.role);if(role===null)return;
    const profiles=getRoleProfiles().filter(p=>p.base_role===role.trim());
    const roleChoice=prompt("Assigned role: "+profiles.map((p,i)=>(i+1)+". "+p.name).join(" | ")+"\nEnter role number",String(Math.max(0,profiles.findIndex(p=>p.id===u.role_profile_id))+1));
    if(roleChoice===null)return;
    const selectedProfile=profiles[Number(roleChoice)-1];if(!selectedProfile){alert("Choose a valid role number.");return;}
    const status=prompt("Status (active/inactive)",u.status);if(status===null)return;
    const changed=role.trim()==="service"
      ? {country:"*",business_unit:"SHARE",brand:"SHARE",store:"*"}
      : {};
    if(role.trim()!=="service"){
      const fields=["country","business_unit","brand","store"];
      for(const field of fields){
        const value=prompt("Assigned "+field+" (* = all)",scope[field]||"*");if(value===null)return;
        changed[field]=value.trim();
      }
    }
    await apiRequest("/api/users/"+encodeURIComponent(id),{method:"PATCH",body:{
      display_name:name.trim(),email_address:email.trim(),role:role.trim(),role_profile_id:selectedProfile.id,status:status.trim(),scopes:[changed]
    }});
    await loadUserManagement();
  }catch(error){alert(error.message);}
}

export function toggleLeadRoleFields(){
  const role=document.getElementById("s360-lead-role")?.value;
  const assigned=document.getElementById("s360-lead-role-assignment");
  if(assigned)assigned.innerHTML=renderRoleAssignmentSelect(role);
  const programme=document.getElementById("s360-programme-lead-scope");
  const bu=document.getElementById("s360-bu-lead-scope");
  if(programme)programme.hidden=role!=="service";
  if(bu){
    bu.hidden=role!=="manager";
    bu.querySelectorAll("input,select").forEach(input=>{input.disabled=role!=="manager";});
  }
}
