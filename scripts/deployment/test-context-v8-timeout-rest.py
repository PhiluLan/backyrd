#!/usr/bin/env python3
"""Isolated synthetic REST proof; never connects to Production or starts a model."""
import argparse
import base64
import hashlib
import hmac
import http.client
import json
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = ROOT / 'supabase/migrations/20261205010631_decision_context_v8_timeout_budget_v1.sql'
SIGNATURE = 'public.backyrd_decision_vnext_product_context_v8(uuid,text,text,text,text,text,text,bigint,boolean,boolean)'


def command(*args, data=None, timeout=40):
    result = subprocess.run(args, input=data, text=True, capture_output=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError('fixture_command_failed: ' + ' '.join(args[:3]) + ': ' + result.stderr[:600])
    return result.stdout.strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    task = 'context-v8-' + uuid.uuid4().hex[:12]
    pg, rest, network = task + '-pg', task + '-rest', task + '-net'
    secret = 'isolated-fixture-signing-secret-never-production'
    password = 'isolated-fixture-password'
    created = []
    report = {'scope': 'ISOLATED_SYNTHETIC_REST', 'productionWrites': 0, 'modelCalls': 0, 'checks': []}
    try:
        pg_image = command('docker', 'image', 'inspect', 'postgres:17.6', '--format', '{{.Id}}')
        rest_image = command('docker', 'image', 'inspect', 'public.ecr.aws/supabase/postgrest:v14.10', '--format', '{{.Id}}')
        report['images'] = {'postgres': pg_image, 'postgrest': rest_image}
        command('docker', 'network', 'create', '--label', 'backyrd.timeout-fixture=' + task, network)
        command('docker', 'run', '-d', '--name', pg, '--network', network, '--label', 'backyrd.timeout-fixture=' + task,
                '--memory=256m', '--cpus=1', '-e', 'POSTGRES_PASSWORD=' + password, pg_image)
        created.append(pg)
        for _ in range(80):
            # initdb briefly starts a Unix-socket-only bootstrap server.
            # TCP readiness identifies the final server, not that transient one.
            ready = subprocess.run(['docker', 'exec', pg, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], capture_output=True)
            if ready.returncode == 0:
                break
            time.sleep(.25)
        else:
            raise RuntimeError('fixture_postgres_not_ready')

        def sql(text):
            return command('docker', 'exec', '-i', pg, 'psql', '-U', 'postgres', '-XAt', '-v', 'ON_ERROR_STOP=1', data=text)

        stub_args = 'p_auth_user_id uuid,p_subject_binding_hash text,p_target_city text,p_primary_intent text,p_release_hash text,p_artifact_hash text,p_source_set_hash text,p_generation bigint'
        stub_names = 'p_auth_user_id,p_subject_binding_hash,p_target_city,p_primary_intent,p_release_hash,p_artifact_hash,p_source_set_hash,p_generation'
        sql(f"""
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create role authenticator login password '{password}';
grant anon,authenticated,service_role to authenticator;
alter role authenticator set statement_timeout='8s';
grant usage on schema public to anon,authenticated,service_role;
create schema decision_vnext_private;
create function decision_vnext_private.assert_service_authority_v1() returns void language plpgsql as $$
begin if current_setting('request.jwt.claims',true)::jsonb->>'role' is distinct from 'service_role'
then raise exception 'fixture_service_required' using errcode='42501';end if;end $$;
create table public.backyrd_spot_mood_profile_v1(spot_id uuid,concept_key text,community_score float,concept_contributors int,eligible_contributors int,rebuilt_at timestamptz);
create table public.backyrd_mood_concepts_v1(concept_key text,active bool,canonical_label text,display_labels jsonb);
create table public.backyrd_mood_aliases_v1(concept_key text,normalized_expression text,active bool);
create table public.backyrd_mood_blocked_expressions_v1(normalized_expression text);
create function public.backyrd_decision_vnext_product_context_v7({stub_args}) returns jsonb language plpgsql set statement_timeout='15s' as $$
begin perform pg_sleep(8.2);return '{{"status":"NO_CONSENT","worldSnapshots":[]}}'::jsonb;end $$;
create function public.backyrd_decision_vnext_product_context_v5({stub_args}) returns jsonb language sql as $$select public.backyrd_decision_vnext_product_context_v7({stub_names})$$;
create function public.backyrd_decision_vnext_product_context_v6({stub_args}) returns jsonb language sql as $$select public.backyrd_decision_vnext_product_context_v7({stub_names})$$;
""")
        canonical = (ROOT / 'supabase/migrations/20261202190532_connect_community_moods_and_user_learning.sql').read_text()
        sql(canonical.split('-- Future interactions', 1)[0])
        fingerprint_sql = f"select jsonb_build_object('body',md5(prosrc),'acl',proacl::text,'definer',prosecdef,'owner',proowner) from pg_proc where oid='{SIGNATURE}'::regprocedure;"
        before = json.loads(sql(fingerprint_sql))
        role_before = sql("select rolconfig from pg_roles where rolname='authenticator';")
        command('docker', 'run', '-d', '--name', rest, '--network', network, '--label', 'backyrd.timeout-fixture=' + task,
                '--memory=128m', '--cpus=1', '-p', '127.0.0.1::3000',
                '-e', f'PGRST_DB_URI=postgres://authenticator:{password}@{pg}:5432/postgres',
                '-e', 'PGRST_DB_SCHEMAS=public', '-e', 'PGRST_DB_ANON_ROLE=anon', '-e', 'PGRST_JWT_SECRET=' + secret, rest_image)
        created.append(rest)
        host = command('docker', 'port', rest, '3000/tcp')
        url = 'http://' + host
        for _ in range(80):
            try:
                with urllib.request.urlopen(url, timeout=1):
                    break
            except (urllib.error.URLError, TimeoutError, http.client.RemoteDisconnected):
                time.sleep(.25)
        else:
            raise RuntimeError('fixture_rest_not_ready')

        def token(role):
            encode = lambda v: base64.urlsafe_b64encode(json.dumps(v, separators=(',', ':')).encode()).rstrip(b'=')
            payload = encode({'alg': 'HS256', 'typ': 'JWT'}) + b'.' + encode({'role': role, 'exp': int(time.time()) + 300})
            return (payload + b'.' + base64.urlsafe_b64encode(hmac.new(secret.encode(), payload, hashlib.sha256).digest()).rstrip(b'=')).decode()

        payload = json.dumps({'p_auth_user_id': str(uuid.uuid4()), 'p_subject_binding_hash': 'a' * 64, 'p_target_city': 'Basel',
                              'p_primary_intent': 'FOOD', 'p_release_hash': 'b' * 64, 'p_artifact_hash': 'c' * 64,
                              'p_source_set_hash': 'd' * 64, 'p_generation': 1, 'p_regional': True}).encode()

        def request(role):
            start = time.monotonic()
            req = urllib.request.Request(url + '/rpc/backyrd_decision_vnext_product_context_v8', data=payload,
                                         headers={'content-type': 'application/json', 'authorization': 'Bearer ' + token(role)})
            try:
                with urllib.request.urlopen(req, timeout=20) as response:
                    status, body = response.status, json.load(response)
            except urllib.error.HTTPError as response:
                status, body = response.code, json.load(response)
            return {'status': status, 'body': body, 'milliseconds': round((time.monotonic() - start) * 1000)}

        red = request('service_role')
        assert red['status'] == 500 and red['body']['code'] == '57014', red
        report['checks'].append({'name': 'before_outer_budget_8s_cancels', **red})
        sql(MIGRATION.read_text())
        time.sleep(1)  # PostgreSQL NOTIFY schema reload; no Production operation.
        green = request('service_role')
        assert green['status'] == 200 and green['body']['status'] == 'NO_CONSENT' and green['milliseconds'] >= 8000, green
        report['checks'].append({'name': 'after_outer_budget_15s_completes', **green})
        assert json.loads(sql(fingerprint_sql)) == before, 'function_body_acl_owner_changed'
        assert sql("select rolconfig from pg_roles where rolname='authenticator';") == role_before
        for role in ('anon', 'authenticated'):
            denied = request(role)
            assert denied['status'] in (401, 403, 404), denied
            report['checks'].append({'name': role + '_denied', **denied})
        privileges = sql(f"select has_function_privilege('anon','{SIGNATURE}','EXECUTE'),has_function_privilege('authenticated','{SIGNATURE}','EXECUTE'),has_function_privilege('service_role','{SIGNATURE}','EXECUTE');")
        assert privileges == 'f|f|t', privileges
        sql(f"create or replace function public.backyrd_decision_vnext_product_context_v7({stub_args}) returns jsonb language plpgsql set statement_timeout='15s' as $$begin perform pg_sleep(16);return '{{}}'::jsonb;end $$;")
        bounded = request('service_role')
        assert bounded['status'] == 500 and bounded['body']['code'] == '57014' and 14000 <= bounded['milliseconds'] <= 17000, bounded
        report['checks'].append({'name': '15s_limit_still_enforced', **bounded})
        report.update(status='PASS', bodyAclOwnerPreserved=True, globalRoleBudgetPreserved=True, serviceOnly=True)
    finally:
        for name in reversed(created):
            label = command('docker', 'inspect', '--format', '{{index .Config.Labels "backyrd.timeout-fixture"}}', name)
            if label == task:
                command('docker', 'rm', '-f', '-v', name)
        subprocess.run(['docker', 'network', 'rm', network], capture_output=True)
        output = Path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'status': report['status'], 'checks': len(report['checks']), 'productionWrites': 0}))


if __name__ == '__main__':
    main()
