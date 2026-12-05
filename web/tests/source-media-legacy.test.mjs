import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');
const media=moduleUrl(readFileSync(new URL('../../packages/shared/src/protected-media.ts',import.meta.url),'utf8'));
const normal=moduleUrl(readFileSync(new URL('../../supabase/functions/_shared/safety/moment-media.ts',import.meta.url),'utf8'));
const source=readFileSync(new URL('../../supabase/functions/_shared/safety/source-media.ts',import.meta.url),'utf8').replace('./moment-media.ts',normal).replace('../../../../packages/shared/src/protected-media.ts',media);
const {sourceSafetyStorageReference:resolve,resolveSourceSafetyImages:resolveImages}=await import(moduleUrl(source));
const origin='https://storage.example.invalid',id='a5070000-0000-4000-8000-000000000001',item='a5070000-0000-4000-8000-000000000002';
const input={entityType:'review',entityId:id,actorId:'a5070000-0000-4000-8000-000000000003',reviewId:null,storageOrigin:origin};
const snapshot={contentItemId:item,contentHash:'a'.repeat(64)},legacy='historical-review.jpg';
const evidence=()=>({entityType:'review',entityId:id,contentHash:snapshot.contentHash,bindings:[{original:legacy,bucket:'spot-photos',path:legacy}]});
test('modern Review objects keep their strict source parser without a compatibility query',async()=>{
 let calls=0;assert.deepEqual(await resolve(id+'/new.jpg',input,snapshot,async()=>{calls++;throw Error('unexpected');}),{bucket:'review-photos',path:id+'/new.jpg'});assert.equal(calls,0);
});
test('only a current exact legacy Review proof extends the historical bucket',async()=>{
 const proof=evidence(),before=JSON.stringify(proof);assert.deepEqual(await resolve(legacy,input,snapshot,async()=>proof),{bucket:'spot-photos',path:legacy});assert.equal(JSON.stringify(proof),before);
});
test('stale, cross-source, missing, duplicate and forged proofs cannot authorize an image',async()=>{
 for(const mutate of [p=>p.contentHash='b'.repeat(64),p=>p.entityId=item,p=>p.entityType='profile',p=>p.bindings=[],p=>p.bindings.push({...p.bindings[0]}),p=>p.bindings[0].original='different.jpg',p=>p.bindings[0].bucket='profile-photos',p=>p.bindings[0].path='different.jpg']){
  const proof=evidence();mutate(proof);await assert.rejects(resolve(legacy,input,snapshot,async()=>proof),/legacy_media/);
 }
 await assert.rejects(resolve(legacy,input,snapshot,async()=>{throw Error('database_unavailable');}),/database_unavailable/);
});
test('legacy proof never permits a foreign origin or traversal path',async()=>{
 for(const value of ['https://evil.invalid/storage/v1/object/public/spot-photos/'+legacy,'../secret.jpg','x/../secret.jpg']){
  const proof=evidence();proof.bindings=[{original:value,bucket:'spot-photos',path:value}];await assert.rejects(resolve(value,input,snapshot,async()=>proof),/legacy_media/);
 }
});
test('unsupported sources and missing snapshot identity never query legacy evidence',async()=>{
 let calls=0;const load=async()=>{calls++;return evidence();};
 await assert.rejects(resolve(legacy,{...input,entityType:'profile'},snapshot,load));await assert.rejects(resolve(legacy,input,{...snapshot,contentHash:''},load));assert.equal(calls,0);
});
test('bounded multi-image signing shares one proof and preserves origin and five-minute TTL',async()=>{
 let loads=0;const signed=[];
 const urls=await resolveImages([legacy,id+'/new.jpg'],input,snapshot,async()=>{loads++;return evidence();},async(bucket,path,ttl)=>{signed.push({bucket,path,ttl});return origin+'/signed/'+bucket+'/'+path;});
 assert.equal(loads,1);assert.equal(urls.length,2);assert.deepEqual(signed,[{bucket:'spot-photos',path:legacy,ttl:300},{bucket:'review-photos',path:id+'/new.jpg',ttl:300}]);
 await assert.rejects(resolveImages([legacy],input,snapshot,async()=>evidence(),async()=> 'https://evil.invalid/private.jpg'),/untrusted_signed_media_origin/);
});
