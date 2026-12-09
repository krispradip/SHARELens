/** In-browser Excel/CSV onboarding import. No third-party CDN or access tokens. */
export const BULK_HEADERS=["Full Name","Email Address","Employment Type","Country","Business Unit","Employer / Company Name","Brand","Store / Mall Location","Employer Staff ID","SHARE Programme Membership ID","Manager Name","Reason / Notes"];
const fields=["display_name","email_address","employment_type","country","business_unit","employer","brand","store","external_staff_id","share_membership_id","manager_name","reason"];
const allowedCountries=new Set(["UAE","Saudi Arabia","Oman","Bahrain","Kuwait","Qatar","Egypt"]);
const allowedBU=new Set(["Shopping Malls","Carrefour","Entertainment","Lifestyle"]);
function csvRows(text){
 const rows=[];let row=[],cell="",quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}
  else if(c==='"')quoted=true;
  else if(c===','){row.push(cell);cell="";}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>String(x).trim()))rows.push(row);row=[];cell="";}
  else cell+=c;
 }
 if(quoted)throw Error("CSV contains an unclosed quote");
 row.push(cell);if(row.some(x=>String(x).trim()))rows.push(row);
 return rows;
}
const escapeCSV=v=>'"'+String(v??"").replaceAll('"','""')+'"';
export function downloadOnboardingTemplate(){
 const url=URL.createObjectURL(new Blob(["\ufeff"+BULK_HEADERS.map(escapeCSV).join(",")+"\r\n"],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download="SHARE_Service360_Ambassador_Onboarding_Template.csv";a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function xlsxRows(file){
 const bytes=new Uint8Array(await file.arrayBuffer()),dv=new DataView(bytes.buffer);
 // Locate ZIP central directory; use central directory rather than relying on local file sizes.
 let eocd=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;}
 if(eocd<0)throw Error("Invalid XLSX file");
 const count=dv.getUint16(eocd+10,true),start=dv.getUint32(eocd+16,true),decoder=new TextDecoder(),parts=new Map();
 let at=start;
 for(let i=0;i<count;i++){
  if(dv.getUint32(at,true)!==0x02014b50)throw Error("Invalid workbook ZIP index");
  const method=dv.getUint16(at+10,true),size=dv.getUint32(at+20,true),n=dv.getUint16(at+28,true),extra=dv.getUint16(at+30,true),comment=dv.getUint16(at+32,true),offset=dv.getUint32(at+42,true);
  const name=decoder.decode(bytes.subarray(at+46,at+46+n));at+=46+n+extra+comment;
  if(!["xl/sharedStrings.xml","xl/worksheets/sheet1.xml"].includes(name))continue;
  if(dv.getUint32(offset,true)!==0x04034b50)throw Error("Invalid worksheet ZIP entry");
  const localName=dv.getUint16(offset+26,true),localExtra=dv.getUint16(offset+28,true),begin=offset+30+localName+localExtra;
  let contents=bytes.subarray(begin,begin+size);
  if(method===8){
   if(typeof DecompressionStream==="undefined")throw Error("This browser cannot read XLSX. Save as CSV and retry.");
   const stream=new Blob([contents]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
   contents=new Uint8Array(await new Response(stream).arrayBuffer());
  }else if(method!==0)throw Error("Unsupported XLSX compression");
  parts.set(name,decoder.decode(contents));
 }
 if(!parts.has("xl/worksheets/sheet1.xml"))throw Error("First Excel sheet is missing");
 const xml=x=>new DOMParser().parseFromString(x,"application/xml");
 const shared=parts.has("xl/sharedStrings.xml")?
   [...xml(parts.get("xl/sharedStrings.xml")).getElementsByTagName("si")].map(si=>[...si.getElementsByTagName("t")].map(t=>t.textContent).join("")):[];
 const sheet=xml(parts.get("xl/worksheets/sheet1.xml")),rows=[];
 for(const node of sheet.getElementsByTagName("row")){
  const row=[];
  for(const c of node.getElementsByTagName("c")){
   const column=(c.getAttribute("r")||"").match(/^[A-Z]+/i)?.[0]?.toUpperCase()||"A";
   let index=0;for(const ch of column)index=index*26+ch.charCodeAt(0)-64;index--;
   const value=c.getElementsByTagName("v")[0]?.textContent || "";
   const inline=c.getElementsByTagName("is")[0];
   row[index]=c.getAttribute("t")==="s"?(shared[Number(value)]||""):inline?
     [...inline.getElementsByTagName("t")].map(t=>t.textContent).join(""):value;
  }
  if(row.some(x=>String(x||"").trim()))rows.push(row);
 }
 return rows;
}
export async function parseAmbassadorUpload(file){
 const suffix=file.name.toLowerCase().split(".").pop();
 if(!["csv","xlsx"].includes(suffix))throw Error("Upload a .csv or .xlsx file");
 if(file.size>3_000_000)throw Error("File cannot exceed 3 MB");
 const rows=suffix==="csv"?csvRows((await file.text()).replace(/^\ufeff/,"")):await xlsxRows(file);
 if(!rows.length)throw Error("File is empty");
 const header=rows[0].map(x=>String(x||"").trim());
 if(BULK_HEADERS.some((name,i)=>header[i]!==name))throw Error("Column headers do not match the downloadable template");
 if(rows.length<2||rows.length>101)throw Error("Upload between 1 and 100 records");
 const items=[],errors=[],emails=new Set();
 for(let i=1;i<rows.length;i++){
  const data=Object.fromEntries(fields.map((key,j)=>[key,String(rows[i][j]??"").trim()]));
  const row=i+1;
  if(!data.display_name||!data.email_address||!data.country||!data.employment_type||!data.brand||!data.store)
    errors.push({row,error:"A mandatory field is missing"});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email_address))errors.push({row,error:"Invalid email"});
  const email=data.email_address.toLowerCase();
  if(emails.has(email))errors.push({row,error:"Duplicate email"});emails.add(email);
  if(!["MAF","Tenant"].includes(data.employment_type))errors.push({row,error:"Employment Type must be MAF or Tenant"});
  if(!allowedCountries.has(data.country))errors.push({row,error:"Invalid Country"});
  if(data.employment_type==="MAF"){if(!allowedBU.has(data.business_unit))errors.push({row,error:"Invalid MAF Business Unit"});data.employer="MAF";}
  if(data.employment_type==="Tenant"){if(data.business_unit)errors.push({row,error:"Leave Business Unit blank for Tenant"});if(!data.employer)errors.push({row,error:"Tenant company name required"});}
  items.push(data);
 }
 return {items,errors};
}


/** Produce a real XLSX template with Excel-native dropdown validations, without third-party libraries. */
export function downloadOnboardingXlsxTemplate(){
 const encoder=new TextEncoder();
 const xml=v=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
 const cols=BULK_HEADERS.map((h,i)=>{
  let n=i+1,c="";while(n>0){n--;c=String.fromCharCode(65+n%26)+c;n=Math.floor(n/26);}
  return '<c r="'+c+'1" t="inlineStr"><is><t>'+xml(h)+'</t></is></c>';
 }).join("");
 const workbook='<?xml version="1.0" encoding="utf-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ambassadors" sheetId="1" r:id="rId1"/></sheets></workbook>';
 const sheet='<?xml version="1.0" encoding="utf-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData><row r="1">'+cols+'</row></sheetData>'+
  '<dataValidations count="3">'+
  '<dataValidation type="list" allowBlank="0" showErrorMessage="1" error="Select MAF or Tenant" sqref="C2:C101"><formula1>"MAF,Tenant"</formula1></dataValidation>'+
  '<dataValidation type="list" allowBlank="0" showErrorMessage="1" error="Select a listed country" sqref="D2:D101"><formula1>"UAE,Saudi Arabia,Oman,Bahrain,Kuwait,Qatar,Egypt"</formula1></dataValidation>'+
  '<dataValidation type="list" allowBlank="1" showErrorMessage="1" error="Select a listed MAF BU or leave blank for Tenant" sqref="E2:E101"><formula1>"Shopping Malls,Carrefour,Entertainment,Lifestyle"</formula1></dataValidation>'+
  '</dataValidations></worksheet>';
 const files=[
 ["[Content_Types].xml",'<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
 ["_rels/.rels",'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
 ["xl/workbook.xml",workbook],
 ["xl/_rels/workbook.xml.rels",'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
 ["xl/worksheets/sheet1.xml",sheet]
 ];
 const crc=buf=>{let x=0xffffffff;for(const n of buf){x^=n;for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xedb88320:0);}return(x^0xffffffff)>>>0;};
 const all=[],central=[];let offset=0;
 for(const [name,data] of files){
  const n=encoder.encode(name),d=encoder.encode(data),h=new Uint8Array(30+n.length),v=new DataView(h.buffer),c=crc(d);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,c,true);v.setUint32(18,d.length,true);v.setUint32(22,d.length,true);v.setUint16(26,n.length,true);h.set(n,30);
  const k=new Uint8Array(46+n.length),z=new DataView(k.buffer);
  z.setUint32(0,0x02014b50,true);z.setUint16(4,20,true);z.setUint16(6,20,true);
  z.setUint32(16,c,true);z.setUint32(20,d.length,true);z.setUint32(24,d.length,true);z.setUint16(28,n.length,true);z.setUint32(42,offset,true);k.set(n,46);
  all.push(h,d);central.push(k);offset+=h.length+d.length;
 }
 const totalCentral=central.reduce((n,x)=>n+x.length,0),end=new Uint8Array(22),e=new DataView(end.buffer);
 e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);
 e.setUint32(12,totalCentral,true);e.setUint32(16,offset,true);
 const blob=new Blob([...all,...central,end],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="SHARE_Service360_Ambassador_Onboarding_Template.xlsx";a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
