import {S3Client,ListObjectsV2Command,GetObjectCommand} from "@aws-sdk/client-s3";

// Server-side only: IRSA/Pod Identity or injected AWS credentials. Never expose S3 credentials to browsers.
const bucket=process.env.S360_KB_S3_BUCKET;
const prefix=(process.env.S360_KB_S3_PREFIX||"").replace(/^\/+|\/+$/g,"");
const region=process.env.S360_KB_AWS_REGION || process.env.AWS_REGION;
const client=new S3Client({region});
const supported=/\.(md|markdown|txt)$/i;
const maxBytes=128*1024;
export const knowledgeConfigured=()=>Boolean(bucket&&region);
const relativeKey=key=>prefix && key.startsWith(prefix+"/")?key.slice(prefix.length+1):key;
export async function listKnowledgeArticles(){
  if(!knowledgeConfigured())return {configured:false,items:[]};
  const items=[];let continuationToken;
  do{
    const result=await client.send(new ListObjectsV2Command({
      Bucket:bucket,Prefix:prefix?prefix+"/":undefined,MaxKeys:200,ContinuationToken:continuationToken
    }));
    for(const object of result.Contents||[]){
      const key=object.Key||"";
      if(!supported.test(key)||object.Size>maxBytes||!key.startsWith(prefix?prefix+"/":""))continue;
      items.push({key:relativeKey(key),title:relativeKey(key).split("/").pop().replace(/\.(md|markdown|txt)$/i,"").replace(/[-_]/g," "),lastModified:object.LastModified?.toISOString()||null,size:object.Size});
    }
    continuationToken=result.NextContinuationToken;
  }while(continuationToken&&items.length<500);
  return {configured:true,items:items.slice(0,500)};
}
export async function getKnowledgeArticle(requestedKey){
  if(!knowledgeConfigured())return null;
  if(typeof requestedKey!=="string"||!requestedKey||requestedKey.length>512||requestedKey.startsWith("/")||requestedKey.includes("\\")||requestedKey.split("/").some(part=>part===".."||part==="."||!part))return null;
  if(!supported.test(requestedKey))return null;
  const key=prefix?prefix+"/"+requestedKey:requestedKey;
  const result=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}));
  if(Number(result.ContentLength||0)>maxBytes)return null;
  const bytes=await result.Body.transformToByteArray();
  if(bytes.length>maxBytes)return null;
  return {key:requestedKey,content:new TextDecoder().decode(bytes),lastModified:result.LastModified?.toISOString()||null};
}
