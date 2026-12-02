import { USERS } from "../data/platformData.js";
import {isCorporateApiMode as isProductionMode} from "./apiAuthClient.js";

/* =========================================================
   SERVICE: User Context Service

   PURPOSE:
   Provides authenticated user and organisational metadata
   to platform workflows.

   BUSINESS MEANING:
   Prevents Ambassadors from repeatedly entering known
   identity, BU, brand and store data.

   INPUTS:
   Role key.

   OUTPUTS:
   Profile and submission context.

   USED BY:
   Feedback, SHARE Wall, Manual Transactions, Training,
   Service Pulse and Reports.

   CHANGE IMPACT:
   Changes may affect all submissions, reporting hierarchy,
   permissions and analytics.
========================================================= */

let liveContext = null;
export function setAuthenticatedAmbassador(user,ambassador){
  if(!ambassador){liveContext=null;return;}
  liveContext = {userId:user.id,staffId:ambassador.share_ambassador_id,loginId:ambassador.login||ambassador.share_ambassador_id,shareId:ambassador.share_membership_id||"",
    employeeId:ambassador.external_staff_id||"",name:user.display_name,initials:user.display_name.split(/\s+/).map(x=>x[0]).join("").slice(0,2),
    role:"Ambassador",country:ambassador.country,businessUnit:ambassador.business_unit,brand:ambassador.brand,
    store:ambassador.store,location:ambassador.store,manager:ambassador.manager_name||"",employer:ambassador.employer};
}
export function getUserContext(role = "ambassador") {
  if (isProductionMode && !liveContext && role==="ambassador") return {userId:"",staffId:"",name:"Ambassador",country:"",businessUnit:"",brand:"",store:"",location:""};
  return liveContext && role==="ambassador" ? {...liveContext} : { ...(USERS[role] || USERS.ambassador) };
}

export function buildSubmissionContext(role = "ambassador") {
  const user = getUserContext(role);

  return {
    userId: user.userId,
    staffId: user.staffId,
    loginId: user.loginId,
    employeeId: user.employeeId,
    shareId: user.shareId,
    ambassadorName: user.name,
    country: user.country,
    businessUnit: user.businessUnit,
    brand: user.brand,
    store: user.store,
    location: user.location
  };
}
