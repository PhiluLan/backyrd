import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {AUTHORING_FIELDS} from '../../packages/world-knowledge-core/dist/browser-runtime.js';
const dir=await mkdtemp(join(tmpdir(),'bulk-changes-'));
const runtime=new URL('../../packages/world-knowledge-core/dist/browser-runtime.js',import.meta.url).href;
const files=[['../../packages/world-knowledge-authoring-ui/src/experience-authoring.ts','questions'],['../lib/spotProfileStatus.ts','status'],['../lib/spotProfileOverview.ts','overview'],['../lib/server/spotBulkPreview.ts','tickets']];
for(const [input,output] of files){let s=ts.transpileModule(await readFile(new URL(input,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const [key,value] of [['@backyrd/world-knowledge-core/browser',runtime],['@backyrd/world-knowledge-authoring-ui/experience-authoring',pathToFileURL(join(dir,'questions.mjs')).href],['./spotProfileStatus',pathToFileURL(join(dir,'status.mjs')).href],['../spotProfileOverview',pathToFileURL(join(dir,'overview.mjs')).href]])s=s.replaceAll(`'${key}'`,JSON.stringify(value)).replaceAll(`"${key}"`,JSON.stringify(value));
 await writeFile(join(dir,`${output}.mjs`),s);
}
const {bulkChange,planBulkSpot,overviewRow,imageKind,profileDetail}=await import(pathToFileURL(join(dir,'overview.mjs')));
const {signBulkTicket,readBulkTicket}=await import(pathToFileURL(join(dir,'tickets.mjs')));
const id='ba612002-0000-4000-8000-000000000003',actor='ba612002-0000-4000-8000-000000000001';
const answer=(value,knowledgeState='KNOWN_VALUE',extra={})=>({claimId:crypto.randomUUID(),knowledgeState,value,visibility:'PUBLIC',...extra});
const detail=(extra={})=>({contractVersion:'backyrd.world-knowledge.product-authoring-detail@1.0',spotId:id,name:'Fixture',status:'approved',actor:{role:'ADMIN',allowedAttributeKeys:AUTHORING_FIELDS.map(f=>f.attributeKey)},answers:{'classification.primary_category':answer('EAT'),'classification.place_types':answer(['RESTAURANT']),...extra},manifest:null});
const change=(key,value,mode='MISSING')=>bulkChange({kind:'FIELD',attributeKey:key,knowledgeState:'KNOWN_VALUE',value,mode,validUntil:null});
test('missing mode preserves false and zero; replace is explicit; irrelevant category is skipped',()=>{
 const d=detail({'capacity.seats_indoor':answer(0),'accessibility.step_free_entrance':answer(false,'KNOWN_FALSE')});
 assert.equal(planBulkSpot(d,null,change('capacity.seats_indoor',10)).action,'SKIP');
 assert.equal(planBulkSpot(d,null,change('accessibility.step_free_entrance',true)).action,'SKIP');
 assert.equal(planBulkSpot(d,null,change('capacity.seats_indoor',10,'REPLACE')).action,'APPLY');
 const park=detail({'classification.primary_category':answer('OUTDOOR_NATURE'),'classification.place_types':answer(['PARK'])});
 const hours=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'].map(day=>({day,intervals:[]}));
 assert.equal(planBulkSpot(park,null,change('hours.kitchen',hours)).action,'SKIP');
});
test('held answers, expired answers and unavailable profiles stay honest',()=>{
 assert.equal(planBulkSpot(detail({'capacity.seats_indoor':answer(5,'KNOWN_VALUE',{visibility:'SHADOW_HELD'})}),null,change('capacity.seats_indoor',10,'REPLACE')).action,'SKIP');
 assert.equal(planBulkSpot(detail({'capacity.seats_indoor':answer(5,'KNOWN_VALUE',{validUntil:'2000-01-01T00:00:00Z'})}),null,change('capacity.seats_indoor',10)).action,'APPLY');
 const row=overviewRow({spot_id:id,name:'Fixture',city:'Basel',status:'pending'},null,undefined);assert.equal(row.available,false);assert.equal(row.profile,null);assert.equal(row.image,'unavailable');
 assert.throws(()=>profileDetail({...detail(),actor:{role:'OWNER',allowedAttributeKeys:[]}},id));
});
test('image preservation and distinct placeholder counts',()=>{
 const path=`bulk-placeholders/${actor}/${id}.jpg`;const image=bulkChange({kind:'IMAGE',path,url:`https://fixture.invalid/${path}`,placeholder:true,mode:'MISSING'});
 assert.equal(imageKind(path),'placeholder');assert.equal(imageKind(null),'missing');assert.equal(imageKind('header.jpg'),'chosen');
 assert.equal(planBulkSpot(detail(),'header.jpg',image).action,'SKIP');
 assert.equal(planBulkSpot(detail(),null,image).action,'APPLY');
 assert.equal(planBulkSpot(detail(),path,{...image,mode:'REPLACE'}).action,'SKIP');
 assert.throws(()=>change('identity.name','Everyone'));assert.throws(()=>change('experience.profile',{}));
});
test('signed preview binds actor, exact targets, values and expiry',()=>{
 process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-test-signing-key';
 const ticket={actor,spot:id,operation:crypto.randomUUID(),change:change('capacity.seats_indoor',10),expected:planBulkSpot(detail(),null,change('capacity.seats_indoor',10)).expected,expires:Date.now()+60000};
 const token=signBulkTicket(ticket);assert.deepEqual(readBulkTicket(token,actor),ticket);
 assert.throws(()=>readBulkTicket(token,id));assert.throws(()=>readBulkTicket(token+'x',actor));
 assert.throws(()=>readBulkTicket(signBulkTicket({...ticket,expires:Date.now()-1}),actor));
 const [data,sig]=token.split('.');const altered=JSON.parse(Buffer.from(data,'base64url'));altered.spot=actor;
 assert.throws(()=>readBulkTicket(Buffer.from(JSON.stringify(altered)).toString('base64url')+'.'+sig,actor));
});
