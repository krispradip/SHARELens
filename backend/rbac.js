/** Database-backed role profiles. Existing system roles remain compatibility boundaries. */
export const roleBounds={
 admin:["read","manage_users","manage_roles","manage_ambassadors","manage_campaigns","manage_training","manage_integrations","manage_scoring","view_reports","submit_forms"],
 service:["read","manage_ambassadors","manage_campaigns","manage_training","view_reports","submit_forms"],
 manager:["read","view_reports","submit_forms"],
 ambassador:["read","submit_forms"]
};
export const permissionLabels={
 read:"Read programme data",manage_users:"Manage user accounts",manage_roles:"Create and assign roles",
 manage_ambassadors:"Manage Ambassador accounts and credential handovers",
 manage_campaigns:"Manage campaigns and broadcasts",manage_training:"Manage training and reviews",
 manage_integrations:"Manage integrations and platform settings",
 manage_scoring:"Manage scoring policy",view_reports:"View performance reporting",
 submit_forms:"Submit interactions, feedback and acknowledgements"
};
export async function profileFor(client,id,base,fail){
 const q=id?await client.query("SELECT id,base_role FROM s360_role_profiles WHERE id=$1",[id]):
   await client.query("SELECT id,base_role FROM s360_role_profiles WHERE code=$1 AND is_system=true",[base]);
 if(!q.rowCount||q.rows[0].base_role!==base)throw fail(400,"Selected role is not valid for this account type");
 return q.rows[0];
}
const requirement=(path,method)=>{
 if(path.startsWith("/api/rbac/"))return "manage_roles";
 if(path.startsWith("/api/uat/password-handovers"))return "manage_ambassadors";
 if(path==="/api/users/reset-password")return "manage_ambassadors";
 if(path.startsWith("/api/users"))return "manage_users";
 if(path.startsWith("/api/ambassadors"))return method==="GET"?"read":"manage_ambassadors";
 if(path.startsWith("/api/ambassador-requests"))return method==="GET"?"read":"manage_ambassadors";
 if(path.startsWith("/api/submissions"))return method==="GET"?"read":"submit_forms";
 if(path.startsWith("/api/core/")){
   if(path.includes("/admin/integrations")||path.includes("/admin/settings")||path.includes("/admin/manual-transaction-routing")||path.includes("/admin/health"))return "manage_integrations";
   if(path.includes("/admin/audit"))return "view_reports";
   if(path.includes("/scoring-policy")&&method!=="GET")return "manage_scoring";
   if(path.includes("/communications")&&method!=="GET")return "manage_campaigns";
   if(path.includes("/training")&&method!=="GET")return "manage_training";
   if(path.includes("/reviews")&&method!=="GET")return "manage_training";
   if(method==="GET")return "read";
   return "submit_forms";
 }
 return null;
};
export function enforceProfile(actor,path,method,fail){
 // Custom profile permissions narrow, never expand, existing server role and scope checks.
 if(actor.role_profile_system!==false)return;
 const needed=requirement(path,method);
 if(!needed||!Array.isArray(actor.permissions)||!actor.permissions.includes(needed))
   throw fail(403,"Permission denied by assigned role");
}
export async function handleRoles({req,res,path,actor,pool,body,json,fail,audit,transaction}){
 if(!path.startsWith("/api/rbac/"))return false;
 if(path==="/api/rbac/roles"&&req.method==="GET"){
   if(!["admin","service"].includes(actor.role))throw fail(403,"Programme Lead or Admin only");
   const q=await pool.query("SELECT id,code,name,base_role,permissions,is_system FROM s360_role_profiles ORDER BY base_role,is_system DESC,name");
   json(res,200,{items:q.rows,permission_labels:permissionLabels,permission_bounds:roleBounds});
   return true;
 }
 if(actor.role!=="admin"||(!actor.role_profile_system&&!actor.permissions?.includes("manage_roles")))throw fail(403,"Role administrator required");
 const validate=(base,permissions)=>{
   if(!Array.isArray(permissions)||!permissions.length||permissions.some(p=>!roleBounds[base]?.includes(p))||new Set(permissions).size!==permissions.length)
      throw fail(400,"Choose valid permissions for the role's access level");
   return permissions;
 };
 if(path==="/api/rbac/roles"&&req.method==="POST"){
   const d=await body(req),name=String(d.name||"").trim();
   if(name.length<3||name.length>120||!["service","manager","ambassador"].includes(d.base_role))throw fail(400,"Role name and base access level required");
   const perms=validate(d.base_role,d.permissions),code="custom-"+Math.random().toString(36).slice(2,12);
   const q=await pool.query("INSERT INTO s360_role_profiles(code,name,base_role,permissions) VALUES($1,$2,$3,$4::jsonb) RETURNING id,code,name,base_role,permissions,is_system",[code,name,d.base_role,JSON.stringify(perms)]);
   await audit(pool,actor,"role.create",null,{role_id:q.rows[0].id});
   json(res,201,{role:q.rows[0]});return true;
 }
 const match=/^\/api\/rbac\/roles\/([a-f0-9-]{36})$/.exec(path);
 if(match&&req.method==="PATCH"){
   const d=await body(req),old=await pool.query("SELECT base_role,is_system FROM s360_role_profiles WHERE id=$1",[match[1]]);
   if(!old.rowCount)throw fail(404,"Role not found");
   if(old.rows[0].is_system)throw fail(403,"Default roles are protected; create a custom role.");
   const name=String(d.name||"").trim(),perms=validate(old.rows[0].base_role,d.permissions);
   if(name.length<3||name.length>120)throw fail(400,"Valid role name required");
   const result=await transaction(async client=>{
     const q=await client.query("UPDATE s360_role_profiles SET name=$1,permissions=$2::jsonb,updated_at=now() WHERE id=$3 RETURNING id,code,name,base_role,permissions,is_system",[name,JSON.stringify(perms),match[1]]);
     await client.query("DELETE FROM s360_sessions WHERE user_id IN(SELECT id FROM s360_users WHERE role_profile_id=$1)",[match[1]]);
     await audit(client,actor,"role.update",null,{role_id:match[1]});
     return q.rows[0];
   });
   json(res,200,{role:result});return true;
 }
 throw fail(404,"Role endpoint not found");
}
