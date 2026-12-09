/** SHARE Service360 credential email adapter.
 * Choose MAIL_PROVIDER=graph or MAIL_PROVIDER=powerautomate.
 * Configure secrets through corporate Vault/EKS environment; no secrets in GitHub.
 */
const sender=()=>process.env.S360_MAIL_FROM||"ssd@maf.ae";
export const emailReady=()=>process.env.MAIL_PROVIDER==="graph"
  ? Boolean(process.env.AZURE_TENANT_ID&&process.env.AZURE_CLIENT_ID&&process.env.AZURE_CLIENT_SECRET)
  : process.env.MAIL_PROVIDER==="powerautomate"
    ? Boolean(process.env.S360_MAIL_FLOW_URL&&process.env.S360_MAIL_FLOW_SECRET):false;
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function graphToken(){
 const url="https://login.microsoftonline.com/"+encodeURIComponent(process.env.AZURE_TENANT_ID)+"/oauth2/v2.0/token";
 const p=new URLSearchParams({grant_type:"client_credentials",client_id:process.env.AZURE_CLIENT_ID,
 client_secret:process.env.AZURE_CLIENT_SECRET,scope:"https://graph.microsoft.com/.default"});
 const r=await fetch(url,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:p});
 if(!r.ok)throw Error("Graph authentication failed");
 const token=(await r.json()).access_token;
 if(!token)throw Error("Graph access token unavailable");
 return token;
}
export async function sendProgramEmail({to,subject,html}){
 if(!emailReady())throw Error("Email service is not configured");
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))throw Error("Invalid recipient email");
 if(process.env.MAIL_PROVIDER==="graph"){
   const token=await graphToken();
   const r=await fetch("https://graph.microsoft.com/v1.0/users/"+encodeURIComponent(sender())+"/sendMail",{
     method:"POST",headers:{"authorization":"Bearer "+token,"content-type":"application/json"},
     body:JSON.stringify({message:{subject,body:{contentType:"HTML",content:html},
       toRecipients:[{emailAddress:{address:to}}]},saveToSentItems:true})
   });
   if(!r.ok)throw Error("Graph sendMail request failed ("+r.status+")");
   return "accepted"; // Graph 202 means accepted, not confirmed delivered.
 }
 const response=await fetch(process.env.S360_MAIL_FLOW_URL,{method:"POST",headers:{
   "content-type":"application/json","x-s360-secret":process.env.S360_MAIL_FLOW_SECRET},
   body:JSON.stringify({from:sender(),to,subject,html})});
 if(!response.ok)throw Error("Power Automate mail trigger failed ("+response.status+")");
 return "accepted";
}
export async function sendWelcomeEmail({email,name,login,password,baseUrl}){
 const url=baseUrl||process.env.S360_PUBLIC_URL||"https://share-service360.dev.grid2.maf.ae/";
 return sendProgramEmail({to:email,subject:"SHARE Service360 | Your Ambassador account",html:
  "<p>Hi "+safe(name)+",</p><p>Your SHARE Service360 account is ready.</p>"+
  "<p>Platform: <a href=\""+safe(url)+"\">"+safe(url)+"</a></p>"+
  "<p>Login ID: <strong>"+safe(login)+"</strong><br>Temporary password: <strong>"+safe(password)+"</strong></p>"+
  "<p>Please sign in and change your password. The temporary password expires after 7 days.</p><p>SHARE Service360</p>"});
}
export async function sendResetEmail({email,name,token,baseUrl}){
 const url=(baseUrl||process.env.S360_PUBLIC_URL||"https://share-service360.dev.grid2.maf.ae/").split("#")[0]+"#reset="+encodeURIComponent(token);
 return sendProgramEmail({to:email,subject:"SHARE Service360 | Reset your password",html:
 "<p>Hi "+safe(name)+",</p><p>To reset your SHARE Service360 password, open the following link within 30 minutes:</p>"+
 "<p><a href=\""+safe(url)+"\">Reset password</a></p>"+
 "<p>If you did not request this, you can ignore this message.</p><p>SHARE Service360</p>"});
}
