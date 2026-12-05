import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';
const root=new URL('../../',import.meta.url),secret='s'.repeat(40),actor='73000000-0000-4000-8000-000000000001',review='76000000-0000-4000-8000-000000000001';
function runtime(file,{rpc,from,fetch,requestSecret=secret,envSecret=secret}={}){
 const cache=new Map();let handler;
 const client={rpc:rpc??(async()=>({data:[],error:null})),from:from??(()=>{throw Error('unexpected read')}),storage:{from:()=>({createSignedUrl:async path=>({data:{signedUrl:`https://storage.example.invalid/storage/v1/object/sign/review-photos/${path}?token=fixture`},error:null})})}};
 const context=vm.createContext({Deno:{serve:fn=>{handler=fn},env:{get:key=>({SUPABASE_URL:'https://storage.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-only',OPENAI_API_KEY:'fixture-only',SAFETY_TEXT_WORKER_SECRET:envSecret,SAFETY_IMAGE_WORKER_SECRET:envSecret})[key]}},Request,Response,Headers,URL,AbortSignal,Uint8Array,Blob,crypto:webcrypto,console,btoa});
 function load(path){
  if(cache.has(path))return cache.get(path);
  const exports={};cache.set(path,exports);
  const source=readFileSync(new URL(path,root),'utf8'),js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const require=id=>{
   if(id.includes('supabase-js'))return {createClient:()=>client};
   if(id.includes('launch-cost-boundary'))return {consumeLaunchCostBoundary:async()=>({allowed:true})};
   if(id.endsWith('symbol-classifier.ts'))return load('supabase/functions/_shared/safety/symbol-classifier.ts');
   if(id.endsWith('transport.ts'))return load('supabase/functions/_shared/safety/transport.ts');
   if(id.endsWith('orchestrator.ts'))return load('supabase/functions/_shared/safety/orchestrator.ts');
   if(id.endsWith('moment-media.ts'))return load('supabase/functions/_shared/safety/moment-media.ts');
   if(id.endsWith('source-media.ts'))return load('supabase/functions/_shared/safety/source-media.ts');
   if(id.endsWith('protected-media.ts'))return load('packages/shared/src/protected-media.ts');
   throw Error(`unmocked module ${id}`);
  };
  vm.runInContext(`(function(require,exports){${js}\n})`,context)(require,exports);return exports;
 }
 context.fetch=fetch??(()=>{throw Error('unexpected network')});load(file);
 return body=>handler(new Request('https://worker.example.invalid',{method:'POST',headers:{'x-backyrd-worker-secret':requestSecret,'content-type':'application/json'},body:JSON.stringify(body??{})}));
}
const text='supabase/functions/safety-text-worker/index.ts',image='supabase/functions/safety-image-worker/index.ts';
const job={job_id:'75000000-0000-4000-8000-000000000001',case_id:'74000000-0000-4000-8000-000000000001',content_item_id:'74000000-0000-4000-8000-000000000002',attempt_count:1,content_hash:'snapshot-a',image_index:0,image_reference:`${review}/photo.jpg`};
for(const worker of [text,image])test(`${worker}: empty queue does not call providers`,async()=>{
 const handler=runtime(worker);const response=await handler();assert.equal(response.status,200);assert.equal((await response.json()).claimed,0);
});
test('text worker rejects successful HTTP with wrong case identity',async()=>{
 const calls=[];const handler=runtime(text,{rpc:async(name,args)=>{calls.push({name,args});return {data:name.includes('claim')?[job]:true,error:null}},fetch:async()=>Response.json({ok:true,caseId:'wrong-case'})});
 const body=await(await handler()).json();assert.equal(body.results[0].ok,false);assert.equal(calls.at(-1).args.p_success,false);assert.equal(calls.at(-1).args.p_error,'EVALUATOR_RESPONSE_INVALID');
});
test('a text timeout is retriable, contains no raw response/secret, and never succeeds',async()=>{
 const calls=[];const handler=runtime(text,{rpc:async(name,args)=>{calls.push({name,args});return {data:name.includes('claim')?[job]:true,error:null}},fetch:async()=>{throw Error('secret user content should not be logged')}});
 const body=await(await handler()).json();assert.equal(body.results[0].ok,false);assert.equal(calls.at(-1).args.p_success,false);assert.equal(JSON.stringify(body).includes('secret user content'),false);
});
test('late text completion reports a lost lease, not success',async()=>{
 const handler=runtime(text,{rpc:async(name)=>({data:name.includes('claim')?[job]:false,error:null}),fetch:async()=>Response.json({ok:true,caseId:job.case_id})});
 const body=await(await handler()).json();assert.equal(body.results[0].ok,false);assert.equal(body.results[0].leaseLost,true);
});
function imageSetup({human=false,changed=false,reference=job.image_reference,provider='clean',commitError=false,symbol='clean'}={}){
 const calls=[],requests=[];const row={case_status:human?'decided':'queued',decision_source:human?'human':'automated_shadow',decided_by:human?actor:null,content:{id:job.content_item_id,entity_type:'review',entity_id:review,actor_user_id:actor,lifecycle_status:'live',content_hash:changed?'snapshot-b':'snapshot-a',content_type:'review',text_content:'An experience'},policy:{id:'policy',status:'shadow',version:'fixture',policy:{}}};
 const builder={select(){return this},eq(){return this},single:async()=>({data:row,error:null})};
 const handler=runtime(image,{from:()=>builder,rpc:async(name,args)=>{calls.push({name,args});return {data:name.includes('claim')?[{...job,image_reference:reference}]:name.includes('record')?{accepted:true,caseStatus:'decided',finalAction:'allow'}:true,error:name.includes('record')&&commitError?{code:'fixture'}:null}},fetch:async(url)=>{requests.push(String(url));if(String(url).includes('/responses'))return Response.json({output_text:JSON.stringify(symbol==='invalid'?{}:{matched:symbol==='harmful',category:symbol==='harmful'?'hate_symbol':'none',confidence:.99,context:symbol==='harmful'?'supportive':'none',symbols:[],reason_codes:[]})});if(String(url).includes('/storage/'))return new Response(new Uint8Array([255,216,255,0]));return Response.json({model:'fixture',results:[provider==='invalid'?{flagged:'false'}:{flagged:false,categories:{harassment:false},category_scores:{harassment:.001}}]})}});
 return {handler,calls,requests};
}
for(const options of [{human:true},{changed:true}])test(`image does not inspect removed/human/stale content ${JSON.stringify(options)}`,async()=>{
 const r=imageSetup(options);const body=await(await r.handler()).json();assert.equal(r.requests.length,0);assert.equal(body.results[0].skipped,true);
});
test('foreign image URL cannot trigger server-side external fetching',async()=>{
 const r=imageSetup({reference:'http://169.254.169.254/metadata'});const body=await(await r.handler()).json();assert.equal(r.requests.length,0);assert.equal(body.results[0].ok,false);assert.equal(r.calls.at(-1).args.p_success,false);
});
test('malformed moderation output is not a clean image verdict',async()=>{
 const r=imageSetup({provider:'invalid'});const body=await(await r.handler()).json();assert.equal(body.results[0].ok,false);assert.equal(r.calls.some(c=>c.name.includes('record')&&c.args.p_decision),false);
});
test('database failure cannot produce a successful image result',async()=>{
 const r=imageSetup({commitError:true});const body=await(await r.handler()).json();assert.equal(body.results[0].ok,false);assert.equal(r.calls.at(-1).args.p_success,false);
});
test('valid image records the snapshot-bound transaction then its owned job',async()=>{
 const r=imageSetup();const body=await(await r.handler()).json();assert.equal(body.results[0].ok,true);const record=r.calls.find(c=>c.name.includes('record'));assert.equal(record.args.p_expected_content_hash,job.content_hash);assert.equal(record.args.p_lease.jobId,job.job_id);assert.equal(r.calls.at(-1).args.p_success,true);
});

for(const symbol of ['invalid','harmful'])test(`image symbol ${symbol} cannot become a clean automated clearance`,async()=>{
 const r=imageSetup({symbol});await(await r.handler()).json();
 const record=r.calls.find(c=>c.name.includes('record')&&c.args.p_decision);
 assert.equal(record.args.p_decision.caseStatus,'needs_review');
 assert.equal(record.args.p_signals.some(s=>s.signal_type==='image_symbol_classifier'&&s.flagged),true);
 if(symbol==='invalid')assert.equal(record.args.p_signals.find(s=>s.signal_type==='image_symbol_classifier').error_code,'symbol_classifier_invalid_json');
});

for(const worker of [text,image]){
 test(`${worker}: missing or wrong worker authorization never claims work`,async()=>{
  for(const requestSecret of ['', 'wrong']){const handler=runtime(worker,{requestSecret,rpc:()=>{throw Error('unauthorized claim')}});assert.equal((await handler()).status,401);}
 });
 test(`${worker}: an unsafe configured secret fails closed`,async()=>{
  const handler=runtime(worker,{envSecret:'short',requestSecret:'short',rpc:()=>{throw Error('weak-secret claim')}});
  assert.ok((await handler()).status>=500);
 });
}
