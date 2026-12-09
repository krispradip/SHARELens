import {parseAmbassadorUpload,downloadOnboardingTemplate,downloadOnboardingXlsxTemplate} from "./onboardingUploadService.js";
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

let preview=null,lifecycleNotice="",bulkNotice="";
export const getLifecycleNotice=()=>lifecycleNotice;
export const getBulkNotice=()=>bulkNotice;
export {downloadOnboardingTemplate,downloadOnboardingXlsxTemplate};
export function setOnboardingEmploymentType(type){
 const form=document.getElementById("s360-lifecycle-onboard");if(!form)return;
 const tenant=type==="Tenant",bu=form.querySelector('[name="business_unit"]'),company=form.querySelector('[name="employer"]');
 if(bu){bu.closest("label").hidden=tenant;bu.required=!tenant;if(tenant)bu.value="";}
 if(company){company.closest("label").hidden=!tenant;company.required=tenant;company.value=tenant?"":"MAF";}
}
export async function submitAmbassadorRequest(event){
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector('[type="submit"]'),status=document.getElementById("s360-lifecycle-message");
 const data=Object.fromEntries(new FormData(form).entries());if(button)button.disabled=true;
 try{
  if(data.request_type==="offboard"){
    if(!confirm("Deactivate Ambassador and revoke active sessions? Historical records are retained."))return;
    await apiRequest("/api/ambassadors/"+encodeURIComponent(data.ambassador_id)+"/deactivate",{method:"POST"});
    lifecycleNotice="Ambassador offboarded; history retained.";if(status)status.textContent=lifecycleNotice;
  }else{
    if(data.employment_type==="Tenant")data.business_unit="";
    const result=await apiRequest("/api/ambassadors",{method:"POST",body:data});
    lifecycleNotice="Account created: "+result.ambassador.share_ambassador_id+
      (result.email_status==="accepted"?". Invitation accepted for sending.":". WARNING: Invitation failed; reset password to resend.");
    if(status)status.textContent=lifecycleNotice;
  }
  form.reset();setOnboardingEmploymentType("MAF");await window.s360RefreshProgramme?.();
 }catch(e){lifecycleNotice=e.message||"Operation failed";if(status)status.textContent=lifecycleNotice;}
 finally{if(button)button.disabled=false;}
}
export async function previewAmbassadorBulk(event){
 const status=document.getElementById("s360-bulk-status"),button=document.getElementById("s360-bulk-submit");
 preview=null;if(button)button.disabled=true;
 try{
  if(!event.target.files?.[0])return;
  preview=await parseAmbassadorUpload(event.target.files[0]);
  if(status)status.textContent=preview.errors.length?preview.errors.map(x=>"Row "+x.row+": "+x.error).join(" | "):
    preview.items.length+" valid rows. Review and select Create Accounts.";
  if(button)button.disabled=!!preview.errors.length;
 }catch(e){if(status)status.textContent=e.message;}
}
export async function resetProgrammeAmbassadorPassword(){
 const ambassadorId=document.querySelector('#s360-offboard-form [name="ambassador_id"]')?.value;
 const status=document.getElementById("s360-lifecycle-message");
 if(!ambassadorId){if(status)status.textContent="Select an Ambassador first.";return;}
 if(!confirm("Generate a new temporary password and email it to the Ambassador?"))return;
 try{
  const result=await apiRequest("/api/users/reset-password",{method:"POST",body:{ambassador_id:ambassadorId}});
  lifecycleNotice=result.email_status==="accepted"?"New temporary credentials accepted for email delivery; prior sessions revoked.":"Password reset failed.";
  if(status)status.textContent=lifecycleNotice;
 }catch(e){lifecycleNotice=e.message||"Reset failed";if(status)status.textContent=lifecycleNotice;}
}
export async function submitAmbassadorBulk(){
 const status=document.getElementById("s360-bulk-status"),button=document.getElementById("s360-bulk-submit");
 if(!preview||preview.errors.length)return;
 if(!confirm("Create "+preview.items.length+" Ambassador accounts and email invitations?"))return;
 if(button)button.disabled=true;
 try{
  const result=await apiRequest("/api/ambassadors/bulk",{method:"POST",body:{items:preview.items}});
  const failed=(result.results||[]).filter(x=>!x.ok||x.email_status==="failed");
  bulkNotice=result.created+" account(s) created. "+(failed.length?
    failed.map(x=>"Row "+x.row+": "+(x.error||"Invitation failed")).join(" | "):"Invitations accepted for sending.");
  if(status)status.textContent=bulkNotice;
  preview=null;await window.s360RefreshProgramme?.();
 }catch(e){bulkNotice=e.message||"Bulk upload failed";if(status)status.textContent=bulkNotice;}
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
