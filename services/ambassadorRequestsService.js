import {apiRequest,isCorporateApiMode} from "./apiAuthClient.js";

let requests=[];
let requestError="";
export const getAmbassadorRequests=()=>requests;
export const getAmbassadorRequestError=()=>requestError;
export function clearAmbassadorRequests(){requests=[];requestError="";}
export async function loadAmbassadorRequests(){
  if(!isCorporateApiMode)return;
  try{
    const result=await apiRequest("/api/ambassador-requests");
    requests=result.items||[];
    requestError="";
  }catch(e){requestError=e.message||"Cannot retrieve Ambassador requests";}
  window.refreshAmbassadorRequests?.();
}
export async function submitAmbassadorRequest(event){
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('[type="submit"]');
  const status=document.getElementById("s360-lifecycle-message");
  const payload=Object.fromEntries(new FormData(form).entries());
  if(button)button.disabled=true;
  try{
    await apiRequest("/api/ambassador-requests",{method:"POST",body:payload});
    form.reset();
    if(status)status.textContent="Request submitted for Platform Admin approval.";
    await loadAmbassadorRequests();
  }catch(e){if(status)status.textContent=e.message||"Request failed";}
  finally{if(button)button.disabled=false;}
}
export async function decideAmbassadorRequest(id,decision){
  if(!["approve","reject"].includes(decision))return;
  const data={};
  const note=document.getElementById("s360-request-note-"+id);
  if(note)data.decision_note=note.value;
  const item=requests.find(x=>x.id===id);
  if(!item||item.state!=="pending")return;
  const status=document.getElementById("s360-ambassador-message");
  if(decision==="approve"&&item.request_type==="onboard"){
    const input=document.getElementById("s360-request-password-"+id);
    data.password=input?.value||"";
    if(data.password.length<12||data.password.length>128){
      if(status)status.textContent="Set a temporary password of 12–128 characters before approval.";
      return;
    }
  }
  if(decision==="reject"&&!confirm("Reject this Ambassador request?"))return;
  try{
    const result=await apiRequest("/api/ambassador-requests/"+encodeURIComponent(id)+"/"+decision,{method:"POST",body:data});
    if(status)status.textContent=result.share_ambassador_id?
      "Approved. Permanent Ambassador login ID: "+result.share_ambassador_id+". Deliver the temporary password securely.":
      "Ambassador request "+(decision==="approve"?"approved.":"rejected.");
    if(result.share_ambassador_id){
      alert("Ambassador approved. Permanent login ID: "+result.share_ambassador_id+
        "\\nSecurely deliver this ID and the temporary password. The password expires in seven days.");
    }
    await loadAmbassadorRequests();
    await window.reloadAmbassadorsAfterDecision?.();
  }catch(e){if(status)status.textContent=e.message||"Unable to process request";}
}
