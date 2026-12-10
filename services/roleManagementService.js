import {apiRequest,isCorporateApiMode} from "./apiAuthClient.js";
let roles=[],bounds={},labels={},error="",editingRoleId=null;
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export const getRoleProfiles=()=>roles;
export const roleProfilesError=()=>error;
export function renderRoleProfileOptions(base,selected=""){
 const matching=roles.filter(r=>r.base_role===base);
 return matching.map(r=>'<option value="'+esc(r.id)+'" '+(selected===r.id?'selected':'')+'>'+esc(r.name)+(r.is_system?" (default)":"")+'</option>').join("");
}
export function renderRoleAssignmentSelect(base,selected="",name="role_profile_id"){
 return '<label class="s360-form-field">Assigned Role / Permissions <select name="'+esc(name)+'" class="s360-assigned-role" required>'+
   renderRoleProfileOptions(base,selected)+'</select></label>';
}
export async function loadRoleProfiles(){
 if(!isCorporateApiMode)return;
 try{const data=await apiRequest("/api/rbac/roles");roles=data.items||[];bounds=data.permission_bounds||{};labels=data.permission_labels||{};error="";}
 catch(e){error=e.message||"Unable to load roles";}
 window.s360RoleDefinitionsLoaded?.();
}
export function renderRolesPage(){
 const editing=roles.find(x=>x.id===editingRoleId&&!x.is_system);
 return '<section class="page-heading"><span class="section-label">IDENTITY & ACCESS</span><h1>Roles & Permissions</h1><p>Create access profiles with permissions that are saved to the database and assigned to individual accounts. Base access levels enforce existing organisation scope and security boundaries.</p></section>'+
 '<section class="dashboard-card"><h3>Create Role</h3><form onsubmit="s360CreateRole(event)" id="s360-role-form">'+
 '<div class="s360-profile-grid"><label class="s360-form-field">Role name<input name="name" required minlength="3" maxlength="120" placeholder="e.g. Mall Operations Viewer"></label>'+
 '<label class="s360-form-field">Base access level<select name="base_role" onchange="s360RoleBaseChanged(this.value)"><option value="ambassador">Ambassador</option><option value="manager">BU Lead</option><option value="service">Programme Lead</option></select></label></div>'+
 '<p>Permissions available for this access level:</p><div id="s360-role-permission-options">'+permissionCheckboxes("ambassador")+'</div>'+
 '<p id="s360-role-message" role="status">'+esc(error)+'</p><button type="submit" class="primary-button">Create Role</button></form></section>'+
 (editing?'<section class="dashboard-card"><h3>Edit Role: '+esc(editing.name)+'</h3>'+
 '<form id="s360-edit-role-form" onsubmit="s360SaveRole(event)">'+
 '<label class="s360-form-field">Role name<input required minlength="3" maxlength="120" name="name" value="'+esc(editing.name)+'"></label>'+
 '<p>Base access level: '+esc(editing.base_role)+' (fixed for security)</p>'+
 '<div class="s360-profile-grid">'+permissionCheckboxes(editing.base_role,editing.permissions)+'</div>'+
 '<button type="submit" class="primary-button">Save Role</button> <button type="button" onclick="s360CancelRoleEdit()">Cancel</button>'+
 '</form></section>':'')+
 '<section class="dashboard-card"><h3>Existing Roles</h3><div style="overflow-x:auto"><table class="s360-management-table"><thead><tr><th>Role</th><th>Base Access</th><th>Permissions</th><th>Action</th></tr></thead><tbody>'+
 roles.map(x=>'<tr><td>'+esc(x.name)+(x.is_system?' (protected)':'')+'</td><td>'+esc(x.base_role)+'</td><td>'+esc((x.permissions||[]).map(p=>labels[p]||p).join(", "))+'</td><td>'+(x.is_system?'Default role':'<button onclick="s360EditRole(\''+esc(x.id)+'\')">Edit</button>')+'</td></tr>').join("")+'</tbody></table></div></section>';
}
function permissionCheckboxes(base,selected){
 return (bounds[base]||["read","submit_forms"]).map(p=>
 p==="read"?
 '<label style="display:block;margin:8px 0"><input type="checkbox" checked disabled> '+esc(labels[p]||p)+' (required)<input type="hidden" name="permission" value="read"></label>':
 '<label style="display:block;margin:8px 0"><input type="checkbox" name="permission" value="'+esc(p)+'" '+(!selected||selected.includes(p)?'checked':'')+'> '+esc(labels[p]||p)+'</label>'
 ).join("");
}
export function changeRoleBase(base){const node=document.getElementById("s360-role-permission-options");if(node)node.innerHTML=permissionCheckboxes(base);}
export async function createRole(event){
 event.preventDefault();const form=event.currentTarget,values=new FormData(form);
 const data={name:values.get("name"),base_role:values.get("base_role"),permissions:values.getAll("permission")};
 const status=document.getElementById("s360-role-message");
 try{await apiRequest("/api/rbac/roles",{method:"POST",body:data});await loadRoleProfiles();window.s360RolesPageRefresh?.();}
 catch(e){if(status)status.textContent=e.message;}
}
export function editRole(id){
 const role=roles.find(r=>r.id===id&&!r.is_system);if(!role)return;
 editingRoleId=id;
 window.s360RolesPageRefresh?.();
}
export function cancelRoleEdit(){editingRoleId=null;window.s360RolesPageRefresh?.();}
export async function saveRole(event){
 event.preventDefault();
 const role=roles.find(r=>r.id===editingRoleId&&!r.is_system);if(!role)return;
 const form=event.currentTarget,values=new FormData(form);
 const data={name:values.get("name"),permissions:[...new Set(values.getAll("permission"))]};
 try{await apiRequest("/api/rbac/roles/"+encodeURIComponent(role.id),{method:"PATCH",body:data});
  editingRoleId=null;await loadRoleProfiles();window.s360RolesPageRefresh?.();
 }catch(e){alert(e.message||"Unable to update role");}
}
