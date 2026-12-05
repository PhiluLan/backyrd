import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const contractSource=readFileSync(new URL('../../packages/shared/src/protected-media.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(contractSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
// Equivalent codec availability to Hermes: deliberately no Buffer/btoa/TextEncoder.
const exports={};runInNewContext(compiled,{exports,URL,Uint8Array,encodeURIComponent,decodeURIComponent});
const {protectedMediaReference:parse,protectedMediaUrl:url}=exports;
const contractData='data:text/javascript;base64,'+Buffer.from(ts.transpileModule(contractSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');
const handlerSource=readFileSync(new URL('../../supabase/functions/_shared/protected-media-handler.ts',import.meta.url),'utf8').replace('../../../packages/shared/src/protected-media.ts',contractData);
const {protectedMediaHandler}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(handlerSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
const origin='https://storage.example.invalid';
const original=origin+'/storage/v1/object/public/review-photos/review/0.jpg';
const ref=parse(original,origin);const gateway=url(ref,origin);
const encoded=payload=>Buffer.from(JSON.stringify(payload)).toString('base64url');
function setup(overrides={}) {
 const calls={auth:[],reads:[],downloads:[],signs:[]};
 const handle=protectedMediaHandler({storageUrl:origin,rateLimit:async()=>true,
  authenticate:async token=>{calls.auth.push(token);return token==='valid-user-token';},
  readable:async (item,token)=>{calls.reads.push({item,token});return !item.path.includes('hidden');},
  download:async item=>{calls.downloads.push(item);return {bytes:new Uint8Array([137,80,78,71]),contentType:'image/png'};},
  mint:async (item,token,expires)=>{calls.signs.push({item,token,expires});return `${url(item,origin)}&cap=synthetic-cap`;},
  openCapability:async()=> 'valid-user-token',...overrides});
 return {handle,calls};
}
const post=(value,token='valid-user-token')=>new Request(origin+'/functions/v1/content-media',{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(value)});
test('Unicode transport round trips do not require browser or Node codecs',()=>{
 for(const path of ['ä ö/東京 😃.jpg','x/a.webp','a/%2f.png']) {const raw=origin+'/storage/v1/object/public/profile-photos/'+path.split('/').map(encodeURIComponent).join('/');const item=parse(raw,origin);assert.equal(item.path,path);assert.deepEqual(JSON.parse(JSON.stringify(parse(url(item,origin),origin))),JSON.parse(JSON.stringify(item)));}
});
test('foreign origins, unsupported buckets and relative traversal are rejected',()=>{
 for(const value of ['https://evil.invalid/storage/v1/object/public/review-photos/a.jpg',origin+'/storage/v1/object/public/chat-uploads/a.jpg','a/../secret.jpg','a\\secret.jpg','a//b.jpg'])assert.equal(parse(value,origin,'review-photos'),null);
});
test('a forged or nested alias cannot change the object behind its evidence',()=>{
 const payloads=[['review-photos','other.jpg',original],['profile-photos',ref.path,original],['review-photos',ref.path,gateway]];
 for(const payload of payloads) assert.equal(parse(origin+'/functions/v1/content-media?ref='+encoded(payload),origin),null);
 assert.equal(parse(gateway+'&ref='+encoded(['review-photos',ref.path,original]),origin),null);
 assert.equal(parse(gateway+'&extra=1',origin),null);
 assert.throws(()=>url({...ref,path:'other.jpg'},origin),/invalid_media_reference/);
});
test('GET authorizes current visibility and serves bounded image bytes without caching',async()=>{
 const {handle,calls}=setup();const response=await handle(new Request(gateway));assert.equal(response.status,200);assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[137,80,78,71]);assert.match(response.headers.get('cache-control'),/no-store/);assert.match(response.headers.get('content-security-policy'),/sandbox/);assert.equal(calls.reads[0].token,null);assert.equal(calls.downloads.length,1);assert.equal(calls.signs.length,0);
});
test('hidden or removed media never reaches a download',async()=>{
 const {handle,calls}=setup({readable:async()=>false});const response=await handle(new Request(gateway));assert.equal(response.status,404);assert.equal(calls.downloads.length,0);
});
test('a claimed invalid session is rejected instead of falling back to public access',async()=>{
 const {handle,calls}=setup();const response=await handle(new Request(gateway,{headers:{authorization:'Bearer fake-token'}}));assert.equal(response.status,401);assert.equal(calls.reads.length,0);assert.equal(calls.downloads.length,0);
});
test('an authorization outage is unavailable, not a clean or missing-content verdict',async()=>{
 const {handle,calls}=setup({readable:async()=>{throw Error('private evidence must not leak');}});const response=await handle(new Request(gateway));assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/private evidence/);assert.equal(calls.downloads.length,0);
});
test('HTML and oversized bodies cannot be served as an image',async()=>{
 for(const file of [{bytes:new Uint8Array([60,104]),contentType:'text/html'},{bytes:new Uint8Array(15*1024*1024+1),contentType:'image/jpeg'}]) {const {handle}=setup({download:async()=>file});assert.equal((await handle(new Request(gateway))).status,503);}
});
test('private signing requires a verified user, not an API-key-only request',async()=>{
 for(const token of [null,'invalid-token']){const {handle,calls}=setup();assert.equal((await handle(post({references:[{value:original}]},token))).status,401);assert.equal(calls.signs.length,0);assert.equal(calls.reads.length,0);}
});
test('minting uses exactly 30 minutes and reauthorizable capabilities and checks each requested asset',async()=>{
 const {handle,calls}=setup();const hidden='hidden.jpg';const response=await handle(post({references:[{value:original},{value:hidden,defaultBucket:'social-post-media'}],expiresInSeconds:999999}));assert.equal(response.status,200);const result=await response.json();assert.equal(result.expiresInSeconds,1800);assert.equal(calls.signs.length,1);assert.equal(calls.signs[0].expires,1800);assert.equal(result.assets[1].accessUrl,null);assert.equal(result.assets[0].requested,original);
});
test('a signer cannot redirect a media request to a foreign host',async()=>{
 const {handle}=setup({mint:async()=> 'https://evil.invalid/media.jpg'});assert.equal((await handle(post({references:[{value:original}]}))).status,503);
});
test('invalid, excessive and oversized requests perform no media operation',async()=>{
 for(const [payload,status] of [[{references:Array.from({length:21},()=>({value:original}))},400],[{references:[{value:'../foreign',defaultBucket:'review-photos'}]},400],[{references:[{value:original}],padding:'x'.repeat(65537)},413]]) {const {handle,calls}=setup();assert.equal((await handle(post(payload))).status,status);assert.equal(calls.signs.length,0);assert.equal(calls.reads.length,0);}
});
test('unsupported methods do not call authentication or storage',async()=>{const {handle,calls}=setup();assert.equal((await handle(new Request(gateway,{method:'DELETE'}))).status,405);assert.equal(calls.auth.length,0);assert.equal(calls.reads.length,0);});

test('an already minted private capability rechecks visibility on every GET',async()=>{
 let readable=true;const {handle,calls}=setup({readable:async()=>readable});
 const response=await handle(post({references:[{value:original}]}));const access=(await response.json()).assets[0].accessUrl;
 assert.equal((await handle(new Request(access))).status,200);readable=false;assert.equal((await handle(new Request(access))).status,404);assert.equal(calls.downloads.length,1);
});
test('an invalid or revoked capability does not fall back to anonymous access',async()=>{const {handle,calls}=setup({openCapability:async()=>null});assert.equal((await handle(new Request(gateway+'&cap=bad-cap'))).status,404);assert.equal(calls.reads.length,0);});
const codecSource=readFileSync(new URL('../../supabase/functions/_shared/media-capability.ts',import.meta.url),'utf8').replaceAll('../../../packages/shared/src/protected-media.ts',contractData);
const {createMediaCapabilityCodec}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(codecSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
test('encrypted capabilities are bound to project, object, secret and expiry',async()=>{
 let now=1000;const codec=createMediaCapabilityCodec('synthetic-server-secret-for-isolated-tests',origin,()=>now);const capability=await codec.seal(ref,'private-test-session-token',1800);
 assert.doesNotMatch(capability,/private-test-session-token/);assert.equal(await codec.open(ref,capability),'private-test-session-token');
 assert.equal(await codec.open({...ref,path:'other.jpg'},capability),null);assert.equal(await codec.open({...ref,bucket:'profile-photos'},capability),null);
 assert.equal(await createMediaCapabilityCodec('synthetic-different-server-secret-value',origin,()=>now).open(ref,capability),null);
 assert.equal(await createMediaCapabilityCodec('synthetic-server-secret-for-isolated-tests','https://other.invalid',()=>now).open(ref,capability),null);
 const tampered=capability.slice(0,20)+(capability[20]==='A'?'B':'A')+capability.slice(21);assert.equal(await codec.open(ref,tampered),null);
 now=2800;assert.equal(await codec.open(ref,capability),null);
});
test('minting rejects a caller-selected lifetime and uses independent nonces',async()=>{const codec=createMediaCapabilityCodec('synthetic-server-secret-for-isolated-tests',origin);await assert.rejects(codec.seal(ref,'private-test-session-token',999999),/invalid/);assert.notEqual(await codec.seal(ref,'private-test-session-token',1800),await codec.seal(ref,'private-test-session-token',1800));});

test('rate exhaustion stops image work without a false successful response',async()=>{const {handle,calls}=setup({rateLimit:async()=>false});assert.equal((await handle(new Request(gateway))).status,429);assert.equal(calls.downloads.length,0);assert.equal((await handle(post({references:[{value:original}]}))).status,429);assert.equal(calls.signs.length,0);});

const boundedSource=readFileSync(new URL('../../supabase/functions/_shared/safety/moment-media.ts',import.meta.url),'utf8');
// Execute the production download reader; its dependency is the already shared bounded reader.
const boundedFunction=boundedSource.slice(boundedSource.indexOf('export async function boundedSafetyImage('),boundedSource.indexOf('export async function resolveSafetyImages('));
const boundedData='data:text/javascript;base64,'+Buffer.from(ts.transpileModule(boundedFunction,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');
const storageSource=readFileSync(new URL('../../supabase/functions/_shared/protected-media-storage.ts',import.meta.url),'utf8').replace('./safety/moment-media.ts',boundedData).replace('../../../packages/shared/src/protected-media.ts',contractData);
const {readProtectedMedia}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(storageSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
test('exhausted byte quota cancels Storage before consuming image bytes',async()=>{
 let reads=0,cancelled=false;
 const stream=new ReadableStream({pull(controller){reads++;controller.enqueue(new Uint8Array([1]));},cancel(){cancelled=true;}},{highWaterMark:0});
 const response=new Response(stream,{headers:{'content-type':'image/png','content-length':'1048577'}});
 await assert.rejects(readProtectedMedia(response,async weight=>{assert.equal(weight,17);assert.equal(reads,0);return false;}),/media_rate_limited/);
 assert.equal(reads,0);assert.equal(cancelled,true);
});
test('download reservation bounds a lying size and invalid media never consumes quota',async()=>{
 let quotas=0;
 const reserve=async()=>{quotas++;return true;};
 await assert.rejects(readProtectedMedia(new Response(new Uint8Array([1,2]),{headers:{'content-type':'image/png','content-length':'1'}}),reserve),/image_too_large/);
 for(const headers of [{'content-type':'text/html','content-length':'2'},{'content-type':'image/png','content-length':String(15*1024*1024+1)}])await assert.rejects(readProtectedMedia(new Response(new Uint8Array([1,2]),{headers}),reserve),/media_invalid/);
 assert.equal(quotas,1);
 const good=await readProtectedMedia(new Response(new Uint8Array([1,2]),{headers:{'content-type':'image/png','content-length':'2'}}),reserve);assert.deepEqual([...good.bytes],[1,2]);
});
