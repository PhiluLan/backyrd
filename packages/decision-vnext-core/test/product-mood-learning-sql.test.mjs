import { buildUserIntelligenceReadOnly } from '../../user-intelligence-runtime/src/worker.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const database=process.env.BACKYRD_MOOD_TEST_DATABASE_URL;
test('new mood/learning migration executes with positive and negative authorization paths', {skip:!database},()=>{
 const url=new URL(database);
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'disposable local test database required');
 const root=new URL('../../../',import.meta.url);
 const read=path=>readFileSync(new URL(path,root),'utf8');
 const canonical=read('supabase/migrations/20260825120000_temporal_user_evidence_attribution_v1.sql');
 const enqueue=canonical.match(/create or replace function public\.backyrd_memory_bridge_enqueue_v1\([\s\S]*?end \$\$;/)?.[0];
 assert.ok(enqueue,'canonical enqueue definition missing');
 const sql=['begin;',read('packages/decision-vnext-core/test/fixtures/mood-learning-host.sql'),enqueue,
  read('supabase/migrations/20261202190532_connect_community_moods_and_user_learning.sql'),
  read('packages/decision-vnext-core/test/fixtures/mood-learning-assertions.sql'),'rollback;'].join('\n');
 const output=execFileSync('psql',[database,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8',maxBuffer:4e6});
 assert.match(output,/mood_learning_sql_pass/);
 const trace=output.split('\n').filter(line=>line.startsWith('{')).map(line=>JSON.parse(line)).find(value=>value.traceEnvelope)?.traceEnvelope;
 assert.ok(trace,'real trigger output required for worker boundary test');
 assert.equal(trace.placeType,'restaurant');
 assert.deepEqual(trace.momentSignature,{audience:'family',calendar:'weekend',daypart:'evening'});
 const event={id:'event-1',idempotencyKey:'event-1',userId:'user-1',eventType:'spot_opened',contractVersion:'backyrd-memory-event-contract-v1',occurredAt:'2026-12-05T17:00:00.000Z',observedAt:'2026-12-05T17:00:00.000Z',ingestedAt:'2026-12-05T17:00:01.000Z',sessionId:'decision-opaque',decisionId:null,spotId:'spot-2',momentSignature:trace.momentSignature,spotEvidence:{},evidenceEnvelope:trace,provenance:{source:'product_memory_bridge',sourceEventId:'product-vnext:open-world',sourceVersion:'v1'},consentPurpose:'personalized_recommendations',consentState:'granted'};
 const learned=buildUserIntelligenceReadOnly({userId:'user-1',source:{consentGranted:true,memoryEvents:[event],reviewsById:{},n4BySpot:{},asOf:'2026-12-05T18:00:00.000Z',watermark:'2026-12-05T17:00:01.000Z'}});
 assert.ok(learned.input[0].spotEvidence.concepts.includes('place_type.restaurant'));
 assert.ok(learned.input[0].spotEvidence.concepts.includes('vibe.cozy'));
 assert.ok(learned.result.userCard.nodes.every(node=>node.knowledgeState!=='POSITIVE' && node.knowledgeState!=='NEGATIVE'),'one opening must not establish a durable taste');
});
