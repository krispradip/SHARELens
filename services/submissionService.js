import {apiRequest,isCorporateApiMode} from "./apiAuthClient.js";
import {buildSubmissionContext} from "./userContextService.js";

/** UI read-through cache only. PostgreSQL is the durable source of truth. */
let cache=[];
export function hydrateSubmissions(rows=[]){cache=Array.isArray(rows)?rows:[];}
export function clearSubmissions(){cache=[];}
export function getSubmissions(){return cache.slice();}
export function getSubmissionsByType(type){return cache.filter(x=>x.type===type);}
const extractDate=data=>data?.visitDate||data?.transactionDate||data?.date||null;
export async function reloadSubmissions(){
  if(!isCorporateApiMode)return getSubmissions();
  const result=await apiRequest("/api/submissions");
  hydrateSubmissions((result.items||[]).map(x=>({
    submissionId:x.id,type:x.form_key,status:x.status,createdAt:x.received_at,
    activityAt:x.activity_at,context:{staffId:x.share_ambassador_id,userId:x.user_id,
      businessUnit:x.business_unit,country:x.country,brand:x.brand,store:x.store},
    data:x.answers
  })));
  return getSubmissions();
}
export async function createSubmission(type,payload={}){
  if(!isCorporateApiMode)throw new Error("Forms require the authenticated PostgreSQL API; local storage is disabled.");
  if(["campaign-participation","broadcast-acknowledgement"].includes(type)){
    const id=payload.communicationId;
    if(!id)throw new Error("Communication identifier missing");
    const result=await apiRequest("/api/core/communications/"+encodeURIComponent(id)+"/respond",{
      method:"POST",body:{response_type:type==="broadcast-acknowledgement"?(payload.reaction==="thumbs_down"?"thumbs_down":"thumbs_up"):"participated",response:payload.response||""}
    });
    await reloadSubmissions();
    return getSubmissions().find(x=>x.data?.communicationId===id&&x.type===type)||
      {submissionId:result.item?.id,type,data:payload};
  }
  const answers={...payload};delete answers.status;
  const activityAt=extractDate(payload);
  const date=activityAt&&Number.isFinite(new Date(activityAt).getTime())?new Date(activityAt).toISOString():undefined;
  const result=await apiRequest("/api/submissions",{method:"POST",body:{form_key:type,answers,...(date?{activity_at:date}:{})}});
  const saved=result.submission;
  const submission={submissionId:saved.id,type,status:saved.status,createdAt:new Date().toISOString(),
    activityAt:saved.activity_at,context:buildSubmissionContext("ambassador"),data:answers};
  cache.unshift(submission);
  return submission;
}
export async function updateSubmission(id,changes={}){
  if(!isCorporateApiMode)throw new Error("Forms require the PostgreSQL API");
  const result=await apiRequest("/api/submissions/"+encodeURIComponent(id),{method:"PATCH",body:changes});
  const current=cache.find(x=>x.submissionId===id);
  if(current){
    Object.assign(current,{status:result.item.status,data:{...current.data,...(changes.data||{})}});
  }
  return current||result.item;
}
