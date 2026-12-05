#!/usr/bin/env python3
"""Bounded synthetic PostgreSQL proof; no production connection or inference."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = ROOT / 'supabase/migrations/20261205110117_decision_completed_result_resume_v1.sql'
BASE = ROOT / 'supabase/migrations/20260918182831_decision_vnext_product_runtime_v1.sql'


def command(*args, data=None):
    result = subprocess.run(args, input=data, text=True, capture_output=True, timeout=45)
    if result.returncode:
        raise RuntimeError(result.stderr[:1500])
    return result.stdout.strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    name = 'decision-result-' + uuid.uuid4().hex[:12]
    checks = []
    listed = command('docker', 'image', 'ls', '--filter', 'reference=postgres:17.6', '--no-trunc', '--format', '{{.ID}}')
    if not re.fullmatch(r'sha256:[0-9a-f]{64}', listed):
        raise RuntimeError('one_cached_postgres_image_required')
    image = command('docker', 'image', 'inspect', listed, '--format', '{{.Id}}')
    try:
        command('docker', 'run', '-d', '--name', name, '--memory=256m', '--cpus=1',
                '-e', 'POSTGRES_PASSWORD=isolated-fixture-only', image)
        for _ in range(100):
            ready = subprocess.run(['docker', 'exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], capture_output=True)
            if ready.returncode == 0:
                break
            time.sleep(.2)
        else:
            raise RuntimeError('fixture_not_ready')

        def sql(text):
            return command('docker', 'exec', '-i', name, 'psql', '-U', 'postgres', '-XAt', '-v', 'ON_ERROR_STOP=1', data=text)

        base = BASE.read_text()

        def table(name):
            start = base.index('create table ' + name)
            return base[start:base.index('\n);', start) + 3]

        def function(name):
            start = base.index('create function ' + name)
            return base[start:base.index('\n$$;', start) + 4]

        sql("""
create role anon nologin;create role authenticated nologin;create role service_role nologin;
create schema auth;create schema extensions;create extension pgcrypto with schema extensions;
create schema decision_vnext_private;create schema world_knowledge_private;
revoke all on schema decision_vnext_private from public,anon,authenticated,service_role;
create table auth.users(id uuid primary key,deleted_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create table public.fixture_consent(id uuid primary key,allowed boolean);
create function public.user_has_active_consent_v1(actor uuid,purpose text) returns boolean language sql stable as $$select coalesce((select allowed from public.fixture_consent where id=actor),false)$$;
create table public.fixture_visibility(id uuid primary key,allowed boolean);
create function public.safety_public_entity_visible_v2(kind text,entity uuid) returns boolean language sql stable as $$select coalesce((select allowed from public.fixture_visibility where id=entity),true)$$;
create table public.spots(id uuid primary key,status text);
create table world_knowledge_private.resolution_manifests(id uuid primary key,manifest_hash text,world_snapshot jsonb);
create table world_knowledge_private.current_projection_pointers(spot_id uuid primary key,manifest_id uuid,manifest_hash text);
create table public.events_v1(id uuid primary key,primary_source_id text,status text,published_at timestamptz,updated_at timestamptz);
create table public.event_occurrences_v1(id uuid primary key,event_id uuid,status text,ticket_status text,published_at timestamptz,updated_at timestamptz,start_at timestamptz,end_at timestamptz);
""" + table('decision_vnext_private.product_runtime_control_events_v1')
            + table('decision_vnext_private.product_idempotency_records_v1')
            + table('decision_vnext_private.product_learning_records_v1')
            + function('decision_vnext_private.assert_service_authority_v1')
            + function('public.backyrd_decision_vnext_product_control_v1'))
        sql(MIGRATION.read_text())
        sql("""
insert into decision_vnext_private.product_runtime_control_events_v1(generation,state,release_hash,artifact_hash,source_set_hash,reason_code,authority_hash)
values(1,'ON',repeat('a',64),repeat('b',64),repeat('c',64),'FIXTURE',repeat('d',64));
insert into auth.users(id) values('15000000-0000-4000-8000-000000000001'),('15000000-0000-4000-8000-000000000002');
insert into public.fixture_consent values('15000000-0000-4000-8000-000000000001',true);
insert into public.spots values('25000000-0000-4000-8000-000000000001','approved');
insert into world_knowledge_private.resolution_manifests values('35000000-0000-4000-8000-000000000001',repeat('e',64),jsonb_build_object('resolvedAt',clock_timestamp()-interval '1 hour'));
insert into world_knowledge_private.current_projection_pointers values('25000000-0000-4000-8000-000000000001','35000000-0000-4000-8000-000000000001',repeat('e',64));
create function public.fixture_insert_result(key text,age_seconds integer default 0,corrupt boolean default false,event_result boolean default false) returns void language plpgsql as $$
declare body text;
begin
body:=jsonb_build_object('envelope',jsonb_build_object('requestHash',repeat('3',64),'actor',jsonb_build_object('subjectBindingHash',repeat('1',64)),'authority',jsonb_build_object('serverTime',clock_timestamp()-interval '1 second')),
 'response',jsonb_build_object('requestHash',repeat('3',64),'personalization',jsonb_build_object('state','ACTIVE'),'learning',jsonb_build_object('mode','CONSENT_BOUND_EVENTS'),'candidates',case when event_result then jsonb_build_array(jsonb_build_object('spotId','event:55000000-0000-4000-8000-000000000001','presentation',jsonb_build_object('event',jsonb_build_object('eventId','45000000-0000-4000-8000-000000000001','occurrenceId','55000000-0000-4000-8000-000000000001','venueSpotId','25000000-0000-4000-8000-000000000001')))) else jsonb_build_array(jsonb_build_object('spotId','25000000-0000-4000-8000-000000000001')) end))::text;
insert into decision_vnext_private.product_idempotency_records_v1 values('backyrd.decision-vnext.product-idempotency-scope@1.0','PRODUCT_DECISION_VNEXT_EVALUATION','15000000-0000-4000-8000-000000000001',repeat('1',64),key,repeat('3',64),'backyrd.decision-vnext.product-response@1.0',repeat('a',64),repeat('b',64),repeat('c',64),1,body,case when corrupt then repeat('f',64) else encode(extensions.digest(convert_to(body,'UTF8'),'sha256'),'hex') end,clock_timestamp()-make_interval(secs=>age_seconds),clock_timestamp()+interval '1 hour');
end $$;
select public.fixture_insert_result(repeat('2',64));
select public.fixture_insert_result(repeat('5',64),180);
select public.fixture_insert_result(repeat('6',64),0,true);
""")
        actor = "'15000000-0000-4000-8000-000000000001'"
        signature = 'public.backyrd_decision_vnext_product_result_read_v1(uuid,text,text,text,text,text,text,bigint)'

        def read(key='2', user=actor, payload='3', release='a', role='service_role'):
            call = f"public.backyrd_decision_vnext_product_result_read_v1({user},repeat('1',64),repeat('{key}',64),repeat('{payload}',64),repeat('{release}',64),repeat('b',64),repeat('c',64),1)"
            return json.loads(sql(f"set role {role};set request.jwt.claims='{{\"role\":\"{role}\"}}';select {call};").splitlines()[-1])

        def check(label, condition):
            if not condition:
                raise AssertionError(label)
            checks.append(label)

        def denied(label, **params):
            try:
                read(**params)
            except RuntimeError:
                checks.append(label)
                return
            raise AssertionError(label)

        check('service-only ACL', sql(f"select not has_function_privilege('anon','{signature}','execute') and not has_function_privilege('authenticated','{signature}','execute') and has_function_privilege('service_role','{signature}','execute');") == 't')
        denied('anonymous execution denied', role='anon')
        denied('authenticated execution denied', role='authenticated')
        check('pending never invents results', read(key='9') == {'status': 'PENDING'})
        one = read()
        check('own original bytes returned', one['status'] == 'REPLAYED' and len(one['responseHash']) == 64)
        check('repeat is byte-identical', read() == one)
        check('other account denied', read(user="'15000000-0000-4000-8000-000000000002'") == {'status': 'CONFLICT'})
        check('changed payload denied', read(payload='4') == {'status': 'CONFLICT'})
        check('old result cannot be resumed', read(key='5') == {'status': 'EXPIRED'})
        denied('corrupt stored bytes denied', key='6')
        denied('different release denied', release='f')
        sql('update public.fixture_consent set allowed=false;')
        check('withdrawn personalization denied', read() == {'status': 'REQUIRES_RECHECK'})
        sql('update public.fixture_consent set allowed=true;')
        sql("insert into public.fixture_visibility values('25000000-0000-4000-8000-000000000001',false);")
        check('new hard moderation hold denied', read() == {'status': 'REQUIRES_RECHECK'})
        sql('update public.fixture_visibility set allowed=true;')
        sql("update world_knowledge_private.resolution_manifests set world_snapshot=jsonb_build_object('resolvedAt',clock_timestamp());")
        check('changed canonical knowledge requires recheck', read() == {'status': 'REQUIRES_RECHECK'})
        sql("update world_knowledge_private.resolution_manifests set world_snapshot=jsonb_build_object('resolvedAt',clock_timestamp()-interval '1 hour');")
        sql("insert into public.events_v1 values('45000000-0000-4000-8000-000000000001','manual_admin','PUBLISHED',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour');")
        sql("insert into public.event_occurrences_v1 values('55000000-0000-4000-8000-000000000001','45000000-0000-4000-8000-000000000001','SCHEDULED','AVAILABLE',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours');")
        sql("select public.fixture_insert_result(repeat('7',64),0,false,true);")
        check('unchanged scheduled event and venue can resume', read(key='7')['status'] == 'REPLAYED')
        sql("update public.event_occurrences_v1 set ticket_status='SOLD_OUT';")
        check('sold-out event cannot resume', read(key='7') == {'status': 'REQUIRES_RECHECK'})
        sql("update public.event_occurrences_v1 set ticket_status='AVAILABLE';update public.events_v1 set status='CANCELLED';")
        check('cancelled event cannot resume', read(key='7') == {'status': 'REQUIRES_RECHECK'})
        sql("update public.events_v1 set status='PUBLISHED';update public.fixture_visibility set allowed=false;")
        check('event venue moderation is enforced', read(key='7') == {'status': 'REQUIRES_RECHECK'})
        sql("update public.fixture_visibility set allowed=true;")
        sql("""
do $$ declare body text; event jsonb; row decision_vnext_private.product_idempotency_records_v1%rowtype;
begin
 select * into row from decision_vnext_private.product_idempotency_records_v1 where idempotency_key_digest=repeat('2',64);
 event:=jsonb_build_object('eventId','fixture-requested','idempotencyKey','fixture-learning-key','eventType','decision_requested','decisionId','fixture-decision','contextBindingHash',repeat('e',64));
 body:=jsonb_set(row.response_envelope_bytes::jsonb,'{learningEvents}',jsonb_build_array(event))::text;
 row.idempotency_key_digest:=repeat('8',64);row.response_envelope_bytes:=body;row.response_hash:=encode(extensions.digest(convert_to(body,'UTF8'),'sha256'),'hex');
 insert into decision_vnext_private.product_idempotency_records_v1 select (row).*;
end $$;
""")
        check('uncommitted original learning keeps result pending', read(key='8') == {'status': 'PENDING'})
        sql("""
do $$ declare body text;
begin
 body:=jsonb_build_object('subjectBindingHash',repeat('1',64),'decisionId','fixture-decision','contextBindingHash',repeat('e',64))::text;
 insert into decision_vnext_private.product_learning_records_v1(user_id,event_type,event_id,idempotency_key,occurred_at,record_bytes,record,record_hash,release_hash,artifact_hash,source_set_hash,generation)
 values('15000000-0000-4000-8000-000000000001','decision_requested','fixture-requested','fixture-learning-key',clock_timestamp(),body,body::jsonb,encode(extensions.digest(convert_to(body,'UTF8'),'sha256'),'hex'),repeat('a',64),repeat('b',64),repeat('c',64),1);
end $$;
""")
        check('original committed learning permits result without new learning write', read(key='8')['status'] == 'REPLAYED')
        sql("update decision_vnext_private.product_runtime_control_events_v1 set state='OFF';")
        denied('emergency-off suppresses completed output')
        report = {'status': 'PASS', 'scope': 'ISOLATED_SYNTHETIC_POSTGRES', 'checks': checks,
                  'productionWrites': 0, 'modelCalls': 0, 'postgresImage': image,
                  'canonicalDependencies': ['idempotency table', 'learning records table', 'control table', 'service authority', 'control function'],
                  'fixtureDependencies': ['consent', 'visibility', 'Spot/World/event tables'],
                  'canonicalCleanBootAcceptanceStillRequired': True}
        Path(args.output).write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
    finally:
        subprocess.run(['docker', 'rm', '-fv', name], capture_output=True, timeout=30)


if __name__ == '__main__':
    main()
