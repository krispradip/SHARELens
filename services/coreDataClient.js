import {apiRequest,isCorporateApiMode} from "./apiAuthClient.js";
import {hydrateSubmissions,clearSubmissions} from "./submissionService.js";
import {hydrateManagementData,clearManagementData} from "./managementActionService.js";
import {setAuthenticatedAmbassador} from "./userContextService.js";
import {hydrateLastLogin,clearLoginActivity} from "./userActivityService.js";
import {AMBASSADOR_PERFORMANCE,AMBASSADOR_KPIS,ACQUISITION,COMMUNICATIONS,TRAINING} from "../data/platformData.js";
import {BU_LEAD_DASHBOARD,PROGRAMME_LEAD_DASHBOARD,MANAGEMENT_CAMPAIGNS,MANAGEMENT_AMBASSADORS,MANAGEMENT_TRAINING} from "../data/managementData.js";

let dashboard=null,leaderboard=null,coreReady=false;
export const currentDashboard=()=>dashboard;
export const currentLeaderboard=()=>leaderboard;
export function resetCoreData(){
  dashboard=null;leaderboard=null;coreReady=false;
  clearSubmissions();clearManagementData();clearLoginActivity();setAuthenticatedAmbassador(null,null);
}
function applyNumbers(payload){
  const submissions=payload.submissions||{};
  const campaigns=payload.communications?.campaign||{assigned:0,responses:0};
  const broadcasts=payload.communications?.broadcast||{assigned:0,responses:0};
  AMBASSADOR_PERFORMANCE.campaignParticipation.available=0;
  AMBASSADOR_PERFORMANCE.campaignParticipation.participated=0; // saved responses counted from actual submissions
  AMBASSADOR_PERFORMANCE.broadcastAcknowledgement.sent=0;
  AMBASSADOR_PERFORMANCE.broadcastAcknowledgement.acknowledged=0;
  AMBASSADOR_PERFORMANCE.feedbackSuggestions.baselineFeedback=0;
  AMBASSADOR_PERFORMANCE.feedbackSuggestions.baselineSuggestions=0;
  AMBASSADOR_PERFORMANCE.shareWall.submitted=0;
  AMBASSADOR_KPIS.acquisition.actual=null;
  AMBASSADOR_KPIS.penetration.actual=null;
  AMBASSADOR_KPIS.performance.actual=null;
  AMBASSADOR_KPIS.servicePulse.actual=null;
  for(const metric of Object.values(AMBASSADOR_KPIS))metric.trend=null;
  ACQUISITION.membersAcquired=null;
  ACQUISITION.activeMemberRate=null;
  ACQUISITION.attributedSpend=null;
  ACQUISITION.qrReference=null;
  for(const model of [BU_LEAD_DASHBOARD,PROGRAMME_LEAD_DASHBOARD]){
    model.totalAmbassadors=payload.ambassadors||0;
    model.activeAmbassadors=null;model.activeRate=null;
    model.sharePerformance=null;model.ambassadorPerformance=null;
    model.acquisition=null;model.salesPenetration=null;model.totalSalesAed=null;
    model.servicePulse=null;model.trainingCompletion=null;model.knowledgeScore=null;
    model.brands=[];model.businessUnits=[];model.requiresAttention=[];
  }
}
export async function loadCoreData(user){
  if(!isCorporateApiMode)return;
  resetCoreData();
  const [core,metrics,ranks]=await Promise.all([
    apiRequest("/api/core/bootstrap"),
    apiRequest("/api/core/dashboard"),
    apiRequest("/api/core/leaderboard")
  ]);
  hydrateSubmissions(core.submissions||[]);
  hydrateManagementData(core);
  setAuthenticatedAmbassador(user,core.ambassador);
  if(core.user?.last_login_at)hydrateLastLogin(user.id,core.user.last_login_at);
  COMMUNICATIONS.splice(0,COMMUNICATIONS.length);
  MANAGEMENT_CAMPAIGNS.splice(0,MANAGEMENT_CAMPAIGNS.length);
  MANAGEMENT_AMBASSADORS.splice(0,MANAGEMENT_AMBASSADORS.length);
  MANAGEMENT_AMBASSADORS.push(...(core.ambassadors||[]).map(a=>({
    id:a.id,name:a.display_name||a.share_ambassador_id,staffId:a.share_ambassador_id,
    bu:a.business_unit,brand:a.brand,store:a.store,country:a.country,
    lastLogin:a.last_login_at||"",activity:"Unknown",sharePerformance:null,ambassadorPerformance:null,
    acquisition:null,salesPenetration:null,servicePulse:null,trainingCompletion:null,knowledgeScore:null
  })));
  MANAGEMENT_TRAINING.onlineCourses.splice(0,MANAGEMENT_TRAINING.onlineCourses.length);
  MANAGEMENT_TRAINING.physicalSessions.splice(0,MANAGEMENT_TRAINING.physicalSessions.length);
  TRAINING.online.courses.splice(0,TRAINING.online.courses.length);
  dashboard=metrics;leaderboard=ranks;
  applyNumbers(metrics);
  coreReady=true;
}
export const coreDataReady=()=>coreReady;
export async function refreshCoreData(user){
  if(!isCorporateApiMode)return;
  await loadCoreData(user);
}
