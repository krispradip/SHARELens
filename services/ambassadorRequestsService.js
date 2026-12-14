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

let handoverItems=[];
export function getPendingHandoverForUser(userId){
 return handoverItems.find(item=>item.user_id===userId)||null;
}
function syncUatRecoveryButtons(){
 document.querySelectorAll("[data-s360-user-reveal]").forEach(button=>{
   const pending=getPendingHandoverForUser(button.dataset.s360UserReveal);
   button.disabled=!pending;
   button.title=pending?"Reveal this user's pending temporary password once":"No pending temporary password for this user";
 });
}
export async function revealUserTempPassword(userId){
 const item=getPendingHandoverForUser(userId);
 if(!item){alert("No pending temporary password for this user. Ask them to use Forgot Password or use Reset password.");return;}
 await revealUatRecovery(item.id);
}
export function renderUatRecoveryPanel(){
 const safe=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
 return '<section class="dashboard-card v12-management-panel" id="s360-uat-recovery-panel">'+
 '<h3>Credential Handover — Pending Requests</h3>'+
 '<p>Forgot Password, onboarding and Admin resets create credential handovers. Programme Lead or Admin can reveal and copy a temporary password once. No manual password entry.</p>'+
 '<button type="button" class="small-button" onclick="s360LoadUatRecovery()">Refresh Recovery Requests</button>'+
 '<p id="s360-uat-recovery-status" role="status"></p>'+
 '<div style="overflow-x:auto"><table class="s360-management-table"><thead><tr><th>User</th><th>Login ID</th><th>Requested</th><th>Action</th></tr></thead><tbody id="s360-uat-recovery-rows">'+
 '<tr><td colspan="4">Loading requests...</td></tr></tbody></table></div></section>';
}
export async function loadUatRecovery(){
 const status=document.getElementById("s360-uat-recovery-status"),rows=document.getElementById("s360-uat-recovery-rows");
 if(!rows)return;
 try{
  const data=await apiRequest("/api/uat/password-handovers");handoverItems=data.items||[];
  rows.replaceChildren();
  if(!handoverItems.length){const tr=document.createElement("tr"),td=document.createElement("td");
    td.colSpan=4;td.textContent=data.delivery_mode==="email"?"Email delivery is configured; manual credential reveal is unavailable.":"No pending temporary passwords. Submit Forgot Password, or create/reset an account.";tr.append(td);rows.append(tr);}
  for(const item of handoverItems){
   const tr=document.createElement("tr");
   for(const value of [item.display_name,item.login,new Date(item.requested_at).toLocaleString()]){
     const td=document.createElement("td");td.textContent=value||"";tr.append(td);}
   const td=document.createElement("td"),button=document.createElement("button");
   button.type="button";button.textContent="Reveal & Copy Once";button.onclick=()=>revealUatRecovery(item.id);td.append(button);tr.append(td);rows.append(tr);
  }
  if(status)status.textContent=data.delivery_mode==="manual"?handoverItems.length+" pending credential handover(s). Use Reveal & Copy Once.":"Email delivery mode is active; no manual password reveal.";
  syncUatRecoveryButtons();
 }catch(e){handoverItems=[];syncUatRecoveryButtons();if(status)status.textContent=e.message||"Unable to load recovery requests";}
}
export async function revealUatRecovery(id){
 const item=handoverItems.find(x=>x.id===id);if(!item)return;
 if(!confirm("Reveal this generated temporary password once? It will be removed from the recovery queue."))return;
 const status=document.getElementById("s360-uat-recovery-status");
 if(status)status.textContent="Retrieving secure one-time handover...";
 try{
  const result=await apiRequest("/api/uat/password-handovers/"+encodeURIComponent(id)+"/reveal",{method:"POST"});
  if(!result.temporary_password)throw Error("The server did not return a temporary password; contact Platform Admin.");
  showUatCredentials([{email:result.email,login:result.login,password:result.temporary_password}]);
  handoverItems=handoverItems.filter(x=>x.id!==id);
  await loadUatRecovery();
 }catch(e){if(status)status.textContent=e.message||"Unable to reveal recovery password";}
}

export const getLifecycleNotice=()=>lifecycleNotice;
export const getBulkNotice=()=>bulkNotice;
export {downloadOnboardingTemplate,downloadOnboardingXlsxTemplate};

/** UAT-only: credentials exist in this DOM overlay once, never stored in app state or browser storage. */
function showUatCredentials(records){
 if(!records.length)return;
 document.getElementById("s360-uat-credentials")?.remove();
 const panel=document.createElement("section");
 panel.id="s360-uat-credentials";
 panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");
 panel.setAttribute("aria-label","One-time UAT credentials");
 Object.assign(panel.style,{position:"fixed",zIndex:"10000",inset:"12% 8%",background:"#fff",color:"#222",
  padding:"24px",border:"2px solid #443465",borderRadius:"12px",boxShadow:"0 0 0 120vmax rgba(0,0,0,.55)",
  overflow:"auto",maxWidth:"900px",margin:"auto"});
 const title=document.createElement("h2");title.textContent="UAT Credentials — One-time Display";panel.append(title);
 const notice=document.createElement("p");
 notice.textContent="Copy these credentials securely now. Passwords cannot be viewed again after closing. Temporary passwords expire in 7 days and must be changed on first login.";
 panel.append(notice);
 const field=document.createElement("textarea");
 field.readOnly=true;field.setAttribute("aria-label","Generated user login credentials");
 field.value=["Email,Login ID,Temporary Password",...records.map(x=>[x.email||"",x.login,x.password].map(v=>'"'+String(v).replaceAll('"','""')+'"').join(","))].join("\n");
 Object.assign(field.style,{width:"100%",height:"180px",fontFamily:"monospace",padding:"12px",boxSizing:"border-box"});
 panel.append(field);
 const actions=document.createElement("div");Object.assign(actions.style,{display:"flex",gap:"12px",marginTop:"16px"});
 const copy=document.createElement("button");copy.type="button";copy.textContent="Copy Credentials";
 copy.className="primary-button";copy.onclick=async()=>{
   try{await navigator.clipboard.writeText(field.value);copy.textContent="Copied";}
   catch{field.focus();field.select();copy.textContent="Selected — copy with Ctrl+C";}
 };
 const close=document.createElement("button");close.type="button";close.textContent="Close & Clear";
 close.onclick=()=>{field.value="";panel.remove();};
 actions.append(copy,close);panel.append(actions);document.body.append(panel);copy.focus();
 const expiry=setTimeout(()=>{field.value="";panel.remove();},120000);
 close.addEventListener("click",()=>clearTimeout(expiry),{once:true});
}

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
      (result.email_status==="accepted"?". Invitation accepted for sending.":result.email_status==="queued_uat"?". Credentials queued for Admin/Programme Lead reveal.":". WARNING: Invitation failed; reset password to resend.");
    if(status)status.textContent=lifecycleNotice;
    if(result.email_status==="queued_uat")await loadUatRecovery();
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
 if(!confirm("Generate new temporary credentials? They will be emailed if delivery is configured, otherwise displayed once for UAT."))return;
 try{
  const result=await apiRequest("/api/users/reset-password",{method:"POST",body:{ambassador_id:ambassadorId}});
  lifecycleNotice=result.email_status==="accepted"?"New temporary credentials accepted for email delivery; prior sessions revoked.":result.email_status==="queued_uat"?"Reset queued. Open Forgot Password — UAT Recovery Requests and choose Reveal Once to generate and share the temporary password.": "Password reset failed.";
  if(status)status.textContent=lifecycleNotice;
  if(result.email_status==="queued_uat")await loadUatRecovery();
 }catch(e){lifecycleNotice=e.message||"Reset failed";if(status)status.textContent=lifecycleNotice;}
}
export async function submitAmbassadorBulk(){
 const status=document.getElementById("s360-bulk-status"),button=document.getElementById("s360-bulk-submit");
 if(!preview||preview.errors.length)return;
 if(!confirm("Create "+preview.items.length+" Ambassador accounts? Invitations are emailed when configured; otherwise generated passwords are displayed once for UAT."))return;
 if(button)button.disabled=true;
 try{
  const roleProfileId=document.querySelector('[name="bulk_role_profile_id"]')?.value||"";
  if(!roleProfileId)throw Error("Select an assigned role before bulk onboarding");
  const result=await apiRequest("/api/ambassadors/bulk",{method:"POST",body:{items:preview.items.map(item=>({...item,role_profile_id:roleProfileId}))}});
  const failed=(result.results||[]).filter(x=>!x.ok||x.email_status==="failed");
  const queued=(result.results||[]).filter(x=>x.ok&&x.email_status==="queued_uat");
  bulkNotice=result.created+" account(s) created. "+(failed.length?
    failed.map(x=>"Row "+x.row+": "+(x.error||"Invitation failed")).join(" | "):queued.length?"Credentials queued for Admin/Programme Lead reveal.":"Invitations accepted for sending.");
  if(status)status.textContent=bulkNotice;
  if(queued.length)await loadUatRecovery();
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
