"use strict";
const assert=require("node:assert/strict"),{Readable}=require("node:stream");
const {hash}=require("./photo-storage.cjs"),{objectsClient}=require("./s3.cjs");
const project="ogjorcenpvkrknjvarve",externalOther="aaaaaaaaaaaaaaaaaaaa",id="79be22ad-ab29-4d07-8578-2dc0966ede00";
const original=Buffer.from("%PDF-1.4\nsynthetic-only\n%%EOF\n"),fixedEtag='"11111111111111111111111111111111"';
const base={kind:"document",attachment:id,bytes:original.length,etag:fixedEtag.slice(1,-1),mime:"application/pdf",sha256:hash(original),file:"objects/000001.bin"};
function setup({ key="objects/"+id+"/document.pdf", disposition, cache="private, no-store", bytes=original, destination=project }={}) {
 let list=0;
 const item={...base,key};
 const fit={ContentLength:original.length,ETag:fixedEtag,ContentType:"application/pdf",CacheControl:cache,...(disposition===undefined?{}:{ContentDisposition:disposition})};
 class MockS3 {
  constructor(){this.middlewareStack={add(){}};}
  send(o) {
   if(o.op==="ListObjectsV2Command"){list++;return {Contents:[{Key:key,Size:original.length,ETag:fixedEtag,LastModified:new Date(0)}]};}
   assert.equal(o.input.IfMatch,fixedEtag);
   if(o.op==="HeadObjectCommand")return fit;
   if(o.op==="GetObjectCommand")return {...fit,Body:Readable.from([bytes])};
   throw Error("UNEXPECTED_COMMAND");
  }
  destroy(){}
 }
 const sdk={S3Client:MockS3};
 for(const op of ["ListObjectsV2Command","HeadObjectCommand","GetObjectCommand"])sdk[op]=class {constructor(input){this.op=op;this.input=input;}};
 const client=objectsClient(sdk,{project:destination,endpoint:"https://"+destination+".storage.supabase.co/storage/v1/s3",region:"eu-west-1",credentials:{accessKeyId:"synthetic",secretAccessKey:"synthetic"}});
 return {item,client,list:()=>list};
}
(async()=>{
 for(const key of ["objects/"+id+"/document.pdf","communications/"+id+"/document.pdf"]){
   const fixture=setup({key});let stored=0;
   const [record]=await fixture.client.capture([fixture.item],(item,bytes)=>{assert.deepEqual(bytes,original);stored++;});
   assert.equal(stored,1);assert.equal(fixture.list(),2);assert.equal(record.historicalDispositionAbsent,true);
   assert.equal(record.headers.ContentDisposition,undefined);assert.equal(record.headers.CacheControl,"private, no-store");
 }
 const withDisposition=setup({disposition:"attachment"});
 const [record]=await withDisposition.client.capture([withDisposition.item],()=>{});
 assert.equal(record.headers.ContentDisposition,"attachment");
 assert.equal(record.historicalDispositionAbsent,undefined);
 for(const opts of [{disposition:"inline"},{cache:"public, max-age=60"},{destination:externalOther},{key:"other/"+id+"/document.pdf"}]){
  const fixture=setup(opts);await assert.rejects(fixture.client.capture([fixture.item],()=>{assert.fail("invalid item was stored");}),/PDF_HEADERS/);
 }
 const corrupted=Buffer.from(original);corrupted[11]^=1;
 const fixture=setup({bytes:corrupted});
 await assert.rejects(fixture.client.capture([fixture.item],()=>{assert.fail("altered bytes were stored");}),/OBJECT_HASH/);
 console.log("PDF metadata profile PASS: both canonical families, exact missing header, valid explicit header, other project, unrelated key, inline, public cache, altered bytes");
})().catch(error=>{console.error(error.message);process.exitCode=1;});