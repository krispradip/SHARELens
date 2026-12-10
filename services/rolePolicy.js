/**
 * SHARE Service360 - frontend route policy.
 *
 * Defense in depth for the existing demo shell only.
 * IMPORTANT: This is NOT authentication, API authorization or database RBAC.
 * The production API must independently verify authenticated identities,
 * per-resource permissions and organisation/store scope on EVERY request.
 */
export const ROLE_ROUTES = Object.freeze({
  ambassador: Object.freeze(["home","performance","service-pulse","communications","feedback","suggestions","manual-transaction","share-wall","training","training-online","training-physical","knowledge","reports","knowledge-check","status"]),
  manager: Object.freeze(["home","team-performance","team-attention","team-leaderboard","team-service-pulse","training-overview","knowledge-gaps","manager-knowledge","ambassadors","manager-onboarding","manager-acquisition","manager-communications","manager-hub"]),
  service: Object.freeze(["home","group-performance","group-attention","group-leaderboard","service-pulse","audit","group-training","group-gaps","group-knowledge","group-ambassadors","ambassador-management","group-onboarding","group-acquisition","group-communications","group-hub","group-recognition","group-actions"]),
  admin: Object.freeze(["home","integrations","knowledge-sources","users-access","ambassador-management","roles","identity","frameworks","notifications","engagement-leaderboard","audit-log"])
});
let activeProfile=null;
export function setActiveRoleProfile(user){
 activeProfile=user?.role_profile_system===false&&Array.isArray(user.permissions)
   ?{role:user.role,permissions:new Set(user.permissions)}:null;
}
function requiredRoutePermission(page){
 if(page==="roles")return "manage_roles";
 if(page==="users-access")return "manage_users";
 if(["ambassador-management","group-onboarding"].includes(page))return "manage_ambassadors";
 if(["group-communications","manager-communications"].includes(page))return "manage_campaigns";
 if(["group-training","group-gaps","group-actions"].includes(page))return "manage_training";
 if(["integrations","identity","notifications"].includes(page))return "manage_integrations";
 if(["frameworks"].includes(page))return "manage_scoring";
 if(["service-pulse","feedback","suggestions","manual-transaction","share-wall"].includes(page))return "submit_forms";
 if(page==="reports"||page.includes("performance")||page.includes("leaderboard")||page.includes("audit")||page.includes("acquisition")||page.includes("attention"))return "view_reports";
 return "read";
}
export function canAccessRoute(role,page){
 if(typeof page!=="string"||!Object.hasOwn(ROLE_ROUTES,role)||!ROLE_ROUTES[role].includes(page))return false;
 if(!activeProfile||activeProfile.role!==role)return true;
 return activeProfile.permissions.has(requiredRoutePermission(page));
}
