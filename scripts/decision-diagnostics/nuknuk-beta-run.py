"""Single-attempt owned-Pod controller. No allocation until all local gates pass.

Uses the canonical Product GPU bundle/trainer and existing stop watchdog API.
Credentials remain local; the GPU uses only its provider-injected own-Pod key.
"""
import argparse
import base64
import fcntl
import hashlib
import importlib.util
import io
import inspect
import json
import math
import os
from pathlib import Path
import re
import shlex
import signal
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.request
import urllib.parse
import uuid

spec=importlib.util.spec_from_file_location('watch',Path(__file__).with_name('nuknuk-runpod-watch.py'))
watch=importlib.util.module_from_spec(spec);spec.loader.exec_module(watch)
REMOTE='/workspace/backyrd-product-training'
PY='/workspace/axolotl-venv/bin/python'
REST_OWNED_POLICIES=('COST_ONLY_50_USD','COST_ONLY_60_USD','COST_ONLY_SPEED_5_USD','CURRENT_PREPAID_TRAINING_V1')


def digest(data):return hashlib.sha256(data).hexdigest()

def save(folder,phase,**extra):
    state=json.loads((folder/'state.json').read_text()) if (folder/'state.json').exists() else {}
    state.update(phase=phase,heartbeat=time.time(),**extra)
    temp=folder/'state.tmp';temp.write_text(json.dumps(state,indent=2));temp.chmod(0o600);temp.replace(folder/'state.json')
    print(json.dumps({'phase':phase,**extra}),flush=True);return state

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

REST_RATE_LIMITS={}
REST_RETRY_NOT_BEFORE=0.0

def rate_limits_from_headers(headers,now):
    result={}
    for window,remaining,seconds in re.findall(r'"(minute|hour|day)";\s*r=(\d+);\s*t=(\d+)',headers.get('RateLimit','')):
        result[window]={'remaining':int(remaining),'resetsAt':now+int(seconds)}
    for window in ['minute','hour','day']:
        remaining=headers.get('X-RateLimit-Remaining-'+window);reset=headers.get('X-RateLimit-Reset-'+window)
        if remaining is not None and str(remaining).isdigit():result[window]={'remaining':int(remaining),'resetsAt':float(reset)if reset and re.fullmatch(r'[0-9.]+',str(reset))else now}
    return result

def quota_cleanup_required(limits):return any(v['remaining']<=40 for v in limits.values())


def merge_rate_state(previous, incoming, now):
    # Missing headers do not revoke previously observed user-wide quotas.
    limits={k:dict(v)for k,v in previous.get('limits',{}).items()if v['resetsAt']>now}
    for key,value in incoming.get('limits',{}).items():
        if value['resetsAt']<=now:continue
        prior=limits.get(key)
        limits[key]=dict(prior)if prior and prior['remaining']<value['remaining']else dict(value)
    return {'limits':limits,'retryNotBefore':max(previous.get('retryNotBefore',0),incoming.get('retryNotBefore',0))}


def merge_rate_ledger(key_file,incoming):
    ledger=rate_ledger_path(key_file)
    with ledger.with_suffix('.lock').open('a')as lock:
        os.fchmod(lock.fileno(),0o600);fcntl.flock(lock,fcntl.LOCK_EX)
        previous=json.loads(ledger.read_text())if ledger.exists()else{}
        state=merge_rate_state(previous,incoming,time.time())
        ledger.write_text(json.dumps(state));ledger.chmod(0o600)
        return state


def catalog_sync_rate_ledger(args,ssh):
    # Dedicated own-Pod SSH, no provider API quota. Both sides merge restrictions;
    # eight reserved calls cover bounded in-flight reads between 30-second syncs.
    incoming=json.loads(ssh_call(ssh,'cat /tmp/backyrd-provider-rate.json',15))
    for value in incoming.get('limits',{}).values():value['remaining']=max(0,value['remaining']-8)
    merged=merge_rate_ledger(args.key_file,incoming)
    code="import fcntl,json,time,pathlib;"+inspect.getsource(merge_rate_state)+"\np=pathlib.Path('/tmp/backyrd-provider-rate.json');lock=p.with_suffix('.lock').open('a');fcntl.flock(lock,fcntl.LOCK_EX);old=json.loads(p.read_text())if p.exists()else{};new=merge_rate_state(old,"+repr(merged)+",time.time());new['lastSyncEpoch']=time.time();p.write_text(json.dumps(new))"
    # Function definition cannot follow a semicolon compound statement.
    code=code.replace('import fcntl,json,time,pathlib;def ','import fcntl,json,time,pathlib\ndef ')
    ssh_call(ssh,PY+' -c '+shlex.quote(code),15)
    return merged


class CatalogRateSync:
    def __init__(self,args,ssh):
        self.args=args;self.ssh=ssh;self.stop=threading.Event();self.lastSuccessful=0;self.error=None
        self.refresh()
        self.thread=threading.Thread(target=self.loop,name='owned-pod-quota-sync',daemon=True);self.thread.start()
    def refresh(self):
        catalog_sync_rate_ledger(self.args,self.ssh);self.lastSuccessful=time.time();self.error=None
        if getattr(self.args,'operation',None)and (self.args.operation/'state.json').exists():
            raw=ssh_call(self.ssh,'tail -c 16384 /tmp/backyrd-guard.log',10)
            (self.args.operation/'native-guard-observed.log').write_bytes(raw)
            catalog_attempt_event(self.args.operation,'QUOTA_SYNC_VERIFIED',verifiedEpoch=self.lastSuccessful)
    def loop(self):
        while not self.stop.wait(15):
            try:self.refresh()
            except Exception as error:
                self.error=type(error).__name__
                if getattr(self.args,'operation',None)and (self.args.operation/'state.json').exists():
                    catalog_attempt_event(self.args.operation,'QUOTA_SYNC_FAILED',errorType=self.error,
                        diagnostic=str(error)if isinstance(error,SSHTransportError)else None)
    def close(self):self.stop.set();self.thread.join(35)


def rate_ledger_path(key_file):return key_file.with_name('.backyrd-rest-rate-ledger.json')


def rest(key_file,method,path,payload=None,cleanup=False):
    global REST_RETRY_NOT_BEFORE
    if not path.startswith('/v2/'):raise ValueError('provider_path_not_allowlisted')
    if key_file.stat().st_mode&0o077:raise ValueError('credential_permissions')
    ledger=rate_ledger_path(key_file)
    with ledger.with_suffix('.lock').open('a')as lock:
        os.fchmod(lock.fileno(),0o600);fcntl.flock(lock,fcntl.LOCK_EX)
        cached=json.loads(ledger.read_text())if ledger.exists()else{}
        state=merge_rate_state(cached,{},time.time())
        REST_RATE_LIMITS.clear();REST_RATE_LIMITS.update(state['limits']);REST_RETRY_NOT_BEFORE=state['retryNotBefore']
        if time.time()<REST_RETRY_NOT_BEFORE:raise urllib.error.HTTPError('https://api.runpod.io'+path,429,'shared Retry-After cooldown',{'Retry-After':str(REST_RETRY_NOT_BEFORE-time.time())},None)
        if not cleanup and method!='DELETE'and quota_cleanup_required(state['limits']):raise ValueError('catalog_rest_quota_cleanup_required')
        # Reserve before transmission: timeout/URLError may have reached provider.
        for value in state['limits'].values():value['remaining']=max(0,value['remaining']-1)
        ledger.write_text(json.dumps(state));ledger.chmod(0o600)
        key=key_file.read_text().strip()
        request=urllib.request.Request('https://api.runpod.io'+path,data=json.dumps(payload).encode()if payload is not None else None,headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},method=method)
        try:
            with urllib.request.build_opener(NoRedirect).open(request,timeout=25)as response:
                data=response.read();incoming={'limits':rate_limits_from_headers(response.headers,time.time())};return json.loads(data)if data else None
        except urllib.error.HTTPError as error:
            incoming={'limits':rate_limits_from_headers(error.headers or{},time.time())}
            if error.code==429:
                delay=retry_after_seconds(error);incoming['retryNotBefore']=time.time()+(delay if delay is not None else 30)
            raise
        finally:
            if 'incoming'in locals():
                state=merge_rate_state(state,incoming,time.time());ledger.write_text(json.dumps(state));ledger.chmod(0o600)
                REST_RATE_LIMITS.clear();REST_RATE_LIMITS.update(state['limits']);REST_RETRY_NOT_BEFORE=state['retryNotBefore']


def catalog_pod_record(value):
    if not isinstance(value,dict) or not re.fullmatch(r'[a-z0-9]{8,30}',value.get('id','')) or not isinstance(value.get('name'),str):raise ValueError('catalog_rest_pod_identity_invalid')
    status=value.get('status')
    if status not in ['PROVISIONING','STARTING','RUNNING','EXITED','ERROR','TERMINATED']:raise ValueError('catalog_rest_pod_state_invalid')
    rate=value.get('cost');disk=value.get('disk');mounts=value.get('mounts')or{}
    if isinstance(rate,bool)or not isinstance(rate,(int,float))or not math.isfinite(rate)or rate<0 or isinstance(disk,bool)or not isinstance(disk,(int,float))or disk<0 or not isinstance(mounts,dict):raise ValueError('catalog_rest_pod_cost_storage_invalid')
    persistent=mounts.get('persistent')or{};volume=persistent.get('size',0)
    if isinstance(volume,bool)or not isinstance(volume,(int,float))or volume<0:raise ValueError('catalog_rest_volume_invalid')
    runtime=value.get('runtime');ports=[]
    if runtime is not None:
        if not isinstance(runtime,dict):raise ValueError('catalog_rest_runtime_invalid')
        for port in runtime.get('ports',[]):
            if not isinstance(port,dict):raise ValueError('catalog_rest_port_invalid')
            ports.append({'ip':port.get('ip'),'isIpPublic':bool(port.get('public')and port.get('ip')),'privatePort':port.get('private'),'publicPort':port.get('public'),'type':port.get('type')})
        runtime={**runtime,'ports':ports}
    return {'id':value['id'],'name':value['name'],'desiredStatus':'RUNNING'if status in ['PROVISIONING','STARTING','RUNNING']else status,'runtime':runtime,'costPerHr':rate,'volumeInGb':volume,'containerDiskInGb':disk,'mounts':mounts,'rawStatus':status}


def catalog_list(key,path,field,cleanup=False):
    rows=[];cursor=None;seen=set()
    for page in range(10):
        url=path+('&'if'?'in path else'?')+'cursor='+urllib.parse.quote(cursor,safe='')if cursor else path
        value=rest(key,'GET',url,**({'cleanup':True}if cleanup else{}))
        if not isinstance(value,dict)or not isinstance(value.get(field),list)or not isinstance(value.get('pagination'),dict):raise ValueError('catalog_rest_roster_invalid')
        rows.extend(value[field]);pagination=value['pagination']
        if pagination.get('hasNextPage')is False:
            if pagination.get('nextCursor')is not None:raise ValueError('catalog_rest_cursor_inconsistent')
            return rows
        cursor=pagination.get('nextCursor')
        if pagination.get('hasNextPage')is not True or not isinstance(cursor,str)or not cursor or cursor in seen:raise ValueError('catalog_rest_cursor_invalid')
        seen.add(cursor)
    raise ValueError('catalog_rest_pagination_bound_exceeded')


def catalog_pods(key,cleanup=False):
    rows=catalog_list(key,'/v2/pods?includeClusterPods=true','pods',cleanup)
    result=[catalog_pod_record(p)for p in rows]
    if len({p['id']for p in result})!=len(result):raise ValueError('catalog_rest_duplicate_pod')
    return result


def retry_after_seconds(error):
    if not isinstance(error,urllib.error.HTTPError)or error.code!=429:return None
    raw=error.headers.get('Retry-After')if error.headers else None
    if raw is None:return None
    try:value=float(raw)
    except (ValueError,TypeError):return None
    return value if math.isfinite(value)and value>=0 else None


def owned(folder,key):
    state=json.loads((folder/'state.json').read_text())
    if state.get('limitPolicy')=='CURRENT_PREPAID_TRAINING_V1' and state.get('podId'):
        # Once acknowledged, read the known owned resource directly. Account
        # roster propagation must not hide a live Pod from its safety guard.
        pid=state['podId']
        if not re.fullmatch(r'[a-z0-9]{8,30}',pid)or pid in state['preexistingPodIds']:
            raise ValueError('owned_identity_changed')
        try:row=catalog_pod_record(rest(key,'GET','/v2/pods/'+pid))
        except urllib.error.HTTPError as error:
            if error.code==404:return None
            raise
        if row['id']!=pid or row['name']!=state['runName']:raise ValueError('owned_identity_changed')
        if quota_cleanup_required(REST_RATE_LIMITS):raise ValueError('catalog_rest_quota_cleanup_required')
        return row
    rows=catalog_pods(key)if state.get('limitPolicy')in REST_OWNED_POLICIES else watch.status(key)
    if state.get('limitPolicy')in REST_OWNED_POLICIES and quota_cleanup_required(REST_RATE_LIMITS):raise ValueError('catalog_rest_quota_cleanup_required')
    matches=[row for row in rows if row['name']==state['runName'] and row['id'] not in state['preexistingPodIds']]
    if len(matches)>1:raise ValueError('ambiguous_own_allocation')
    if matches and state.get('podId') and matches[0]['id']!=state['podId']:raise ValueError('owned_identity_changed')
    return matches[0] if matches else None


def cleanup(folder,key):
    for _ in range(30):
        try:
            pod=owned(folder,key)
            if pod is None:return
            if pod['desiredStatus']!='EXITED' or pod['runtime'] is not None:watch.stop(key,pod['id']);time.sleep(2)
            try:rest(key,'DELETE','/v2/pods/'+pod['id'])
            except urllib.error.HTTPError as error:
                if error.code!=404:raise
        except Exception as error:print(json.dumps({'phase':'CLEANUP_RETRY','type':type(error).__name__}),flush=True)
        time.sleep(3)
    raise RuntimeError('owned_resource_deletion_unconfirmed')


def transient_provider_error(error):
    if isinstance(error,urllib.error.HTTPError):return error.code==429 or 500<=error.code<=599
    return isinstance(error,(urllib.error.URLError,TimeoutError,ConnectionError))


def guard_stop_reason(state,pod,now,last_verified,controller=True):
    # A bounded observation grace is a health control, not a job duration cap.
    if now>=state['deadline']:return 'COST_DEADLINE_REACHED'
    if state.get('stopWhenDiscovered'):return 'EXPLICIT_CLEANUP_REQUIRED'
    if controller and now-state['heartbeat']>300:return 'CONTROLLER_HEARTBEAT_EXPIRED'
    if pod is not None:
        if state.get('podId') and pod.get('id')!=state['podId']:return 'POD_IDENTITY_CHANGED'
        if pod.get('desiredStatus')!='RUNNING':return 'POD_NOT_RUNNING'
        rate=pod.get('costPerHr')
        if isinstance(rate,bool):return 'POD_TARIFF_INVALID'
        try:rate=float(rate)
        except (TypeError,ValueError):return 'POD_TARIFF_INVALID'
        if not math.isfinite(rate) or not 0<rate<=state['computeRateCap']:return 'POD_TARIFF_EXCEEDED'
    if now-last_verified>=90:return 'PROVIDER_OBSERVATION_EXPIRED'
    return None


def legacy_guard(args):
    (args.operation/'guard.ready').write_text(str(os.getpid()))
    while True:
        state=json.loads((args.operation/'state.json').read_text())
        if state['phase'] in ['REMOVED','NO_ALLOCATION']:return
        try:
            pod=owned(args.operation,args.key_file)
            if pod and (state.get('stopWhenDiscovered') or time.time()>state['deadline']-(0 if state.get('limitPolicy')in REST_OWNED_POLICIES else 300) or time.time()-state['heartbeat']>120 or not 0<float(pod['costPerHr'])<=state['computeRateCap']):
                if state.get('limitPolicy')in REST_OWNED_POLICIES:
                    if pod is not None and not state.get('podId'):
                        save(args.operation,'LATE_ALLOCATION_DISCOVERED',podId=pod['id']);catalog_attempt_event(args.operation,'POD_DISCOVERED',runName=state['runName'],podId=pod['id'])
                    catalog_cleanup(args,args.operation)
                else:cleanup(args.operation,args.key_file)
                if state.get('stopWhenDiscovered'):
                    save(args.operation,'REMOVED',resourcesRemoved=True,reconciledLateAllocation=True);return
        except Exception:
            if state.get('podId'):
                try:watch.stop(args.key_file,state['podId'])
                except Exception:pass
        time.sleep(10)


def guard(args):
    if json.loads((args.operation/'state.json').read_text()).get('limitPolicy')not in REST_OWNED_POLICIES:return legacy_guard(args)
    (args.operation/'guard.ready').write_text(str(os.getpid()))
    last_verified=time.time();next_read=0
    while True:
        state=json.loads((args.operation/'state.json').read_text())
        if state['phase'] in ['REMOVED','NO_ALLOCATION']:return
        pod=None;error=None
        try:
            # Check the independent deadline before any potentially slow API read.
            reason=guard_stop_reason(state,None,time.time(),last_verified)
            if reason is None:
                try:
                    if time.time()>=next_read:pod=owned(args.operation,args.key_file)
                except Exception as caught:
                    error=caught
                    delay=retry_after_seconds(caught)
                    if delay is not None:next_read=time.time()+delay
                    if not transient_provider_error(caught):reason='PROVIDER_VALIDATION_FAILED'
                if pod is not None:last_verified=time.time()
                reason=reason or guard_stop_reason(state,pod,time.time(),last_verified)
            if error or reason:
                catalog_attempt_event(args.operation,'LOCAL_GUARD_OBSERVATION',reason=reason,errorType=type(error).__name__ if error else None,podId=state.get('podId'),desiredStatus=pod.get('desiredStatus')if pod else None,costPerHr=pod.get('costPerHr')if pod else None)
            if reason:
                if state.get('limitPolicy')in REST_OWNED_POLICIES:
                    if pod is not None and not state.get('podId'):
                        save(args.operation,'LATE_ALLOCATION_DISCOVERED',podId=pod['id']);catalog_attempt_event(args.operation,'POD_DISCOVERED',runName=state['runName'],podId=pod['id'])
                    catalog_cleanup(args,args.operation)
                else:cleanup(args.operation,args.key_file)
                if state.get('stopWhenDiscovered'):
                    save(args.operation,'REMOVED',resourcesRemoved=True,reconciledLateAllocation=True);return
        except Exception as caught:
            catalog_attempt_event(args.operation,'LOCAL_GUARD_CLEANUP_ERROR',errorType=type(caught).__name__)
            if state.get('podId'):
                try:rest(args.key_file,'DELETE','/v2/pods/'+state['podId'])
                except Exception:pass
        time.sleep(30)


class SSHTransportError(RuntimeError):
    pass


def ssh_call(ssh,command,timeout=25,data=None):
    result=subprocess.run([*ssh,command],input=data,capture_output=True,timeout=timeout)
    if result.returncode==255:
        diagnostic=result.stderr.decode(errors='replace').lower()
        reason=next((tag for tag,needle in [('CONNECTION_RESET','connection reset'),
            ('CONNECTION_CLOSED','connection closed'),('BROKEN_PIPE','broken pipe'),
            ('TIMEOUT','timed out'),('AUTHENTICATION','permission denied'),
            ('KEX','kex_exchange_identification')]if needle in diagnostic),'UNCLASSIFIED')
        raise SSHTransportError('owned_gpu_ssh_transport_failed:'+reason+':'+hashlib.sha256(result.stderr).hexdigest())
    if result.returncode:raise RuntimeError('owned_gpu_remote_command_failed')
    return result.stdout


def workflow_status(ssh,folder,key,financial,deadline):
    # Retry only this idempotent read. Never repeat allocation, upload or launch.
    command=PY+' -c '+shlex.quote("import pathlib,json;root=pathlib.Path('"+REMOTE+"');print(json.dumps({'exit':(root/'EXIT').read_text()if(root/'EXIT').exists()else None,'complete':(root/'COMPLETE').exists()}))")
    for attempt in range(3):
        if financial.poll()is not None:raise ValueError('canonical_financial_watch_exited')
        if time.time()>=deadline-300:raise TimeoutError('billing_window_closing')
        save(folder,'WORKFLOW_STATUS_CHECK',statusAttempt=attempt+1)
        try:
            value=json.loads(ssh_call(ssh,command,20))
            if not isinstance(value,dict) or set(value)!={'exit','complete'} or type(value['complete'])is not bool or not(value['exit']is None or isinstance(value['exit'],str)and re.fullmatch(r'[0-9]+\s*',value['exit'])):
                raise ValueError('workflow_status_invalid')
            return value
        except (subprocess.TimeoutExpired,SSHTransportError)as error:
            if attempt==2:raise
            pod=owned(folder,key)
            running,rate=watch.validate_pod_snapshot(pod)
            cap=json.loads((folder/'state.json').read_text())['computeRateCap']
            if not running or rate>cap:raise ValueError('retry_provider_state_not_safe')
            save(folder,'WORKFLOW_STATUS_RETRY',statusAttempt=attempt+1,failureType=type(error).__name__)
            time.sleep(5)


def package(bundle,manifest):
    data=io.BytesIO()
    with tarfile.open(fileobj=data,mode='w:gz') as archive:
        for name in ['product-gpu-manifest.json',*manifest['files']]:
            content=(bundle/name).read_bytes()
            if name in manifest['files'] and digest(content)!=manifest['files'][name]['sha256']:raise ValueError('bundle_changed')
            info=tarfile.TarInfo('job/'+name);info.size=len(content);info.mode=0o600;archive.addfile(info,io.BytesIO(content))
    return data.getvalue()


def sync(ssh,folder,label):
    code='''import pathlib,tarfile,io,json,hashlib
root=pathlib.Path('/workspace/backyrd-product-training');payload={}
for name in ['output','training-receipts','parent-development','candidate-development','parent-test','candidate-test','framework-smoke','setup-native']:
 for f in (root/name).rglob('*'):
  if f.is_file() and f.suffix in ['.json','.log','.jsonl','.safetensors'] and f.stat().st_size<128*1024*1024:
   payload[str(f.relative_to(root))]=f.read_bytes()
for name in ['EXIT','COMPLETE','workflow.log','runtime.json','development-EXIT','test-EXIT','development.log','test.log','common-base-prepared.json']:
 f=root/name
 if f.is_file():payload[name]=f.read_bytes()[-2000000:]
guard=pathlib.Path('/tmp/backyrd-guard.log')
if guard.is_file():payload['native-guard.log']=guard.read_bytes()[-2000000:]
payload['artifact-manifest.json']=(json.dumps({k:hashlib.sha256(v).hexdigest()for k,v in payload.items()})+'\\n').encode()
with tarfile.open(root/'results.tgz','w:gz')as out:
 for name,data in payload.items():
  info=tarfile.TarInfo(name);info.size=len(data);info.mode=384;out.addfile(info,io.BytesIO(data))
print(hashlib.sha256((root/'results.tgz').read_bytes()).hexdigest())'''
    expected=ssh_call(ssh,PY+' -c '+shlex.quote(code),45).decode().strip()
    raw=ssh_call(ssh,'cat '+REMOTE+'/results.tgz',90)
    if len(raw)>250*1024*1024 or digest(raw)!=expected:raise ValueError('result_transfer_integrity')
    target=folder/('results-'+label);target.mkdir(mode=0o700)
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as archive:
        for member in archive:
            if not member.isfile() or member.name.startswith('/') or '..'in Path(member.name).parts:raise ValueError('unsafe_result_path')
            path=target/member.name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(archive.extractfile(member).read());path.chmod(0o600)
    bindings=json.loads((target/'artifact-manifest.json').read_text())
    if any(digest((target/name).read_bytes())!=value for name,value in bindings.items()):raise ValueError('result_checksum_mismatch')
    return target


def stop_owned_speed_group(path,pod):
    if path!='/tmp/backyrd-speed-owned.json':raise ValueError('speed_stop_file_not_allowlisted')
    value=json.loads(Path(path).read_text())
    group=value.get('processGroup')
    if (value.get('kind')!='BACKYRD_CLOUD_SPEED_OWNED_GROUP_V1' or value.get('podId')!=pod
        or value.get('root')!='/workspace/backyrd-cloud-speed' or isinstance(group,bool)
        or not isinstance(group,int) or group<=1 or group==os.getpgrp()):
        raise ValueError('speed_stop_group_identity_invalid')
    try:os.killpg(group,signal.SIGTERM)
    except ProcessLookupError:pass


NATIVE_GUARD=(inspect.getsource(rate_limits_from_headers)+'\n'+inspect.getsource(quota_cleanup_required)+'\n'+inspect.getsource(merge_rate_state)+'\n'+inspect.getsource(transient_provider_error)+'\n'+inspect.getsource(guard_stop_reason)+'\n'+inspect.getsource(stop_owned_speed_group)+'\n'+r'''import os,json,time,urllib.request,urllib.error,re,math,signal,fcntl
from pathlib import Path

def native_main():
 values=dict(x.split(b'=',1)for x in Path('/proc/1/environ').read_bytes().split(b'\0')if b'='in x)
 pod=values.get(b'RUNPOD_POD_ID',b'').decode();key=values.get(b'RUNPOD_API_KEY',b'').decode()
 assert re.fullmatch('[a-z0-9]{8,30}',pod)and re.fullmatch('[A-Za-z0-9_-]{20,256}',key)
 deadline=float(os.environ['BACKYRD_DEADLINE'])
 def event(kind,**fields):print(json.dumps({'event':kind,'epoch':time.time(),'podId':pod,**fields}),flush=True)
 quota={'limits':{},'retryNotBefore':0}
 def publish_quota():
  target=Path('/tmp/backyrd-provider-rate.json');value=dict(quota)
  if target.exists():
   previous=json.loads(target.read_text())
   if previous.get('lastSyncEpoch')is not None:value['lastSyncEpoch']=previous['lastSyncEpoch']
  p=Path('/tmp/backyrd-provider-rate.tmp');p.write_text(json.dumps(value));p.replace(target)
 def api(query):
  nonlocal quota
  if os.environ.get('BACKYRD_PROVIDER_API')=='REST_V2':
   lock=Path('/tmp/backyrd-provider-rate.lock').open('a');fcntl.flock(lock,fcntl.LOCK_EX)
   ledger=Path('/tmp/backyrd-provider-rate.json')
   if ledger.exists():
    cached=json.loads(ledger.read_text());quota=merge_rate_state(quota,cached,time.time())
    if not query.startswith('mutation')and cached.get('lastSyncEpoch')is not None and time.time()-cached['lastSyncEpoch']>=60:raise ValueError('controller_quota_sync_expired')
  if os.environ.get('BACKYRD_PROVIDER_API')=='REST_V2':
   deleting=query.startswith('mutation')
   if time.time()<quota['retryNotBefore']:raise urllib.error.HTTPError('https://api.runpod.io/v2/pods/'+pod,429,'native Retry-After cooldown',{'Retry-After':str(quota['retryNotBefore']-time.time())},None)
   req=urllib.request.Request('https://api.runpod.io/v2/pods/'+pod,method='DELETE'if deleting else'GET',headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'})
   for v in quota['limits'].values():v['remaining']=max(0,v['remaining']-1)
   publish_quota()
   try:
    with urllib.request.urlopen(req,timeout=15)as response:
     quota=merge_rate_state(quota,{'limits':rate_limits_from_headers(response.headers,time.time())},time.time());publish_quota()
     if deleting:return {'data':{'podStop':{'id':pod,'desiredStatus':'EXITED'}}}
     value=json.load(response)
     if quota_cleanup_required(quota['limits']):raise ValueError('provider_quota_cleanup_required')
   except urllib.error.HTTPError as error:
    if error.code==429:
     retry=error.headers.get('Retry-After','30')if error.headers else'30'
     until=time.time()+max(1,float(retry))if re.fullmatch(r'[0-9.]+',str(retry))else time.time()+30
     quota=merge_rate_state(quota,{'limits':rate_limits_from_headers(error.headers or{},time.time()),'retryNotBefore':until},time.time());publish_quota()
    if deleting and error.code==404:return {'data':{'podStop':{'id':pod,'desiredStatus':'EXITED'}}}
    raise
   if value.get('id')!=pod or value.get('status')not in ['PROVISIONING','STARTING','RUNNING','EXITED','ERROR','TERMINATED']:raise ValueError('provider_response_rejected')
   return {'data':{'pod':{'id':value['id'],'desiredStatus':'RUNNING'if value['status']in ['PROVISIONING','STARTING','RUNNING']else value['status'],'costPerHr':value.get('cost')}}}
  req=urllib.request.Request('https://api.runpod.io/graphql',data=json.dumps({'query':query,'variables':{'id':pod}}).encode(),headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'})
  with urllib.request.urlopen(req,timeout=15)as r:result=json.load(r)
  if result.get('errors')or 'data'not in result:raise ValueError('provider_response_rejected')
  return result
 control={'deadline':deadline-float(os.environ.get('BACKYRD_STOP_LEAD_SECONDS','120')),'podId':pod,'computeRateCap':float(os.environ['BACKYRD_COMPUTE_CAP'])}
 last_verified=time.time();armed=False;row=None;next_read=0
 while True:
  reason=guard_stop_reason(control,None,time.time(),last_verified,False)
  if reason:break
  if time.time()<next_read:
   time.sleep(min(5,max(0,next_read-time.time()),max(0,control['deadline']-time.time())));continue
  try:
   row=api('query($id:String!){pod(input:{podId:$id}){id costPerHr desiredStatus}}')['data']['pod']
   if row is None:raise ValueError('owned_pod_missing')
   reason=guard_stop_reason(control,row,time.time(),last_verified,False)
   if reason:break
   last_verified=time.time();armed=True
  except Exception as error:
   event('PROVIDER_READ_ERROR',errorType=type(error).__name__,httpStatus=error.code if isinstance(error,urllib.error.HTTPError)else None)
   if isinstance(error,urllib.error.HTTPError)and error.code==429:
    retry=error.headers.get('Retry-After','30')if error.headers else'30'
    next_read=time.time()+max(1,float(retry))if re.fullmatch(r'[0-9.]+',str(retry))else time.time()+30
   if not transient_provider_error(error):reason='PROVIDER_VALIDATION_FAILED';break
  if armed:
   # Heartbeat reflects last verified provider observation, never a failed read.
   p=Path('/tmp/backyrd-guard.tmp');p.write_text(json.dumps({'podId':pod,'deadline':deadline,'heartbeat':last_verified}));p.replace('/tmp/backyrd-guard.ready')
  time.sleep(min(30 if os.environ.get('BACKYRD_PROVIDER_API')=='REST_V2'else 10,max(0,control['deadline']-time.time())))
 Path('/tmp/backyrd-guard.failed').write_text(json.dumps({'podId':pod,'failedReason':reason,'epoch':time.time()}))
 # Stop paid work locally immediately; provider deletion must still honour cooldown.
 if os.environ.get('BACKYRD_SPEED_GROUP_FILE'):
  try:stop_owned_speed_group(os.environ['BACKYRD_SPEED_GROUP_FILE'],pod);event('OWNED_SPEED_GROUP_STOPPED')
  except FileNotFoundError:pass  # No speed model may start before ownership exists.
  except Exception as error:event('OWNED_SPEED_STOP_FAILED',errorType=type(error).__name__)
 if os.environ.get('BACKYRD_PROVIDER_API')=='REST_V2':
  for proc in Path('/proc').iterdir():
   if proc.name.isdigit():
    try:
     command=(proc/'cmdline').read_bytes()
     if b'nuknuk-gpu.py'in command and b'product-'in command:os.kill(int(proc.name),signal.SIGTERM)
    except (OSError,ValueError):pass
 event('STOP_REQUIRED',reason=reason,desiredStatus=row.get('desiredStatus')if row else None,costPerHr=row.get('costPerHr')if row else None)
 while True:
  if time.time()<quota['retryNotBefore']:
   time.sleep(min(30,quota['retryNotBefore']-time.time()));continue
  try:api('mutation($id:String!){podStop(input:{podId:$id}){id desiredStatus}}');event('STOP_ACKNOWLEDGED');break
  except Exception as error:
   event('STOP_RETRY',errorType=type(error).__name__)
   retry=error.headers.get('Retry-After','5')if isinstance(error,urllib.error.HTTPError)and error.headers else'5'
   until=time.time()+max(1,float(retry))if re.fullmatch(r'[0-9.]+',str(retry))else time.time()+5
   while time.time()<until:time.sleep(min(30,until-time.time()))

if __name__=='__main__':native_main()
''')



def run(args):
    folder=args.operation;folder.mkdir(parents=True,exist_ok=True)
    with (folder/'operation.lock').open('a')as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        return run_locked(args,folder)

def run_locked(args,folder):
    if getattr(args,'catalog_package',None)is not None:
        return catalog_run(args,folder)
    if (folder/'state.json').exists():raise ValueError('single_allocation_attempt_already_used')
    quote=json.loads(args.quote.read_text());receipt=json.loads(args.quote_admission.read_text())
    manifest=json.loads((args.bundle/'product-gpu-manifest.json').read_text())
    if manifest['profile'] not in ('PRODUCT_SEARCH_V7_BETA_CONTINUATION_V1','PRODUCT_SEARCH_V7_BETA_REMEDIATION_V2') or manifest['recipe']['trainingRows']!=(484 if manifest['profile']=='PRODUCT_SEARCH_V7_BETA_REMEDIATION_V2' else 800):raise ValueError('approved_beta_bundle_required')
    check=subprocess.check_output(['node',str(Path(__file__).with_name('verify-nuknuk-beta-quote.mjs')),str(args.quote)],text=True)
    if json.loads(check)!=receipt:raise ValueError('quote_receipt_changed')
    billing=rest(args.key_file,'GET','/v2/billing/balance')
    if billing['billingMode']!='PREPAID' or billing['balanceAmount']<receipt['plannedMaximumIncludingReserveUsd']:raise ValueError('prepaid_balance_no_longer_sufficient')
    account=watch.query(args.key_file,'{myself{currentSpendPerHr pods{id name desiredStatus runtime{uptimeInSeconds}}}}')['myself']
    if account['currentSpendPerHr']!=0 or any(p['desiredStatus']!='EXITED'or p['runtime']is not None for p in account['pods']):raise ValueError('unexpected_billable_resource')
    payload_bytes=package(args.bundle,manifest)
    started=time.time();deadline=started+receipt['maximumBillingSeconds'];name='backyrd-beta-'+uuid.uuid4().hex[:16]
    save(folder,'PREPARED',runName=name,started=started,deadline=deadline,preexistingPodIds=[p['id']for p in account['pods']],computeRateCap=receipt['watchdog']['maxComputeHourlyUsd'],podId=None,bundleHash=digest((args.bundle/'product-gpu-manifest.json').read_bytes()))
    with (folder/'guard.log').open('x')as log:
        child=subprocess.Popen([sys.executable,'-B',str(Path(__file__).resolve()),'guard','--operation',str(folder),'--key-file',str(args.key_file)],stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
    for _ in range(30):
        if (folder/'guard.ready').exists():break
        time.sleep(.1)
    if not (folder/'guard.ready').exists() or child.poll()is not None:
        save(folder,'NO_ALLOCATION',failureType='independent_local_guard_not_armed')
        if child.poll()is None:child.terminate()
        raise ValueError('independent_local_guard_not_armed')
    command="python3 -u -c \"import os,base64;exec(base64.b64decode(os.environ['BACKYRD_GUARD']))\" > /tmp/backyrd-guard.log 2>&1 & exec sleep infinity"
    request={'name':name,'cloud':'SECURE','gpu':{'id':quote['gpu'],'count':1,'minRamPerGpu':96,'minVcpuCountPerGpu':8},'image':manifest['image'],'disk':200,'mounts':{},'startSsh':True,'ports':['22/tcp'],'cmd':['/bin/bash','-lc',command],'env':{'PUBLIC_KEY':args.public_key.read_text().strip(),'JUPYTER_DISABLE':'1','BACKYRD_GUARD':base64.b64encode(NATIVE_GUARD.encode()).decode(),'BACKYRD_DEADLINE':str(deadline),'BACKYRD_COMPUTE_CAP':str(receipt['watchdog']['maxComputeHourlyUsd'])}}
    ssh=None;created=False
    try:
        save(folder,'CREATING')
        response=rest(args.key_file,'POST','/v2/pods',request);pod=response.get('pod',response);pid=pod['id'];created=True
        if not re.fullmatch('[a-z0-9]{8,30}',pid):raise ValueError('provider_identity_invalid')
        save(folder,'ALLOCATED',podId=pid)
        state=owned(folder,args.key_file)
        if state is None or float(state['costPerHr'])>receipt['watchdog']['maxComputeHourlyUsd']:raise ValueError('assigned_rate_exceeded')
        details=watch.query(args.key_file,'query($id:String!){pod(input:{podId:$id}){id volumeInGb containerDiskInGb}}',{'id':pid})['pod']
        if details['volumeInGb']!=0 or details['containerDiskInGb']!=200:raise ValueError('assigned_storage_exceeded')
        until=started+1200
        while time.time()<until:
            save(folder,'WAITING_FOR_SSH')
            record=watch.query(args.key_file,'query($id:String!){pod(input:{podId:$id}){id desiredStatus runtime{ports{ip isIpPublic privatePort publicPort type}}}}',{'id':pid})['pod']
            if not record or record['desiredStatus']=='EXITED':raise ValueError('pod_stopped_during_startup')
            ports=[p for p in (record.get('runtime')or{}).get('ports',[])if p['isIpPublic']and p['privatePort']==22 and p['type']=='tcp']
            if len(ports)==1:
                import ipaddress
                port=ports[0];host=str(ipaddress.ip_address(port['ip']))
                ssh=['ssh','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile='+str(folder/'known_hosts'),'-i',str(args.private_key),'-p',str(int(port['publicPort'])),'root@'+host]
                try:
                    ready=json.loads(ssh_call(ssh,'cat /tmp/backyrd-guard.ready',12))
                    if ready['podId']==pid and ready['deadline']==deadline and time.time()-ready['heartbeat']<45:break
                except Exception:pass
            time.sleep(10)
        else:raise TimeoutError('bounded_boot_timeout')
        if not watch.validate_pod_snapshot(owned(folder,args.key_file))[0]:raise ValueError('owned_runtime_not_ready')
        financial_log=(folder/'financial-watch.log').open('x')
        financial=subprocess.Popen([sys.executable,'-B',str(Path(__file__).with_name('nuknuk-runpod-watch.py')),'watch','--key-file',str(args.key_file),'--pod',pid,'--started',str(started),'--deadline',str(deadline),'--budget-profile','beta-10','--prior-usd',str(receipt['watchdog']['priorUsd']),'--hourly-usd',str(receipt['watchdog']['hourlyUsd']),'--max-compute-hourly-usd',str(receipt['watchdog']['maxComputeHourlyUsd']),'--ceiling-usd',str(receipt['watchdog']['ceilingUsd']),'--reserve-usd','1','--log',str(folder/'financial-watch.jsonl'),'--stop-file',str(folder/'STOP')],stdout=financial_log,stderr=subprocess.STDOUT,start_new_session=True)
        financial_log.close()
        for _ in range(30):
            if (folder/'financial-watch.jsonl').exists():break
            if financial.poll()is not None:raise ValueError('financial_watch_failed_to_arm')
            time.sleep(.1)
        if not (folder/'financial-watch.jsonl').exists():raise ValueError('financial_watch_not_armed')
        ssh_call(ssh,'mkdir -p '+REMOTE,12)
        ssh_call(ssh,'cat > '+REMOTE+'/input.tgz',90,payload_bytes)
        unpack="import hashlib,tarfile,pathlib;p=pathlib.Path('"+REMOTE+"/input.tgz');assert hashlib.sha256(p.read_bytes()).hexdigest()=="+repr(digest(payload_bytes))+";tarfile.open(p).extractall('"+REMOTE+"',filter='data')"
        ssh_call(ssh,PY+' -c '+shlex.quote(unpack),30)
        script='''#!/bin/bash
set -euo pipefail
cd /workspace/backyrd-product-training
export PATH=/workspace/axolotl-venv/bin:$PATH
export HF_HOME=/workspace/backyrd-product-training/hf-cache
export HF_HUB_DISABLE_TELEMETRY=1 TOKENIZERS_PARALLELISM=false AXOLOTL_DO_NOT_TRACK=1 DO_NOT_TRACK=1
PY=/workspace/axolotl-venv/bin/python
exec 9>/workspace/GPU_JOB_LOCK
flock -n 9
if ! "$PY" -c "import importlib.metadata;assert importlib.metadata.version('llguidance')=='1.9.1'"; then
 /root/.local/bin/uv pip install --python "$PY" --no-deps llguidance==1.9.1
fi
"$PY" -c "import importlib.util,pathlib;s=importlib.util.spec_from_file_location('gpu','job/nuknuk-gpu.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m);m.prepare_product_native(pathlib.Path('job').resolve())"
mkdir setup-native
cp job/native-tokenization.json setup-native/
"$PY" -c "import importlib.metadata as m,json,pathlib;pathlib.Path('runtime.json').write_text(json.dumps({n:m.version(n)for n in ['torch','transformers','peft','axolotl','tokenizers','llguidance']}))"
"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter job/seed --adapter-sha256 PARENT --output parent-development
"$PY" job/nuknuk-gpu.py product-train --bundle job --output training-receipts
CANDIDATE=$("$PY" -c "import json;print(json.load(open('training-receipts/result.json'))['adapterSha256'])")
"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter output --adapter-sha256 "$CANDIDATE" --output candidate-development
touch COMPLETE
'''.replace('PARENT',manifest['parent']['hfAdapterSha256'])
        ssh_call(ssh,'cat > '+REMOTE+'/run.sh',20,script.encode())
        launch="import subprocess,pathlib;root=pathlib.Path('"+REMOTE+"');log=(root/'workflow.log').open('xb');p=subprocess.Popen(['timeout','--signal=TERM','--kill-after=20s',"+repr(str(max(1,int(min(started+8400,deadline-600)-time.time())))+'s')+",'bash','-c','bash run.sh; echo $? > EXIT'],cwd=root,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True);print(p.pid)"
        ssh_call(ssh,PY+' -c '+shlex.quote(launch),25)
        counter=0
        while time.time()<deadline-300:
            if financial.poll()is not None:raise ValueError('canonical_financial_watch_exited')
            save(folder,'WORKFLOW_RUNNING');counter+=1
            state=workflow_status(ssh,folder,args.key_file,financial,deadline)
            if counter%4==1 or state['exit']is not None:
                target=sync(ssh,folder,str(counter).zfill(4));save(folder,'WORKFLOW_RUNNING',latestResults=str(target))
            if state['exit']is not None:
                if state['exit'].strip()!='0'or not state['complete']:raise RuntimeError('bounded_workflow_failed')
                result=json.loads((target/'training-receipts/result.json').read_text());adapter=target/'output/adapter_model.safetensors'
                if result.get('datasetHash')!=manifest['datasetHash'] or result.get('trainingRows')!=manifest['recipe']['trainingRows'] or result.get('epochs')!=1 or result.get('completedOptimizerUpdates')!=manifest['recipe']['optimizerUpdates'] or digest(adapter.read_bytes())!=result['adapterSha256']:raise ValueError('candidate_not_complete_or_verified')
                save(folder,'TRAINED_AND_SECURED',candidateSha256=result['adapterSha256'],results=str(target));break
            time.sleep(15)
        else:raise TimeoutError('billing_window_closing')
    except BaseException as error:
        capacity_rejected=False
        if not created and isinstance(error,urllib.error.HTTPError) and error.code in (400,409,503):
            try:
                body=json.loads(error.read(65536));detail=body.get('error',body)
                message=detail.get('message','') if isinstance(detail,dict) else str(detail)
                code=detail.get('code','') if isinstance(detail,dict) else ''
                capacity_rejected=code in ('NO_CAPACITY','INSUFFICIENT_GPU_CAPACITY','GPU_UNAVAILABLE','INSUFFICIENT_CAPACITY') or bool(re.search(r'(?:no (?:available|suitable|matching) (?:gpu|pod|resource)|insufficient (?:gpu |pod )?capacity|no gpu.{0,40}available)',message,re.I))
            except (ValueError,TypeError):pass
        save(folder,'FAILED',failureType=type(error).__name__,capacityRejected=capacity_rejected)
        if ssh:
            try:sync(ssh,folder,'failure')
            except Exception:pass
        raise
    finally:
        # A lost creation response is never retried. Reconcile this one run name.
        if not created:
            for _ in range(12):
                if owned(folder,args.key_file)is not None:break
                time.sleep(5)
        cleanup(folder,args.key_file)
        if owned(folder,args.key_file)is not None:raise RuntimeError('paid_residue_unconfirmed')
        save(folder,'REMOVED',resourcesRemoved=True)


# Cost-only catalogue execution extends the existing owned-Pod controller.
# No provider operation is performed by import, planning or tests.
CATALOG_PROFILE = 'PRODUCT_SEARCH_V7_BETA_CATALOG_V2'
CATALOG_GPU_ORDER = ['NVIDIA H100 PCIe','NVIDIA H100 NVL','NVIDIA H100 80GB HBM3','NVIDIA H200 NVL','NVIDIA H200']


def catalog_storage_rate(path):
    from html.parser import HTMLParser
    class DocumentText(HTMLParser):
        def __init__(self):super().__init__();self.parts=[]
        def handle_data(self,data):self.parts.append(data)
    receipt=json.loads(path.read_text())
    if (receipt.get('sourceUrl')!='https://docs.runpod.io/pods/pricing' or not 0<=time.time()-receipt.get('fetchedAtEpoch',0)<=86400
        or receipt.get('sourceFile')!='runpod-pricing.html' or receipt.get('conservativeMonthHours')!=672 or receipt.get('billingGranularitySeconds')!=1):
        raise ValueError('catalog_current_storage_tariff_required')
    raw=(path.parent/receipt['sourceFile']).read_bytes()
    if digest(raw)!=receipt.get('sourceSha256'):raise ValueError('catalog_storage_source_changed')
    parser=DocumentText();parser.feed(raw.decode());match=re.search(r'Container disk\s+\$([0-9.]+)/GB/month',' '.join(parser.parts))
    if not match or float(match.group(1))!=receipt.get('containerDiskUsdPerGbMonth') or not 0<float(match.group(1))<=.20:
        raise ValueError('catalog_storage_rate_not_proven')
    return 200*float(match.group(1))/672,receipt


def catalog_attempt_event(folder,event,**values):
    record={'atEpoch':time.time(),'event':event,**values}
    with (folder/'attempt-ledger.jsonl').open('a')as stream:
        stream.write(json.dumps(record)+'\n');stream.flush();os.fsync(stream.fileno())


def catalog_attempts(folder):
    path=folder/'attempt-ledger.jsonl'
    rows=[json.loads(line)for line in path.read_text().splitlines()]if path.exists()else[]
    names={r['runName']for r in rows if r.get('runName')};ids={r['podId']for r in rows if r.get('podId')}
    return names,ids


def catalog_cleanup(args,folder):
    state=json.loads((folder/'state.json').read_text());names,ids=catalog_attempts(folder)
    names.add(state['runName'])
    if state.get('podId'):ids.add(state['podId'])
    if not ids:raise ValueError('catalog_unconfirmed_creation_cannot_claim_cleanup')
    consistent=0
    for attempt in range(40):
        try:
            if ids.intersection(state['preexistingPodIds']):raise ValueError('catalog_cleanup_preexisting_identity_refused')
            for pid in ids:
                try:rest(args.key_file,'DELETE','/v2/pods/'+pid)
                except urllib.error.HTTPError as error:
                    if error.code!=404:raise
            _,account=catalog_account(args,cleanup=True)
            matches=[p for p in account['pods']if p['id']in ids or p['name']in names]
            for pod in matches:
                if pod['id']in state['preexistingPodIds']:raise ValueError('catalog_cleanup_preexisting_identity_refused')
                ids.add(pod['id'])
            confirmed_absent=True
            for pid in ids:
                try:rest(args.key_file,'GET','/v2/pods/'+pid,cleanup=True);confirmed_absent=False
                except urllib.error.HTTPError as error:
                    if error.code!=404:raise
            clean=not matches and confirmed_absent and account.get('currentSpendPerHr')==0 and not (account.get('networkVolumes')or account.get('globalVolumes')) and all(p.get('volumeInGb')==0 for p in account['pods'])
            consistent=consistent+1 if clean else 0
            if consistent>=3:
                catalog_attempt_event(folder,'CLEANUP_CONFIRMED',runName=state['runName'],podIds=sorted(ids),consistentAccountReads=consistent);return
        except Exception as error:
            consistent=0;print(json.dumps({'phase':'CATALOG_CLEANUP_RETRY','type':type(error).__name__}),flush=True)
            delay=retry_after_seconds(error)
            if delay is not None:
                if delay>60:raise
                time.sleep(delay)
        time.sleep(3)
    raise ValueError('catalog_paid_resource_cleanup_unconfirmed_guard_required')


def catalog_budget(started, prior, hourly):
    import math
    if any(isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v)for v in [started,prior,hourly]) or prior<0 or hourly<=0 or prior>=45:
        raise ValueError('catalog_cost_inputs_invalid')
    return started+(50-prior-5)/hourly*3600


def catalog_candidates(rows):
    result=[]
    for gpu_id in CATALOG_GPU_ORDER:
        for row in rows:
            rate=row.get('price',{}).get('secure')
            if row.get('id')==gpu_id and row.get('secure') and row.get('memory',0)>=80 and row.get('availability')in ['LOW','MEDIUM','HIGH'] and isinstance(rate,(int,float)) and not isinstance(rate,bool) and 0<rate<=5.29:
                result.append(row)
    return result


def catalog_authority(args):
    value=json.loads(args.execution_authorization.read_text())
    if (value.get('executionAuthorized')is not True or value.get('totalCeilingUsd')!=50 or value.get('limitPolicy')!='COST_ONLY_50_USD'
        or value.get('autoPay')is not False or value.get('productionActivation')is not False
        or value.get('bundleManifestSha256')!=digest((args.bundle/'product-gpu-manifest.json').read_bytes())):
        raise ValueError('catalog_explicit_current_authority_required')
    if value.get('evaluationOnly',False)!=bool(getattr(args,'evaluate_only',False)):raise ValueError('catalog_evaluation_mode_authority_required')
    diagnostic=getattr(args,'paired_diagnostic',None)
    if bool(diagnostic)!=bool(value.get('pairedDiagnosticSha256')) or (diagnostic and (not getattr(args,'evaluate_only',False) or digest(diagnostic.read_bytes())!=value['pairedDiagnosticSha256'])):raise ValueError('catalog_paired_diagnostic_authority_required')
    common=getattr(args,'common_base_pilot',None)
    if bool(common)!=bool(value.get('commonBasePilotSha256'))or(common and (not diagnostic or digest(common.read_bytes())!=value['commonBasePilotSha256']or value.get('allowedGpuIds')!=['NVIDIA H200'])):raise ValueError('catalog_common_base_pilot_authority_required')
    if common:
        spec=json.loads(common.read_text())
        for name,key in [('nuknuk-common-base.py','converterSha256'),('nuknuk-common-base-runtime.py','runtimeSha256')]:
            if digest(Path(__file__).with_name(name).read_bytes())!=spec.get(key):raise ValueError('catalog_common_base_source_changed')
        runtime_spec=importlib.util.spec_from_file_location('common_admission',Path(__file__).with_name('nuknuk-common-base-runtime.py'));runtime=importlib.util.module_from_spec(runtime_spec);runtime_spec.loader.exec_module(runtime);runtime.verify_spec(common,value)
    return value


def catalog_campaign_prior(authority):
    import math
    entries=authority.get('priorAttempts',[]);initial=authority.get('campaignInitialBalanceUsd');prior=0
    if entries and (not isinstance(authority.get('campaignId'),str) or not isinstance(authority.get('campaignAccountId'),str)):raise ValueError('catalog_campaign_identity_required')
    if entries and (isinstance(initial,bool) or not isinstance(initial,(int,float)) or not math.isfinite(initial) or initial<50):raise ValueError('catalog_campaign_initial_credit_required')
    seen=set()
    for entry in entries:
        path=Path(entry['stateFile']);raw=path.read_bytes()
        if digest(raw)!=entry['stateSha256']:raise ValueError('catalog_prior_attempt_receipt_changed')
        state=json.loads(raw)
        if state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True or state.get('podId')in seen or state.get('initialBalanceUsd')!=initial or state.get('accountId')!=authority.get('campaignAccountId'):
            raise ValueError('catalog_prior_attempt_not_secured_and_removed')
        if state.get('campaignId')is not None and state['campaignId']!=authority.get('campaignId'):raise ValueError('catalog_prior_campaign_changed')
        seen.add(state['podId'])
        for key in ['started','heartbeat','allInHourlyRateUsd','finalObservedDebitUsd']:
            if isinstance(state.get(key),bool) or not isinstance(state.get(key),(int,float)) or not math.isfinite(state[key]):raise ValueError('catalog_prior_cost_receipt_invalid')
        elapsed=max(0,state['heartbeat']-state['started'])
        prior+=max(state.get('observedAttemptDebitUsd',state['finalObservedDebitUsd']),elapsed*state['allInHourlyRateUsd']/3600)
    claimed=authority.get('campaignPriorCostUsd',0)
    if isinstance(claimed,bool) or not isinstance(claimed,(int,float)) or not math.isfinite(claimed) or claimed<prior or not 0<=claimed<45:
        raise ValueError('catalog_campaign_cost_reset_refused')
    return initial,claimed


def catalog_account(args,cleanup=False):
    billing=rest(args.key_file,'GET','/v2/billing/balance',**({'cleanup':True}if cleanup else{}))
    pods=catalog_pods(args.key_file,cleanup)
    networks=catalog_list(args.key_file,'/v2/network-volumes','networkVolumes',cleanup);globals_=catalog_list(args.key_file,'/v2/global-volumes','globalVolumes',cleanup)
    if not isinstance(networks,list)or not isinstance(globals_,list):raise ValueError('catalog_rest_volume_roster_invalid')
    account={'currentSpendPerHr':sum(p['costPerHr']for p in pods if p['desiredStatus']not in ['EXITED','TERMINATED']),'pods':pods,'networkVolumes':networks,'globalVolumes':globals_,'restRateLimits':dict(REST_RATE_LIMITS)}

    if billing.get('billingMode')!='PREPAID' or isinstance(billing.get('balanceAmount'),bool) or not isinstance(billing.get('balanceAmount'),(int,float)) or not math.isfinite(billing['balanceAmount']):
        raise ValueError('catalog_prepaid_billing_required')
    return billing,account


def catalog_validate_idle(billing,account,required_credit=50):
    if quota_cleanup_required(account.get('restRateLimits',{})):raise ValueError('catalog_rest_quota_headroom_required')
    if billing['balanceAmount']<required_credit or account.get('currentSpendPerHr')!=0 or (account.get('networkVolumes')or account.get('globalVolumes')) or any(p.get('desiredStatus')!='EXITED' or p.get('runtime')is not None or p.get('volumeInGb')!=0 for p in account['pods']):
        raise ValueError('catalog_account_not_clean_or_credit_insufficient')


def catalog_prepare_resume(source_bundle,snapshot,bundle,output,component="parent-development"):
    """Import original first attempts only after source and snapshot checksum checks."""
    if output.exists():raise ValueError('catalog_resume_output_exists')
    if component not in ['parent-development','candidate-development']:raise ValueError('catalog_resume_component_invalid')
    old=json.loads((source_bundle/'product-gpu-manifest.json').read_text())
    current=json.loads((bundle/'product-gpu-manifest.json').read_text())
    for name,binding in old['files'].items():
        path=source_bundle/name
        if Path(name).is_absolute()or '..'in Path(name).parts or digest(path.read_bytes())!=binding['sha256']or path.stat().st_size!=binding['bytes']:raise ValueError('catalog_resume_original_bundle_changed')
    for key in ['profile','datasetHash','parent','image','recipe']:
        if old[key]!=current[key]:raise ValueError('catalog_resume_protected_input_changed')
    old_files={k:v for k,v in old['files'].items()if k not in ('nuknuk-gpu.py','catalog-manifest.json','parent-binding.json','parent-verification.json')}
    new_files={k:v for k,v in current['files'].items()if k not in ('nuknuk-gpu.py','catalog-manifest.json','parent-binding.json','parent-verification.json')}
    if old_files!=new_files:raise ValueError('catalog_resume_non_orchestration_input_changed')
    spec=importlib.util.spec_from_file_location('resume_gpu',bundle/'nuknuk-gpu.py');gpu=importlib.util.module_from_spec(spec);spec.loader.exec_module(gpu)
    gpu.verify_product_gpu_bundle(bundle)
    contract=gpu.catalog_inference_contract((source_bundle/'nuknuk-gpu.py').read_text())
    if contract!=gpu.catalog_inference_contract((bundle/'nuknuk-gpu.py').read_text()):raise ValueError('catalog_resume_generation_changed')
    hashes=json.loads((snapshot/'artifact-manifest.json').read_text())
    for name,sha in hashes.items():
        if Path(name).is_absolute()or '..'in Path(name).parts or digest((snapshot/name).read_bytes())!=sha:raise ValueError('catalog_resume_snapshot_changed')
    if not {'runtime.json','framework-smoke/result.json'}.issubset(hashes):raise ValueError('catalog_resume_metadata_not_bound')
    smoke=json.loads((snapshot/'framework-smoke/result.json').read_text())
    if smoke.get('bundleManifestSha256')!=digest((source_bundle/'product-gpu-manifest.json').read_bytes())or smoke.get('status')!='PASS':raise ValueError('catalog_resume_original_smoke_unbound')
    # Use every recorded case, including failed first attempts; never cherry-pick.
    paths=sorted((snapshot/component).glob('*.json'))
    if any(component+'/'+p.name not in hashes for p in paths):raise ValueError('catalog_resume_unbound_record')
    records=[json.loads(p.read_text())for p in paths if p.name not in ('result.json','resume-receipt.json')]
    candidate_result=json.loads((snapshot/'training-receipts/result.json').read_text())if component=='candidate-development'else None
    adapter_sha=candidate_result['adapterSha256']if candidate_result else current['parent']['hfAdapterSha256']
    value={'sourceComponent':component,'version':'backyrd.nuknuk-parent-resume@1','binding':{'datasetHash':current['datasetHash'],'adapterSha256':adapter_sha,'requestPacketSha256':digest((bundle/'development-requests.json').read_bytes()),'inferenceContractSha256':contract,'image':current['image'],'tokenizerFiles':current['parent']['modelFiles'],'split':'DEV','firstAttemptOnly':True},'sourceBundleManifestSha256':digest((source_bundle/'product-gpu-manifest.json').read_bytes()),'sourceSnapshotManifestSha256':digest((snapshot/'artifact-manifest.json').read_bytes()),'runtime':json.loads((snapshot/'runtime.json').read_text()),'gpuName':'NVIDIA H100 80GB HBM3','records':records}
    if candidate_result is not None:value['sourceCandidateResultText']=(snapshot/'training-receipts/result.json').read_text()
    value.update(sourceSnapshotManifestText=(snapshot/'artifact-manifest.json').read_text(),sourceRuntimeText=(snapshot/'runtime.json').read_text(),sourceSmokeText=(snapshot/'framework-smoke/result.json').read_text())
    value['binding'].update(caseIdsSha256=digest(json.dumps(sorted(r['id']for r in records),separators=(',',':')).encode()),caseCount=len(records),failedFirstAttemptCount=sum(r['status']!='GENERATED_REQUIRES_SEMANTIC_REVIEW'for r in records))
    packet=json.loads((bundle/'development-requests.json').read_text())
    output.write_text(json.dumps(value,indent=2)+'\n');output.chmod(0o600)
    try:gpu.catalog_resume_records(output,current,bundle/'development-requests.json',packet['cases'],adapter_sha)
    except BaseException:output.unlink();raise
    return {'resumePacketSha256':digest(output.read_bytes()),'savedFirstAttempts':len(records),'remainingCases':len(packet['cases'])-len(records),'failedFirstAttemptsRetained':sum(r['status']!='GENERATED_REQUIRES_SEMANTIC_REVIEW'for r in records),'generationUnchanged':True,'resourcesCreated':False}


def catalog_read_retry(read,folder):
    started=time.time()
    while True:
        state=json.loads((folder/'state.json').read_text())
        if time.time()>=state['deadline']:raise ValueError('catalog_cost_budget_reached')
        try:return read()
        except Exception as error:
            if not (transient_provider_error(error) or isinstance(error,(SSHTransportError,subprocess.TimeoutExpired))) or time.time()-started>=60:raise
            catalog_attempt_event(folder,'PROVIDER_READ_RETRY',errorType=type(error).__name__,httpStatus=error.code if isinstance(error,urllib.error.HTTPError)else None)
            save(folder,state['phase'],providerReadRetryEpoch=time.time())
            delay=retry_after_seconds(error)
            if delay is not None and delay>min(60-(time.time()-started),max(0,state['deadline']-time.time())):raise
            time.sleep(min(delay if delay is not None else 5,max(0,state['deadline']-time.time())))


def catalog_cost_check(args,folder):
    state=json.loads((folder/'state.json').read_text())
    billing,account=catalog_read_retry(lambda:catalog_account(args),folder)
    if quota_cleanup_required(account.get('restRateLimits',{})):raise ValueError('catalog_rest_quota_cleanup_required')
    listed=next((p for p in account['pods']if p['id']==state['podId']),None)
    if listed is not None:
        reason=guard_stop_reason(state,listed,time.time(),time.time(),False)
        if reason:raise ValueError('catalog_'+reason.lower())
    for observation in range(3):
        # REST list inventories need not include runtime. Query the bound own-Pod
        # detail, rather than repeatedly asking the same list for absent fields.
        pod=listed if observation==0 and listed is not None and listed.get('runtime')is not None else catalog_read_retry(lambda:catalog_pod_record(rest(args.key_file,'GET','/v2/pods/'+state['podId'])),folder)
        if pod['id']!=state['podId']:raise ValueError('catalog_owned_identity_changed')
        if state.get('runName')is not None and pod.get('name')!=state['runName']:raise ValueError('catalog_owned_name_changed')
        reason=guard_stop_reason(state,pod,time.time(),time.time(),False)
        if reason:
            catalog_attempt_event(folder,'PROVIDER_STATE_REJECTED',reason=reason,podId=pod['id'],desiredStatus=pod.get('desiredStatus'),costPerHr=pod.get('costPerHr'))
            raise ValueError('catalog_'+reason.lower())
        if pod.get('runtime')is not None:break
        catalog_attempt_event(folder,'PROVIDER_RUNTIME_RECHECK',podPresent=True,observation=observation+1)
        if observation==2:raise ValueError('catalog_owned_runtime_unavailable_after_rechecks')
        time.sleep(5)
    known=set(state['preexistingPodIds'])|{state['podId']}
    if any(p['id']not in known or p['id']!=state['podId'] and (p['desiredStatus']!='EXITED' or p['runtime']is not None or p['volumeInGb']!=0)for p in account['pods']) or (account.get('networkVolumes')or account.get('globalVolumes')):
        raise ValueError('catalog_unexpected_billable_resource')
    debit=max(0,state['initialBalanceUsd']-billing['balanceAmount'])
    bound=state.get('priorCostUsd',0)+max(0,time.time()-state['started'])*state['allInHourlyRateUsd']/3600
    spent=max(debit,bound)
    if spent>=45 or time.time()>=state['deadline']:raise ValueError('catalog_cost_budget_reached')
    save(folder,state['phase'],observedDebitUsd=debit,conservativeAccruedUsd=bound,remainingToHardCeilingUsd=50-spent)
    return state


def catalog_startup_script(manifest,wheel_sha=None,wheel_name=None,resume=False):
    script='''#!/bin/bash
set -euo pipefail
cd /workspace/backyrd-product-training
export PATH=/workspace/axolotl-venv/bin:$PATH
export HF_HOME=/workspace/backyrd-product-training/hf-cache
export HF_HUB_DISABLE_TELEMETRY=1 TOKENIZERS_PARALLELISM=false AXOLOTL_DO_NOT_TRACK=1 DO_NOT_TRACK=1 PYTHONDONTWRITEBYTECODE=1
PY=/workspace/axolotl-venv/bin/python
exec 9>/workspace/GPU_JOB_LOCK
flock -n 9
if ! "$PY" -c "import importlib.metadata;assert importlib.metadata.version('llguidance')=='1.9.1'"; then
 WHEEL_INSTALL
fi
"$PY" job/nuknuk-gpu.py product-prepare --bundle job
mkdir setup-native
cp job/native-tokenization.json setup-native/
"$PY" -c "import importlib.metadata as m,json,pathlib;pathlib.Path('runtime.json').write_text(json.dumps({n:m.version(n)for n in ['torch','transformers','peft','axolotl','tokenizers','llguidance']}))"
"$PY" job/nuknuk-gpu.py product-smoke --bundle job --output framework-smoke --execution-approval execution-approval.json
"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter job/seed --adapter-sha256 PARENT --output parent-development --execution-approval execution-approval.json
"$PY" job/nuknuk-gpu.py product-train --bundle job --output training-receipts --execution-approval execution-approval.json
CANDIDATE=$("$PY" -c "import json;print(json.load(open('training-receipts/result.json'))['adapterSha256'])")
"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter output --adapter-sha256 "$CANDIDATE" --output candidate-development --execution-approval execution-approval.json
touch COMPLETE
'''.replace('PARENT',manifest['parent']['hfAdapterSha256'])

    if resume:script=script.replace('--output parent-development --execution-approval','--output parent-development --resume parent-resume.json --execution-approval')
    if wheel_sha is None or wheel_name is None:
        return script.replace(' WHEEL_INSTALL',' exit 78 # Missing immutable runtime artifact')
    if not re.fullmatch('[a-f0-9]{64}',wheel_sha) or not re.fullmatch(r'[A-Za-z0-9_.-]+\.whl',wheel_name):raise ValueError('catalog_runtime_wheel_identity_invalid')
    verification=' "$PY" -c '+shlex.quote("import pathlib,hashlib;assert hashlib.sha256(pathlib.Path("+repr(wheel_name)+").read_bytes()).hexdigest()=="+repr(wheel_sha))
    install=' /root/.local/bin/uv pip install --python "$PY" --no-deps --no-index '+shlex.quote(wheel_name)
    return script.replace(' WHEEL_INSTALL',verification+'\n'+install)


def catalog_evaluation_startup_script(manifest,wheel_sha,wheel_name):
    script=catalog_startup_script(manifest,wheel_sha,wheel_name,True)
    lines=[line for line in script.splitlines()if ' product-train --bundle 'not in line]
    script='\n'.join(lines)+'\n'
    script=script.replace('--output candidate-development --execution-approval','--output candidate-development --resume candidate-resume.json --execution-approval')
    if ' product-train 'in script or '--resume parent-resume.json'not in script or '--resume candidate-resume.json'not in script:raise ValueError('catalog_evaluation_only_script_invalid')
    return script


def catalog_paired_startup_script(manifest,wheel_sha,wheel_name,common=False):
    # Reuse preparation/framework gates; replace all DEV/train commands explicitly.
    script=catalog_startup_script(manifest,wheel_sha,wheel_name)
    lines=[line for line in script.splitlines() if ' product-train ' not in line and ' product-evaluate ' not in line and not line.startswith('CANDIDATE=') and line!='touch COMPLETE']
    if common:lines.append('"$PY" common-base-runtime.py --bundle job --approval execution-approval.json --spec common-base-spec.json')
    for adapter,sha,output in [('job/seed',manifest['parent']['hfAdapterSha256'],'parent-development'),('output','CANDIDATE','candidate-development')]:
        lines.append('"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter '+adapter+' --adapter-sha256 '+sha+' --output '+output+' --split RECALL_TRANSFER --requests paired-diagnostic.json --execution-approval execution-approval.json')
    lines.append('touch COMPLETE')
    return '\n'.join(lines)+'\n'


def catalog_candidate_payload(args,manifest,authority):
    source=getattr(args,'candidate_source',None);result_path=getattr(args,'candidate_result',None)
    if source is None or result_path is None:raise ValueError('catalog_completed_candidate_inputs_required')
    result_bytes=result_path.read_bytes();result=json.loads(result_bytes);adapter=source/'adapter_model.safetensors';config=source/'adapter_config.json'
    if (digest(result_bytes)!=authority.get('completedTrainingResultSha256')or digest(adapter.read_bytes())!=authority.get('evaluationCandidateSha256')or digest(config.read_bytes())!=authority.get('evaluationCandidateConfigSha256')
        or result.get('sourceManifestSha256')!=authority.get('originalTrainingBundleManifestSha256')or result.get('status')!='TRAINED_REQUIRES_COMPARISON'or result.get('datasetHash')!=manifest['datasetHash']or result.get('parentAdapterSha256')!=manifest['parent']['hfAdapterSha256']or result.get('model')!=manifest['parent']['trainingBase']
        or result.get('adapterSha256')!=authority.get('evaluationCandidateSha256')or result.get('trainingRows')!=manifest['recipe']['trainingRows']or result.get('completedOptimizerUpdates')!=manifest['recipe']['optimizerUpdates']or result.get('epochs')!=1):raise ValueError('catalog_completed_candidate_lineage_invalid')
    identity_path=Path(authority['frozenCandidateIdentityFile']);identity_raw=identity_path.read_bytes();identity=json.loads(identity_raw)
    if digest(identity_raw)!=authority.get('frozenCandidateIdentitySha256')or identity.get('candidateAdapterSha256')!=result['adapterSha256']or identity.get('selectionPolicy')!='ONE_PREREGISTERED_FINAL_CHECKPOINT'or identity.get('testUsedForSelection')is not False:raise ValueError('catalog_final_candidate_identity_not_bound')
    cfg=json.loads(config.read_text())
    if cfg.get('r')!=16 or cfg.get('lora_alpha')!=32 or cfg.get('lora_dropout')!=0 or sorted(cfg.get('target_modules',[]))!=manifest['parent']['targetModules']or cfg.get('use_dora')or cfg.get('use_rslora'):raise ValueError('catalog_candidate_architecture_changed')
    value=io.BytesIO()
    with tarfile.open(fileobj=value,mode='w:gz')as archive:
        for name,raw in [('output/adapter_model.safetensors',adapter.read_bytes()),('output/adapter_config.json',config.read_bytes()),('training-receipts/result.json',result_bytes)]:
            item=tarfile.TarInfo(name);item.size=len(raw);item.mode=0o600;archive.addfile(item,io.BytesIO(raw))
    return value.getvalue()


def catalog_launch(ssh,script,stage):
    # No wall-clock timeout wrapper. Only the cost watchdog can expire this job.
    ssh_call(ssh,'cat > '+REMOTE+'/'+stage+'.sh',30,script.encode())
    launch="import subprocess,pathlib;root=pathlib.Path("+repr(REMOTE)+");log=(root/"+repr(stage+'.log')+").open('xb');p=subprocess.Popen(['bash','-c',"+repr('bash '+stage+'.sh; echo $? > '+stage+'-EXIT')+"],cwd=root,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True);print(p.pid)"
    return int(ssh_call(ssh,PY+' -c '+shlex.quote(launch),30))


def catalog_monitor(args,folder,ssh,stage):
    counter=0
    while True:
        catalog_cost_check(args,folder);counter+=1
        code="import pathlib,json;root=pathlib.Path("+repr(REMOTE)+");p=root/"+repr(stage+'-EXIT')+";print(json.dumps({'exit':p.read_text()if p.exists()else None}))"
        status=json.loads(catalog_read_retry(lambda:ssh_call(ssh,PY+' -c '+shlex.quote(code),25),folder))
        if counter%4==1 or status['exit']is not None:
            target=catalog_read_retry(lambda:sync(ssh,folder,stage+'-'+str(counter).zfill(5)),folder);save(folder,stage.upper(),latestResults=str(target),lastSuccessfulSyncEpoch=time.time())
        if status['exit']is not None:
            if status['exit'].strip()!='0':raise ValueError('catalog_remote_'+stage+'_failed')
            return target
        time.sleep(30)


def catalog_upload_json(ssh,name,path):
    # Only caller-selected, hash-bound nonsecret JSON is transferred.
    if '/'in name or not name.endswith('.json'):raise ValueError('catalog_upload_name_invalid')
    ssh_call(ssh,'cat > '+REMOTE+'/'+name,40,path.read_bytes())


def catalog_compare(args,folder,target,split,selection=None):
    parent='parent-development'if split=='DEV'else'parent-test';candidate='candidate-development'if split=='DEV'else'candidate-test'
    output=folder/(split.lower()+'-comparison.json')
    scorer='correction-evaluation.mjs' if json.loads((args.catalog_package/'manifest.json').read_text()).get('catalogVariant')=='understanding-correction-v1' else 'beta-evaluation.mjs'
    command=['node',str(Path(__file__).with_name('nuknuk-curriculum')/scorer),'paired',str(args.catalog_package),str(args.bundle),str(target/parent/'result.json'),str(target/candidate/'result.json'),str(output)]
    if selection:command.append(str(selection))
    subprocess.run(command,cwd=Path(__file__).resolve().parents[2],check=True)
    return json.loads(output.read_text())


def catalog_run(args,folder):
    if any(getattr(args,key,None)is None for key in ['bundle','catalog_package','execution_authorization','private_key','public_key','storage_tariff','llguidance_wheel']):raise ValueError('catalog_explicit_run_inputs_required')
    if (folder/'state.json').exists() or (folder/'attempt-ledger.jsonl').exists():raise ValueError('catalog_operation_already_allocated_or_attempted')
    authority=catalog_authority(args)
    campaign_initial,campaign_prior=catalog_campaign_prior(authority)
    storage_rate,storage_receipt=catalog_storage_rate(args.storage_tariff)
    if args.llguidance_wheel is None or digest(args.llguidance_wheel.read_bytes())!=authority.get('llguidanceWheelSha256') or not re.fullmatch(r'[A-Za-z0-9_.-]+\.whl',args.llguidance_wheel.name):raise ValueError('catalog_hash_bound_runtime_wheel_required')
    spec=importlib.util.spec_from_file_location('bound_gpu',args.bundle/'nuknuk-gpu.py');gpu=importlib.util.module_from_spec(spec);spec.loader.exec_module(gpu)
    manifest=gpu.verify_product_gpu_bundle(args.bundle)
    if manifest.get('limitPolicy')!='COST_ONLY_50_USD':raise ValueError('catalog_cost_only_policy_required')
    source=json.loads((args.catalog_package/'manifest.json').read_text())
    if manifest['sourceManifestSha256']!=digest((args.catalog_package/'manifest.json').read_bytes()) or source['catalogHash']!=manifest['datasetHash']:
        raise ValueError('catalog_source_changed')
    test=args.catalog_package/'test-inference-inputs.json'
    if digest(test.read_bytes())!=manifest['testRequestPacketSha256']:raise ValueError('catalog_local_test_packet_changed')
    resume_path=getattr(args,'resume_parent',None)
    if resume_path is not None:
        if digest(resume_path.read_bytes())!=authority.get('parentResumeSha256'):raise ValueError('catalog_resume_not_authorized')
        resume_value=json.loads(resume_path.read_text())
        if authority.get('parentResumeCaseIdsSha256')!=resume_value['binding'].get('caseIdsSha256')or authority.get('parentResumeCaseCount')!=resume_value['binding'].get('caseCount')or authority.get('parentResumeFailedFirstAttemptCount')!=resume_value['binding'].get('failedFirstAttemptCount'):raise ValueError('catalog_resume_roster_not_authorized')
        packet=json.loads((args.bundle/'development-requests.json').read_text())
        gpu.catalog_resume_records(resume_path,manifest,args.bundle/'development-requests.json',packet['cases'],manifest['parent']['hfAdapterSha256'])
    diagnostic=getattr(args,'paired_diagnostic',None)
    evaluation_only=bool(getattr(args,'evaluate_only',False));candidate_payload=None
    if diagnostic:
        gpu.validate_paired_diagnostic(diagnostic,authority,manifest,authority['evaluationCandidateSha256'])
        if resume_path is not None or getattr(args,'resume_candidate',None)is not None:raise ValueError('catalog_paired_diagnostic_no_resume')
    if evaluation_only:
        if not diagnostic and (resume_path is None or getattr(args,'resume_candidate',None)is None):raise ValueError('catalog_evaluation_both_resume_receipts_required')
        candidate_payload=catalog_candidate_payload(args,manifest,authority)
        if not diagnostic:
            candidate_resume=args.resume_candidate
            if digest(candidate_resume.read_bytes())!=authority.get('candidateResumeSha256'):raise ValueError('catalog_candidate_resume_not_authorized')
            candidate_value=json.loads(candidate_resume.read_text())
            if candidate_value.get('sourceComponent')!='candidate-development':raise ValueError('catalog_candidate_resume_component_required')
            packet=json.loads((args.bundle/'development-requests.json').read_text())
            gpu.catalog_resume_records(candidate_resume,manifest,args.bundle/'development-requests.json',packet['cases'],authority['evaluationCandidateSha256'])
    common=getattr(args,'common_base_pilot',None)
    payload=package(args.bundle,manifest)
    initial,account=catalog_account(args);catalog_validate_idle(initial,account,50-campaign_prior)
    if campaign_initial is not None:
        initial={**initial,'balanceAmount':campaign_initial}
    account_meta=rest(args.key_file,'GET','/v2/account')
    if not isinstance(account_meta.get('id'),str):raise ValueError('catalog_account_identity_unavailable')
    if authority.get('campaignAccountId') is not None and authority['campaignAccountId']!=account_meta['id']:raise ValueError('catalog_campaign_account_changed')
    baseline_ids=[p['id']for p in account['pods']]
    # Capacity rejections may be retried only after proving no Pod was created.
    # A started/ambiguous paid job is never automatically retried.
    allocated=False;ssh=None;failure=None
    while not allocated:
        response=rest(args.key_file,'GET','/v2/catalog/gpus?include=AVAILABILITY&product=POD&cloud=SECURE&count=1');rows=response if isinstance(response,list)else response['gpus'];choices=catalog_candidates(rows)
        if authority.get('allowedGpuIds'):choices=[q for q in choices if q['id']in authority['allowedGpuIds']]
        if not choices:
            print(json.dumps({'phase':'WAITING_FOR_H100_CAPACITY','billablePodCreated':False}),flush=True);time.sleep(30);continue
        billing,account=catalog_account(args);catalog_validate_idle(billing,account,50-campaign_prior)
        if resume_path is not None:
            resume_gpu=json.loads(resume_path.read_text())['gpuName']
            choices=[q for q in choices if q['id']==resume_gpu]
            if not choices:
                print(json.dumps({'phase':'WAITING_FOR_RESUME_COMPATIBLE_H100','billablePodCreated':False}),flush=True);time.sleep(30);continue
        quote=choices[0];compute=float(quote['price']['secure']);cap=compute+.03;rate=cap+storage_rate
        prior=max(campaign_prior,initial['balanceAmount']-billing['balanceAmount'],0);started=time.time();deadline=catalog_budget(started,prior,rate);name='backyrd-catalog-'+uuid.uuid4().hex[:16]
        save(folder,'PREPARED',limitPolicy='COST_ONLY_50_USD',runName=name,started=started,deadline=deadline,initialBalanceUsd=initial['balanceAmount'],balanceAtAllocationUsd=billing['balanceAmount'],campaignId=authority.get('campaignId'),priorCostUsd=prior,allInHourlyRateUsd=rate,storageHourlyUsd=storage_rate,storageTariffSha256=digest(args.storage_tariff.read_bytes()),computeRateCap=cap,gpu=quote['id'],accountId=account_meta['id'],preexistingPodIds=baseline_ids,podId=None,bundleHash=digest((args.bundle/'product-gpu-manifest.json').read_bytes()),resourcesRemoved=False,evaluationOnly=evaluation_only)
        (folder/'quote.json').write_text(json.dumps({'gpu':quote,'containerDiskGb':200,'persistentVolumeGb':0,'allInHourlyRateUsd':rate,'storageHourlyUsd':storage_rate,'storageTariff':storage_receipt,'costCeilingUsd':50,'reserveUsd':5,'priorCostUsd':prior,'campaignId':authority.get('campaignId'),'campaignInitialBalanceUsd':initial['balanceAmount'],'costDerivedDeadline':deadline,'noIndependentTimeLimit':True,'providerPolicy':'SECURE_ON_DEMAND_NO_REQUESTED_EXPIRY','authorization':authority},indent=2)+'\n')
        command="python3 -u -c \"import os,base64;exec(base64.b64decode(os.environ['BACKYRD_GUARD']))\" > /tmp/backyrd-guard.log 2>&1 & exec sleep infinity"
        request={'name':name,'cloud':'SECURE','gpu':{'id':quote['id'],'count':1,'minRamPerGpu':96,'minVcpuCountPerGpu':8},'image':manifest['image'],'disk':200,'mounts':{},'startSsh':True,'ports':['22/tcp'],'cmd':['/bin/bash','-lc',command],'env':{'PUBLIC_KEY':args.public_key.read_text().strip(),'JUPYTER_DISABLE':'1','BACKYRD_GUARD':base64.b64encode(NATIVE_GUARD.encode()).decode(),'BACKYRD_DEADLINE':str(deadline),'BACKYRD_COMPUTE_CAP':str(cap),'BACKYRD_STOP_LEAD_SECONDS':'0','BACKYRD_PROVIDER_API':'REST_V2'}}
        guard_process=None;diagnostic_process=None;rate_sync=None;creation_requested=False
        try:
            with (folder/('guard-'+name+'.log')).open('x')as log:guard_process=subprocess.Popen([sys.executable,'-B',str(Path(__file__).resolve()),'guard','--operation',str(folder),'--key-file',str(args.key_file)],stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
            for _ in range(30):
                if (folder/'guard.ready').exists():break
                if guard_process.poll()is not None:raise ValueError('catalog_local_guard_failed')
                time.sleep(.1)
            if not (folder/'guard.ready').exists():raise ValueError('catalog_local_guard_not_ready')
            save(folder,'CREATING')
            try:
                catalog_attempt_event(folder,'CREATE_INTENT',runName=name,accountId=account_meta['id'],bundleSha256=digest((args.bundle/'product-gpu-manifest.json').read_bytes()))
                creation_requested=True
                result=rest(args.key_file,'POST','/v2/pods',request);pod=result.get('pod',result);pid=pod['id']
            except urllib.error.HTTPError:
                # A POST error is not proof that no delayed Pod was created.
                # Keep the intent and guard; never automatically repeat POST.
                raise
            if not isinstance(pid,str) or not re.fullmatch('[a-z0-9]{8,30}',pid):raise ValueError('catalog_provider_pod_id_invalid')
            allocated=True
            catalog_attempt_event(folder,'POD_ACKNOWLEDGED',runName=name,podId=pid)
            save(folder,'ALLOCATED',podId=pid)
            while True:
                save(folder,'WAITING_FOR_SSH')
                if time.time()>=deadline:raise ValueError('catalog_cost_budget_reached_during_startup')
                state=owned(folder,args.key_file)
                if state is None or not 0<float(state['costPerHr'])<=cap:raise ValueError('catalog_assigned_tariff_exceeded')
                detail=rest(args.key_file,'GET','/v2/pods/'+pid)
                if detail.get('image')!=manifest['image'] or detail.get('disk')!=200 or detail.get('mounts') not in ({},None) or detail.get('locked') is True:
                    raise ValueError('catalog_assigned_image_storage_or_stop_policy_changed')
                for key in ['expiresAt','maxRuntimeSeconds','leaseExpiresAt']:
                    if detail.get(key)not in (None,0):raise ValueError('catalog_unexpected_provider_runtime_limit')
                record=catalog_pod_record(detail)
                if not record or record['volumeInGb']!=0 or record['containerDiskInGb']!=200 or record['desiredStatus']=='EXITED':raise ValueError('catalog_assigned_resource_not_safe')
                ports=[p for p in (record.get('runtime')or{}).get('ports',[])if p['isIpPublic']and p['privatePort']==22 and p['type']=='tcp']
                if len(ports)==1:
                    import ipaddress
                    port=ports[0];host=str(ipaddress.ip_address(port['ip']));ssh=['ssh','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile='+str(folder/'known_hosts'),'-i',str(args.private_key),'-p',str(int(port['publicPort'])),'root@'+host]
                    try:
                        ready=json.loads(ssh_call(ssh,'if test -f /tmp/backyrd-guard.failed; then cat /tmp/backyrd-guard.failed; else cat /tmp/backyrd-guard.ready; fi',15))
                        if ready.get('podId')==pid and ready.get('failedReason'):raise ValueError('catalog_native_guard_failed_before_start')
                        if ready['podId']==pid and ready['deadline']==deadline and 0<=time.time()-ready['heartbeat']<45:break
                    except (SSHTransportError,subprocess.TimeoutExpired,RuntimeError,json.JSONDecodeError):pass
                time.sleep(10)
            rate_sync=CatalogRateSync(args,ssh)
            with (folder/'native-guard-stream.jsonl').open('ab',buffering=0)as diagnostics, (folder/'native-guard-stream-stderr.log').open('ab',buffering=0)as errors:
                diagnostic_process=subprocess.Popen([*ssh,'tail -n +1 -F /tmp/backyrd-guard.log'],stdin=subprocess.DEVNULL,stdout=diagnostics,stderr=errors,start_new_session=True)
            approval={'executionAuthorized':True,'bundleManifestSha256':digest((args.bundle/'product-gpu-manifest.json').read_bytes()),'parentAdapterSha256':manifest['parent']['hfAdapterSha256'],'autoPay':False,'ownedPods':1,'totalCeilingUsd':50,'reserveUsd':5,'startedEpoch':started,'deadlineEpoch':deadline,'observedSpentUsd':prior,'allInHourlyRateUsd':rate,'storageAllowanceUsd':0,'watchdogHeartbeatPath':'/tmp/backyrd-guard.ready','podId':pid,'accountId':account_meta['id'],'campaignId':authority.get('campaignId'),'campaignInitialBalanceUsd':initial['balanceAmount'],'campaignPriorCostUsd':prior,'priorReceiptHashes':[r['stateSha256']for r in authority.get('priorAttempts',[])],'storageHourlyUsd':storage_rate,'storageTariffSha256':digest(args.storage_tariff.read_bytes()),'limitPolicy':'COST_ONLY_50_USD','launchedImage':detail['image'],'providerRuntimeLimit':None}
            if resume_path is not None:approval['parentResumeSha256']=authority['parentResumeSha256']
            if evaluation_only:approval.update(evaluationOnly=True,evaluationCandidateSha256=authority['evaluationCandidateSha256'])
            if diagnostic:approval.update(pairedDiagnosticSha256=authority['pairedDiagnosticSha256'])
            elif evaluation_only:approval.update(candidateResumeSha256=authority['candidateResumeSha256'])
            if common:approval.update(commonBasePilotSha256=authority['commonBasePilotSha256'])
            ap=folder/'execution-approval.json';ap.write_text(json.dumps(approval,indent=2)+'\n');ap.chmod(0o600)
            ssh_call(ssh,'mkdir -p '+REMOTE,20);catalog_upload_json(ssh,'execution-approval.json',ap)
            ssh_call(ssh,'cat > '+REMOTE+'/input.tgz',90,payload)
            unpack="import hashlib,tarfile,pathlib;p=pathlib.Path("+repr(REMOTE+'/input.tgz')+");assert hashlib.sha256(p.read_bytes()).hexdigest()=="+repr(digest(payload))+";tarfile.open(p).extractall("+repr(REMOTE)+",filter='data')"
            ssh_call(ssh,PY+' -c '+shlex.quote(unpack),45)
            ssh_call(ssh,'cat > '+REMOTE+'/'+args.llguidance_wheel.name,60,args.llguidance_wheel.read_bytes())
            if resume_path is not None:catalog_upload_json(ssh,'parent-resume.json',resume_path)
            if evaluation_only:
                if diagnostic:catalog_upload_json(ssh,'paired-diagnostic.json',diagnostic)
                else:catalog_upload_json(ssh,'candidate-resume.json',args.resume_candidate)
                ssh_call(ssh,'cat > '+REMOTE+'/secured-candidate.tgz',90,candidate_payload)
                unpack_candidate="import hashlib,tarfile,pathlib;p=pathlib.Path("+repr(REMOTE+'/secured-candidate.tgz')+");assert hashlib.sha256(p.read_bytes()).hexdigest()=="+repr(digest(candidate_payload))+";tarfile.open(p).extractall("+repr(REMOTE)+",filter='data')"
                ssh_call(ssh,PY+' -c '+shlex.quote(unpack_candidate),45)
            if common:
                catalog_upload_json(ssh,'common-base-spec.json',common)
                for local,remote in [('nuknuk-common-base.py','common-base.py'),('nuknuk-common-base-runtime.py','common-base-runtime.py')]:ssh_call(ssh,'cat > '+REMOTE+'/'+remote,45,Path(__file__).with_name(local).read_bytes())
            save(folder,'DEVELOPMENT',providerRequestedImageVerified=True,resolvedRuntimeImageDigestVerified=False,providerRuntimeExpiryConfigured=False)
            startup=catalog_evaluation_startup_script(manifest,authority['llguidanceWheelSha256'],args.llguidance_wheel.name)if evaluation_only else catalog_startup_script(manifest,authority['llguidanceWheelSha256'],args.llguidance_wheel.name,resume_path is not None)
            if diagnostic:startup=catalog_paired_startup_script(manifest,authority['llguidanceWheelSha256'],args.llguidance_wheel.name,bool(common)).replace('CANDIDATE',authority['evaluationCandidateSha256'])
            process_id=catalog_launch(ssh,startup,'development');save(folder,'DEVELOPMENT',remoteProcessId=process_id)
            target=catalog_monitor(args,folder,ssh,'development')
            trained=json.loads((target/'training-receipts/result.json').read_text());adapter=target/'output/adapter_model.safetensors'
            if trained.get('datasetHash')!=manifest['datasetHash'] or trained.get('completedOptimizerUpdates')!=manifest['recipe']['optimizerUpdates'] or trained.get('trainingRows')!=manifest['recipe']['trainingRows'] or digest(adapter.read_bytes())!=trained.get('adapterSha256'):
                raise ValueError('catalog_completed_candidate_not_bound')
            if evaluation_only and (digest((target/'training-receipts/result.json').read_bytes())!=authority['completedTrainingResultSha256']or trained['adapterSha256']!=authority['evaluationCandidateSha256']):raise ValueError('catalog_evaluation_candidate_changed_after_upload')
            save(folder,'TRAINED_SECURED',candidateSha256=trained['adapterSha256'],results=str(target))
            if diagnostic:
                for component,sha in [('parent-development',manifest['parent']['hfAdapterSha256']),('candidate-development',authority['evaluationCandidateSha256'])]:
                    result=json.loads((target/component/'result.json').read_text())
                    if result.get('split')!='RECALL_TRANSFER' or result.get('caseCount')!=7 or result.get('adapterSha256')!=sha or result.get('requestPacketSha256')!=authority['pairedDiagnosticSha256'] or result.get('reusedCases')!=0:raise ValueError('catalog_paired_results_not_bound')
                save(folder,'PAIRED_DIAGNOSTIC_SECURED',results=str(target),newTraining=False,testExecuted=False,diagnosticCalls=14)
                break
            comparison=catalog_compare(args,folder,target,'DEV')
            if comparison['comparison']['passed'] or (source.get('catalogVariant')=='understanding-correction-v1' and comparison['comparison'].get('testExecutionPermitted') is True):
                frozen=folder/'dev-comparison.json.selection.json';catalog_upload_json(ssh,'frozen-selection.json',frozen);catalog_upload_json(ssh,'test-inference-inputs.json',test)
                test_script='''#!/bin/bash
set -euo pipefail
cd /workspace/backyrd-product-training
export PATH=/workspace/axolotl-venv/bin:$PATH HF_HOME=/workspace/backyrd-product-training/hf-cache PYTHONDONTWRITEBYTECODE=1 TOKENIZERS_PARALLELISM=false HF_HUB_DISABLE_TELEMETRY=1
PY=/workspace/axolotl-venv/bin/python
"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter job/seed --adapter-sha256 PARENT --output parent-test --split TEST --requests test-inference-inputs.json --selection-receipt frozen-selection.json --execution-approval execution-approval.json
"$PY" job/nuknuk-gpu.py product-evaluate --bundle job --adapter output --adapter-sha256 CANDIDATE --output candidate-test --split TEST --requests test-inference-inputs.json --selection-receipt frozen-selection.json --execution-approval execution-approval.json
touch COMPLETE
'''.replace('PARENT',manifest['parent']['hfAdapterSha256']).replace('CANDIDATE',trained['adapterSha256'])
                save(folder,'TEST');catalog_launch(ssh,test_script,'test');target=catalog_monitor(args,folder,ssh,'test');catalog_compare(args,folder,target,'TEST',frozen);save(folder,'TEST_SECURED',results=str(target),testExecuted=True)
            else:save(folder,'DEV_REVIEW_REQUIRED',testExecuted=False,reason='Frozen selection gates failed; TEST not consumed.')
            break
        except BaseException as error:
            failure=type(error).__name__+':'+str(error);save(folder,'FAILED',failure=failure)
            # Best-effort final evidence capture cannot prevent or delay budget cleanup indefinitely.
            if ssh is not None:
                try:
                    secured=sync(ssh,folder,'failure-'+str(int(time.time())))
                    save(folder,'FAILED',failure=failure,latestResults=str(secured))
                except Exception as sync_error:catalog_attempt_event(folder,'FAILURE_SYNC_UNAVAILABLE',errorType=type(sync_error).__name__)
            # Includes lost-create-response reconciliation: no second allocation.
            raise
        finally:
            if rate_sync is not None:rate_sync.close()
            if allocated or failure:
                if creation_requested and not allocated:
                    discovered=None
                    for reconciliation in range(6):
                        discovered=owned(folder,args.key_file)
                        if discovered is not None:break
                        time.sleep(5)
                    if discovered is None:
                        save(folder,'ALLOCATION_UNCONFIRMED',failure=failure,stopWhenDiscovered=True,resourcesRemoved=False)
                        # Retain independent discovery/stop guard; never issue a second create.
                        raise RuntimeError('catalog_creation_unconfirmed_guard_retained_no_retry')
                    allocated=True;save(folder,'LATE_ALLOCATION_DISCOVERED',podId=discovered['id']);catalog_attempt_event(folder,'POD_DISCOVERED',runName=name,podId=discovered['id'])
                try:
                    catalog_cleanup(args,folder)
                    if owned(folder,args.key_file)is not None:raise ValueError('catalog_owned_resource_remains')
                    final_billing=rest(args.key_file,'GET','/v2/billing/balance');debit=max(0,initial['balanceAmount']-final_billing['balanceAmount'])
                    save(folder,'REMOVED',resourcesRemoved=True,finalObservedDebitUsd=debit,observedAttemptDebitUsd=max(0,billing['balanceAmount']-final_billing['balanceAmount']),finalBalanceUsd=final_billing['balanceAmount'],failure=failure)
                finally:
                    final_state=json.loads((folder/'state.json').read_text())
                    if diagnostic_process is not None and diagnostic_process.poll()is None:diagnostic_process.terminate()
                    if final_state.get('resourcesRemoved') is True and guard_process and guard_process.poll()is None:guard_process.terminate()
    return json.loads((folder/'state.json').read_text())


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('command',choices=['run','guard','speed','dense-training'])
    for name in ['operation','key-file','bundle','quote','quote-admission','private-key','public-key']:parser.add_argument('--'+name,type=Path,required=name in ['operation','key-file'])
    parser.add_argument('--catalog-package',type=Path)
    parser.add_argument('--resume-parent',type=Path)
    parser.add_argument('--evaluate-only',action='store_true')
    parser.add_argument('--paired-diagnostic',type=Path)
    parser.add_argument('--common-base-pilot',type=Path)
    parser.add_argument('--candidate-source',type=Path)
    parser.add_argument('--candidate-result',type=Path)
    parser.add_argument('--resume-candidate',type=Path)
    parser.add_argument('--execution-authorization',type=Path)
    parser.add_argument('--storage-tariff',type=Path)
    parser.add_argument('--llguidance-wheel',type=Path)
    parser.add_argument('--speed-plan',type=Path)
    args=parser.parse_args()
    if args.command=='guard':guard(args)
    elif args.command in ['speed','dense-training']:
        if any(v is None for v in [args.speed_plan,args.private_key,args.public_key]):parser.error('speed plan and SSH identity required')
        spec=importlib.util.spec_from_file_location('cloud_speed',Path(__file__).with_name('nuknuk-cloud-speed.py'));speed=importlib.util.module_from_spec(spec);spec.loader.exec_module(speed)
        print(json.dumps(speed.run(args,sys.modules[__name__],training=args.command=='dense-training')))
    else:
        if any(getattr(args,n)is None for n in (['bundle','catalog_package','execution_authorization','private_key','public_key','storage_tariff','llguidance_wheel']if args.catalog_package else ['bundle','quote','quote_admission','private_key','public_key'])):parser.error('explicit bundle, quote and SSH identity required')
        run(args)
