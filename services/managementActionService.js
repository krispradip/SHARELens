import {apiRequest,isCorporateApiMode} from "./apiAuthClient.js";
import {getSubmissions} from "./submissionService.js";
let campaigns=[],reviews=[],training=[];
export function hydrateManagementData(data={}){
 campaigns=Array.isArray(data.communications)?data.communications:[];
 training=Array.isArray(data.training)?data.training.map(item=>({id:item.id,type:item.training_type,topic:item.title,date:item.scheduled_at,createdAt:item.created_at,status:"Scheduled"})):[];
 reviews=Array.isArray(data.reviews)?data.reviews:[];
}
export function clearManagementData(){campaigns=[];reviews=[];training=[];}
export function getCreatedCampaigns(){return campaigns.slice();}
export async function createManagementCampaign(payload){
 if(!isCorporateApiMode)throw new Error("Campaign publication requires PostgreSQL.");
 const result=await apiRequest("/api/core/communications",{method:"POST",body:payload});
 const record={...result.item,audience:payload.audience||"All Ambassadors"};
 campaigns.unshift(record);
 return record;
}
const matches=(record,user)=>{
 const scope=String(record.audience||"All Ambassadors");
 if(scope==="All Ambassadors")return true;
 if(scope==="Entertainment UAE")return user.businessUnit==="Entertainment"&&user.country==="UAE";
 if(scope.startsWith("Brand:"))return user.brand===scope.slice(6);
 if(scope.startsWith("Store:"))return user.store===scope.slice(6);
 if(scope.startsWith("Country:"))return user.country===scope.slice(8);
 if(scope.startsWith("BU:"))return user.businessUnit===scope.slice(3);
 return false;
};
const date=value=>value&&!Number.isNaN(new Date(value).getTime())?
 new Date(value).toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}):"";
export function getPublishedCommunicationsForAmbassador(user){
 // The server has already filtered published communications to the logged-in recipient.
 return campaigns.filter(x=>x.status==="Live"&&["Campaign","Broadcast"].includes(x.type))
   .map(x=>({id:x.id,type:x.type.toLowerCase(),title:x.title,
     summary:x.message||"Please review and respond to this communication.",
     sender:x.publisherRole==="manager"?"BU Lead":"Programme Lead",
     date:date(x.createdAt),due:date(x.end),actionLabel:x.type==="Campaign"?"Participate":"Acknowledge",
     reminderTarget:"",createdAt:x.createdAt,audience:x.audience}));
}
export function getCommunicationResponses(communicationId,type="Campaign"){
 const key=type==="Broadcast"?"broadcast-acknowledgement":"campaign-participation";
 const seen=new Set();
 return getSubmissions().filter(x=>x.type===key&&x.data?.communicationId===communicationId)
 .filter(x=>{const id=x.context?.staffId||x.context?.userId;if(!id||seen.has(id))return false;seen.add(id);return true;});
}
export async function recordAmbassadorReview(ambassadorId,outcome){
 if(!isCorporateApiMode)throw new Error("Reviews require PostgreSQL.");
 const result=await apiRequest("/api/core/reviews",{method:"POST",body:{ambassadorId,outcome}});
 reviews.unshift(result.item);return result.item;
}
export function getAmbassadorReviews(){return reviews.slice();}
export function getCreatedTrainingEvents(){return training.slice();}
export async function createTrainingEvent(payload){
 if(!isCorporateApiMode)throw new Error("Training event creation requires PostgreSQL.");
 const result=await apiRequest("/api/core/training",{method:"POST",body:payload});
 training.unshift(result.item);return result.item;
}
