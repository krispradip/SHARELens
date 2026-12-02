import {AMBASSADOR_PERFORMANCE} from "../data/platformData.js";
import {getUserContext} from "./userContextService.js";
import {getSubmissions} from "./submissionService.js";
import {getPublishedCommunicationsForAmbassador} from "./managementActionService.js";
import {isCorporateApiMode} from "./apiAuthClient.js";

// Targets are set by the programme via PostgreSQL; no historical demonstration points.
let activePolicy = null;
export function hydrateAmbassadorScoringPolicy(policy){
  activePolicy = policy && Number.isFinite(Number(policy.campaignThreshold))
    && Number.isFinite(Number(policy.broadcastThreshold))
    && Number.isFinite(Number(policy.feedbackMonthlyThreshold))
    && Number.isFinite(Number(policy.wallMonthlyThreshold)) ? {...policy} : null;
}
export function clearAmbassadorScoringPolicy(){activePolicy=null;}
const percent=(n,d)=>d>0?Math.round(100*n/d):0;
const cap=(n,d)=>d>0?Math.min(100,100*n/d):0;
export function getAmbassadorScoreSnapshotV012(){
  const profile=getUserContext("ambassador");
  const data=getSubmissions().filter(x=>x.context?.staffId===profile.staffId && profile.staffId);
  // Corporate API has already filtered the recipient list to the logged-in Ambassador.
  const comms=getPublishedCommunicationsForAmbassador(profile);
  const campaigns=comms.filter(x=>x.type==="campaign");
  const broadcasts=comms.filter(x=>x.type==="broadcast");
  const responded=(id,type)=>data.some(x=>x.type===type&&x.data?.communicationId===id);
  const campaignAvailable=campaigns.length;
  const campaignParticipated=campaigns.filter(x=>responded(x.id,"campaign-participation")).length;
  const broadcastsSent=broadcasts.length;
  const broadcastsAcknowledged=broadcasts.filter(x=>responded(x.id,"broadcast-acknowledgement")).length;
  const now=new Date(),year=now.getFullYear(),month=now.getMonth();
  const inMonth=x=>{
    const d=new Date(x.activityAt||x.createdAt||0);
    return !Number.isNaN(d.getTime())&&d.getFullYear()===year&&d.getMonth()===month;
  };
  const feedbackCount=data.filter(x=>x.type==="feedback"&&inMonth(x)).length;
  const suggestionCount=data.filter(x=>x.type==="suggestion"&&inMonth(x)).length;
  const counts={feedbackCount,suggestionCount,combined:feedbackCount+suggestionCount};
  const wallSubmitted=data.filter(x=>x.type==="share-wall"&&inMonth(x)).length;
  const policy=isCorporateApiMode?activePolicy:{
    campaignThreshold:AMBASSADOR_PERFORMANCE.campaignParticipation.threshold,
    broadcastThreshold:AMBASSADOR_PERFORMANCE.broadcastAcknowledgement.threshold,
    feedbackMonthlyThreshold:AMBASSADOR_PERFORMANCE.feedbackSuggestions.monthlyThreshold,
    wallMonthlyThreshold:AMBASSADOR_PERFORMANCE.shareWall.expected
  };
  const threshold=policy?.feedbackMonthlyThreshold??null;
  const campaignRate=percent(campaignParticipated,campaignAvailable);
  const acknowledgementRate=percent(broadcastsAcknowledged,broadcastsSent);
  const combinedProgress=threshold?cap(counts.combined,threshold):0;
  const wallRate=policy?.wallMonthlyThreshold?cap(wallSubmitted,policy.wallMonthlyThreshold):0;
  const campaignAttainment=policy?cap(campaignRate,Number(policy.campaignThreshold)):null;
  const acknowledgementAttainment=policy?cap(acknowledgementRate,Number(policy.broadcastThreshold)):null;
  const feedbackSuggestionAttainment=policy?cap(counts.combined,Number(policy.feedbackMonthlyThreshold)):null;
  const wallAttainment=policy?cap(wallSubmitted,Number(policy.wallMonthlyThreshold)):null;
  const ambassadorPerformanceScore=policy?
    (campaignAttainment+acknowledgementAttainment+feedbackSuggestionAttainment+wallAttainment)/4:null;
  const ambassadorScoreDecimals=ambassadorPerformanceScore===null?0:
    Number.isInteger(ambassadorPerformanceScore)?0:1;
  return {counts,threshold,combinedProgress,campaignRate,acknowledgementRate,scoringPolicy:policy,
    campaignAvailable,campaignParticipated,broadcastsSent,broadcastsAcknowledged,
    wallSubmitted,wallRate,campaignAttainment,acknowledgementAttainment,
    feedbackSuggestionAttainment,wallAttainment,ambassadorPerformanceScore,
    ambassadorScoreDecimals,
    ambassadorScoreDisplay:ambassadorPerformanceScore===null?"Not configured":
      ambassadorPerformanceScore.toFixed(ambassadorScoreDecimals)};
}
