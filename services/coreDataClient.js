import {apiRequest,isCorporateApiMode} from "./apiAuthClient.js";
import {hydrateAmbassadorScoringPolicy,clearAmbassadorScoringPolicy} from "./ambassadorScoreService.js";
import {hydrateSubmissions,clearSubmissions} from "./submissionService.js";
import {hydrateManagementData,clearManagementData} from "./managementActionService.js";
import {setAuthenticatedAmbassador} from "./userContextService.js";
import {hydrateLastLogin,clearLoginActivity} from "./userActivityService.js";
import {AMBASSADOR_PERFORMANCE,AMBASSADOR_KPIS,ACQUISITION,COMMUNICATIONS,TRAINING} from "../data/platformData.js";
import {BU_LEAD_DASHBOARD,PROGRAMME_LEAD_DASHBOARD,MANAGEMENT_CAMPAIGNS,MANAGEMENT_AMBASSADORS,MANAGEMENT_TRAINING,MANAGEMENT_SUBMISSIONS,MANAGEMENT_ONBOARDING,MANAGEMENT_KNOWLEDGE_CHECKS,MANAGEMENT_RECOGNITION} from "../data/managementData.js";

let dashboard=null,leaderboard=null,coreReady=false;
export const currentDashboard=()=>dashboard;
export const currentLeaderboard=()=>leaderboard;
export function resetCoreData(){
  dashboard=null;leaderboard=null;coreReady=false;
  clearSubmissions();clearManagementData();clearLoginActivity();setAuthenticatedAmbassador(null,null);clearAmbassadorScoringPolicy();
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
    const campaign=model.campaignSummary||{};
    for(const key of Object.keys(campaign))campaign[key]=null;
    const training=model.trainingSummary||{};
    for(const key of Object.keys(training))training[key]=null;
    for(const key of Object.keys(model.submissions||{}))model.submissions[key]=submissions[
      key==="shareWall"?"share-wall":key==="physicalTraining"?"physical-training":
      key==="manualTransactions"?"manual-transaction":key==="suggestions"?"suggestion":key]||0;
    for(const groupName of ["recognition","servicePulseSummary"]){
      if(model[groupName])for(const key of Object.keys(model[groupName]))model[groupName][key]=null;
    }
  }
}
export async function loadCoreData(user){
  if(!isCorporateApiMode)return;
  const [core,metrics,ranks,scoring]=await Promise.all([
    apiRequest("/api/core/bootstrap"),
    apiRequest("/api/core/dashboard"),
    apiRequest("/api/core/leaderboard"),
    apiRequest("/api/core/scoring-policy")
  ]);
  resetCoreData();
  applyNumbers(metrics);
  hydrateSubmissions(core.submissions||[]);
  hydrateAmbassadorScoringPolicy(scoring.policy);
  hydrateManagementData(core);
  setAuthenticatedAmbassador(user,core.ambassador);
  if(core.user?.last_login_at)hydrateLastLogin(user.id,core.user.last_login_at);
  COMMUNICATIONS.splice(0,COMMUNICATIONS.length);
  MANAGEMENT_CAMPAIGNS.splice(0,MANAGEMENT_CAMPAIGNS.length);
  // All Service Pulse metrics derive from the same persisted scoped assessment set.
  // Exclude non-finite and out-of-range data and do not treat missing scores as zero.
  const pulseByAmbassador=new Map();
  for(const item of core.submissions||[]){
    if(item.type!=="service-pulse" || ["draft","rejected"].includes(item.status))continue;
    const raw=item.data?.score;
    if(raw===null||raw===undefined||raw==="")continue;
    const value=Number(raw);
    if(!Number.isFinite(value)||value<0||value>100)continue;
    const id=String(item.context?.userId||"");
    if(!id)continue;
    if(!pulseByAmbassador.has(id))pulseByAmbassador.set(id,[]);
    pulseByAmbassador.get(id).push(value);
  }
  const mean=arr=>arr.length?Math.round(10*arr.reduce((a,b)=>a+b,0)/arr.length)/10:null;
  const pulseForUser=id=>mean(pulseByAmbassador.get(String(id))||[]);
  const pulseForGroup=rows=>mean(rows.flatMap(a=>pulseByAmbassador.get(String(a.user_id))||[]));
  const scoreForGroup=rows=>mean(rows.map(a=>scoreByAmbassador.get(a.id)).filter(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))));
  const allPulseValues=[...pulseByAmbassador.values()].flat();
  const overallPulse=mean(allPulseValues);
  if(user.role==="ambassador")AMBASSADOR_KPIS.servicePulse.actual=overallPulse;
  const scoreByAmbassador=new Map((ranks.items||[]).filter(x=>x.ambassadorUuid).map(x=>[x.ambassadorUuid,x.performanceScore??null]));
  MANAGEMENT_AMBASSADORS.splice(0,MANAGEMENT_AMBASSADORS.length);
  MANAGEMENT_AMBASSADORS.push(...(core.ambassadors||[]).map(a=>({
    id:a.id,name:a.display_name||a.share_ambassador_id,staffId:a.share_ambassador_id,
    bu:a.business_unit,brand:a.brand,store:a.store,country:a.country,
    accountStatus:a.status,
    lastLogin:a.last_login_at||"",score:scoreByAmbassador.get(a.id)??null,activity:a.status==="inactive"?"Offboarded":a.last_login_at && Date.now()-new Date(a.last_login_at).getTime()<=60*86400000?"Active":"Needs inactivity review",sharePerformance:null,
    acquisition:null,salesPenetration:null,servicePulse:pulseForUser(a.user_id),ambassadorPerformance:scoreByAmbassador.get(a.id)??null,trainingCompletion:null,knowledgeScore:null
  })));
  MANAGEMENT_SUBMISSIONS.splice(0,MANAGEMENT_SUBMISSIONS.length);
  const labelMap=[["feedback","Feedback"],["suggestion","Suggestions"],["share-wall","SHARE Wall"],
    ["physical-training","Physical Training / Huddles"],["manual-transaction","Manual Transactions"],
    ["service-pulse","Service Pulse"],["knowledge-check","Knowledge Checks"]];
  for(const [key,label] of labelMap)MANAGEMENT_SUBMISSIONS.push({
    type:label,total:metrics.submissions?.[key]||0,thisMonth:metrics.submissions?.[key]||0,
    awaitingReview:null,source:"SHARE Service360"
  });
  // Construct organisation dashboards from authenticated, scope-filtered API records.
  const people=core.ambassadors||[];
  const recentlyActive=a=>a.status==="active"&&a.last_login_at&&Date.now()-new Date(a.last_login_at).getTime()<=60*86400000;
  const activeRate=rows=>rows.length?Math.round(1000*rows.filter(recentlyActive).length/rows.length)/10:null;
  const grouping=key=>{
    const by=new Map();
    for(const a of people){
      const label=a[key]||"Unassigned";
      if(!by.has(label))by.set(label,[]);
      by.get(label).push(a);
    }
    return [...by].map(([name,rows])=>({
      name,ambassadors:rows.length,activeRate:activeRate(rows),
      sharePerformance:null,ambassadorPerformance:scoreForGroup(rows),salesPenetration:null,servicePulse:pulseForGroup(rows)
    })).sort((a,b)=>a.name.localeCompare(b.name));
  };
  BU_LEAD_DASHBOARD.brands=grouping("brand");
  PROGRAMME_LEAD_DASHBOARD.businessUnits=grouping("business_unit");
  for(const model of [BU_LEAD_DASHBOARD,PROGRAMME_LEAD_DASHBOARD]){
    model.ambassadorPerformance=scoreForGroup(people);
    model.activeAmbassadors=people.filter(recentlyActive).length;
    model.activeRate=activeRate(people);
  }
  for(const model of [BU_LEAD_DASHBOARD,PROGRAMME_LEAD_DASHBOARD])model.servicePulse=overallPulse;
  PROGRAMME_LEAD_DASHBOARD.servicePulseSummary.score=overallPulse;
  PROGRAMME_LEAD_DASHBOARD.servicePulseSummary.assessments=allPulseValues.length;
  // Compliant-store percentage applies only to stores with actual Service Pulse assessments.
  const stores=new Map();
  for(const item of core.submissions||[]){
    if(item.type!=="service-pulse")continue;
    const score=Number(item.data?.score);
    const store=String(item.data?.assessedStore||"").trim().toLowerCase();
    const location=String(item.data?.assessedLocation||"").trim().toLowerCase();
    if(!store||!location||!Number.isFinite(score)||score<0||score>100)continue;
    const key=store+"|"+location;
    if(!stores.has(key))stores.set(key,[]);
    stores.get(key).push(score);
  }
  const scoredStores=[...stores.values()].map(mean).filter(x=>x!==null);
  PROGRAMME_LEAD_DASHBOARD.servicePulseSummary.compliantStores=scoredStores.length?
    Math.round(100*scoredStores.filter(x=>x>=85).length/scoredStores.length):null;
  MANAGEMENT_ONBOARDING.splice(0,MANAGEMENT_ONBOARDING.length);
  MANAGEMENT_ONBOARDING.push(...people.map(a=>({
    id:a.id,name:a.display_name||a.share_ambassador_id,brand:a.brand,store:a.store,
    account:"Created",firstLogin:a.last_login_at?"Complete":"Pending",
    training:"Integration pending",knowledge:"Integration pending",personalQr:"Integration pending",
    status:a.status==="inactive"?"Offboarded":a.last_login_at?"Active":"Awaiting first login"
  })));
  MANAGEMENT_KNOWLEDGE_CHECKS.splice(0,MANAGEMENT_KNOWLEDGE_CHECKS.length);
  MANAGEMENT_RECOGNITION.splice(0,MANAGEMENT_RECOGNITION.length);
  for(const item of ranks.items||[])MANAGEMENT_RECOGNITION.push({
    rank:item.rank,ambassador:item.ambassadorId,bu:item.businessUnit,brand:item.brand,
    performance:item.performanceScore??null,engagements:item.engagements,acquisition:null,recognition:"Recorded programme activity"
  });
  const campaignRows=(core.communications||[]).filter(x=>x.type==="Campaign"&&x.status==="Live");
  const broadcasts=(core.communications||[]).filter(x=>x.type==="Broadcast"&&x.status==="Live");
  const rate=(rows)=>{const sent=rows.reduce((sum,x)=>sum+(x.sent||0),0);
    const replies=rows.reduce((sum,x)=>sum+(x.participated||0),0);
    return sent?Math.round(100*replies/sent):null;};
  BU_LEAD_DASHBOARD.campaignSummary={active:0,participationRate:rate(campaignRows),
    broadcasts:0,acknowledgementRate:rate(broadcasts)};
  PROGRAMME_LEAD_DASHBOARD.campaignSummary={active:0,participationRate:rate(campaignRows),
    submissions:metrics.communications?.campaign?.responses||0,participatingStores:null};
    MANAGEMENT_TRAINING.onlineCourses.splice(0,MANAGEMENT_TRAINING.onlineCourses.length);
  MANAGEMENT_TRAINING.physicalSessions.splice(0,MANAGEMENT_TRAINING.physicalSessions.length);
  TRAINING.online.courses.splice(0,TRAINING.online.courses.length);
  dashboard=metrics;leaderboard=ranks;
  coreReady=true;
}
export const coreDataReady=()=>coreReady;
export async function refreshCoreData(user){
  if(!isCorporateApiMode)return;
  await loadCoreData(user);
}
