"""One-model candidate test with independent timed restoration of the existing R10 LaunchAgent."""
from pathlib import Path
import argparse,hashlib,json,os,shutil,signal,subprocess,sys,time,urllib.request,urllib.error
PLIST=Path('/Users/philippjohanna/Library/LaunchAgents/com.backyrd.nuknuk-personal.plist')
LIVE=Path('/Users/philippjohanna/dev/backyrd/.local/operations/nuknuk-live/bac6fd67a050f0fa03f984f54140bc81cc43c8a9')
PYTHON=Path('/Users/philippjohanna/dev/backyrd/.worktrees/nuknuk-local/.local/nuknuk/venv/bin/python')
R10='8ce019ee73a672fb138b147601fbf4cc481132963cc18527a449978e4fd9a53f'
R13_ADAPTER='90ac651c1a59bfbca6211cb75d027c22f2f8565bc493273a6e887d708364b4cc'
DOMAIN=f'gui/{os.getuid()}';LABEL=DOMAIN+'/com.backyrd.nuknuk-personal'
def sha(path):
 with Path(path).open('rb')as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
read=lambda p:json.loads(Path(p).read_text())
def write(p,value):
 p=Path(p);temp=p.with_suffix(p.suffix+f'.tmp.{os.getpid()}');temp.write_text(json.dumps(value,indent=2)+'\n');temp.replace(p)
def health():
 try:
  with urllib.request.urlopen('http://127.0.0.1:8088/health',timeout=2)as r:return json.load(r)
 except Exception:return None

def prepare(root,operation,checkpoint,evaluation):
 if root.exists():raise ValueError('candidate_operation_already_exists')
 state=read(operation/'cloud-attempt/state.json');receipt=read(checkpoint/'receipt.json')
 if state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True or state.get('failure')is not None or receipt.get('step')!=128:raise ValueError('closed_selected_candidate_required')
 if sha(checkpoint/'adapters.safetensors')!=receipt['mlxAdapterSha256']:raise ValueError('candidate_adapter_changed')
 current=health()
 if not current or current.get('model')!='nuknuk-9b-r10'or current.get('adapterSha256')!=R10:raise ValueError('original_r10_not_ready')
 config=read(LIVE/'model-config.json')
 # Re-read the pinned base files only after the baseline benchmark has completed.
 baseline=read(evaluation/'r10-receipt.json')
 if baseline.get('completed')!=164 or baseline.get('adapterSha256')!=R10:raise ValueError('complete_matched_r10_baseline_required')
 deployment=read(LIVE/'deployment.json')
 for name,digest in deployment['modelBaseFiles'].items():
  if sha(Path(config['model'])/name)!=digest:raise ValueError('mac_base_changed')
 root.mkdir(mode=0o700);(root/'runtime').mkdir();adapter=root/'adapter';adapter.mkdir()
 shutil.copyfile(checkpoint/'adapters.safetensors',adapter/'adapters.safetensors');shutil.copyfile(checkpoint/'mlx-adapter-config.json',adapter/'adapter_config.json')
 source=Path(__file__).parent
 shutil.copyfile(source/'nuknuk-resource-guard.py',root/'runtime/nuknuk-resource-guard.py')
 http=(source/'nuknuk-http.py').read_text()
 for before,after in [("ALIAS = 'nuknuk-9b-r10'","ALIAS = 'nuknuk-9b-r11'"),(f"ADAPTER_HASH = '{R10}'",f"ADAPTER_HASH = '{receipt['mlxAdapterSha256']}'")]:
  if http.count(before)!=1:raise ValueError('candidate_http_source_unexpected')
  http=http.replace(before,after)
 if sha(adapter/'adapter_config.json')!='b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a':raise ValueError('candidate_lora_configuration_changed')
 (root/'runtime/nuknuk-http.py').write_text(http)
 requests=read(evaluation/'r11-requests.json');config.update(adapter=str(adapter),schema=requests[0]['body']['response_format']['json_schema']['schema'],additionalSchemas=[],warmup=read(operation/'candidate-warmup.json'))
 write(root/'model-config.json',config)
 write(root/'plan.json',{'kind':'R11_AUTHORIZED_MATCHED_MAC_TEST','candidateAdapterSha256':receipt['mlxAdapterSha256'],'originalAdapterSha256':R10,'originalPlistSha256':sha(PLIST),'configSha256':sha(root/'model-config.json'),'evaluation':str(evaluation),'requestsSha256':sha(evaluation/'r11-requests.json'),'casesSha256':sha(evaluation/'cases.json'),'sourceGuardSha256':sha(source/'nuknuk-resource-guard.py'),'runtimeHttpSha256':sha(root/'runtime/nuknuk-http.py'),'checkpoint':str(checkpoint),'maxOutageSeconds':2400,'evaluationBudgetSeconds':2100,'independentRestoreAtSeconds':2160,'python':str(PYTHON),'productionActivation':False})
 print(json.dumps({'phase':'MAC_TEST_PREPARED','cases':164,'maxPauseMinutes':40}),flush=True)

def prepare_repair(root,operation,evaluation,kind,authorization,checkpoint=None,cloud_state=None):
 if kind not in ('r10','r12','r13')or root.exists():raise ValueError('repair_operation_invalid')
 authority=read(authorization);windows=authority.get('macTestWindows',{})
 if windows.get('count')!=(1 if kind=='r13'else 2) or (kind=='r13'and windows.get('allowedKinds')!=['r13']) or windows.get('maximumSecondsEach')!=(3900 if kind=='r13'else 3600) or windows.get('maximumRequestsEach')!=292:raise ValueError('fresh_repair_window_authorization_required')
 current=health()
 if not current or current.get('model')!='nuknuk-9b-r10'or current.get('adapterSha256')!=R10:raise ValueError('original_r10_not_ready')
 config=read(LIVE/'model-config.json');deployment=read(LIVE/'deployment.json')
 for name,digest in deployment['modelBaseFiles'].items():
  if sha(Path(config['model'])/name)!=digest:raise ValueError('mac_base_changed')
 digest=R10
 if kind in ('r12','r13'):
  selected_state=cloud_state or operation/'cloud-attempt/state.json'
  state=read(selected_state);receipt=read(checkpoint/'receipt.json')
  if state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True or state.get('failure')is not None or state.get('optimizerUpdates')!=(268 if kind=='r13'else 174) or receipt.get('step')!=(268 if kind=='r13'else 174):raise ValueError('closed_selected_candidate_required')
  digest=receipt['mlxAdapterSha256']
  if sha(checkpoint/'adapters.safetensors')!=digest:raise ValueError('candidate_adapter_changed')
  for phase,count in [('dev',128),('test',164)]:
   baseline=read(evaluation/phase/'r10-receipt.json')
   if baseline.get('completed')!=count or baseline.get('adapterSha256')!=R10:raise ValueError('complete_matched_r10_baseline_required')
 root.mkdir(mode=0o700);(root/'runtime').mkdir();source=Path(__file__).parent
 for name in ['nuknuk-resource-guard.py','nuknuk-temporal-http-evaluate.py']:shutil.copyfile(source/name,root/'runtime'/name)
 http=(source/'nuknuk-http.py').read_text()
 for before,after in [("ALIAS = 'nuknuk-9b-r10'",f"ALIAS = 'nuknuk-9b-{kind}'"),(f"ADAPTER_HASH = '{R10}'",f"ADAPTER_HASH = '{digest}'")]:
  if http.count(before)!=1:raise ValueError('candidate_http_source_unexpected')
  http=http.replace(before,after)
 (root/'runtime/nuknuk-http.py').write_text(http)
 if kind in ('r12','r13'):
  adapter=root/'adapter';adapter.mkdir();shutil.copyfile(checkpoint/'adapters.safetensors',adapter/'adapters.safetensors');shutil.copyfile(checkpoint/'mlx-adapter-config.json',adapter/'adapter_config.json')
  if sha(adapter/'adapter_config.json')!='b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a':raise ValueError('candidate_lora_configuration_changed')
  config['adapter']=str(adapter)
  config['schema']=read(evaluation/('dev/'+kind+'-requests.json'))[0]['body']['response_format']['json_schema']['schema'];config['additionalSchemas']=[]
  warm=read(operation/'candidate-warmup.json');config['warmup']=warm
 else:
  config['additionalSchemas']=[read(evaluation/'dev/r10-requests.json')[0]['body']['response_format']['json_schema']['schema']]
 write(root/'model-config.json',config)
 blocks=[{'root':str(evaluation/phase),'kind':kind,'count':count}for phase,count in [('dev',128),('test',164)]]
 files=[PLIST,authorization,root/'model-config.json',root/'runtime/nuknuk-resource-guard.py',root/'runtime/nuknuk-http.py',root/'runtime/nuknuk-temporal-http-evaluate.py',source/'nuknuk-training-quality.mjs',source/'nuknuk-temporal-evaluate.mjs']
 for block in blocks:
  path=Path(block['root']);requests=read(path/(kind+'-requests.json'))
  if len(requests)!=block['count']:raise ValueError('repair_evaluation_inventory_changed')
  files.extend([path/(kind+'-requests.json'),path/'cases.json',path/'freeze.json'])
 if kind in ('r12','r13'):files.extend([root/'adapter/adapters.safetensors',root/'adapter/adapter_config.json',selected_state,checkpoint/'receipt.json'])
 write(root/'plan.json',{'kind':'R12_AUTHORIZED_MATCHED_MAC_TEST','testKind':kind,'candidateAdapterSha256':digest,'originalAdapterSha256':R10,'originalPlistSha256':sha(PLIST),'configSha256':sha(root/'model-config.json'),'evaluation':str(evaluation),'blocks':blocks,'boundFiles':{str(p):sha(p)for p in files},'maxOutageSeconds':3900 if kind=='r13'else 3600,'evaluationBudgetSeconds':3600 if kind=='r13'else 3300,'independentRestoreAtSeconds':3660 if kind=='r13'else 3360,'python':str(PYTHON),'productionActivation':False})
 print(json.dumps({'phase':'MAC_TEST_PREPARED','kind':kind,'cases':292,'maxPauseMinutes':65 if kind=='r13'else 60}),flush=True)

def validate_pause_budget(plan):
 if plan.get('kind')in('R14_AUTHORIZED_SWISS_COMPARISON','R15_AUTHORIZED_SWISS_COMPARISON'):
  kinds=('r14','r15')if plan['kind']=='R15_AUTHORIZED_SWISS_COMPARISON'else('r13','r14')
  if(plan.get('executionAuthorized')is not True or plan.get('productionActivation')is not False or plan.get('originalModelAlias')!='nuknuk-9b-r13'or plan.get('originalAdapterSha256')!=R13_ADAPTER
   or plan.get('maxOutageSeconds')!=3000 or plan.get('evaluationBudgetSeconds')!=2700 or plan.get('independentRestoreAtSeconds')!=2760
   or[(b.get('kind'),b.get('count'),b.get('modelAlias'))for b in plan.get('blocks',[])]!=[(k,116,'nuknuk-9b-swiss-compare-'+k)for k in kinds]):raise ValueError('unapproved_swiss_outage_budget')
  if any(sha(path)!=digest for path,digest in plan['boundFiles'].items()):raise ValueError('mac_frozen_input_changed')
  return
 if plan.get('kind')=='R13_AUTHORIZED_FRESH100_COMPARISON':
  if plan.get('maxOutageSeconds')!=3300 or plan.get('evaluationBudgetSeconds')!=3000 or plan.get('independentRestoreAtSeconds')!=3060 or [(b.get('kind'),b.get('count'),b.get('modelAlias'))for b in plan.get('blocks',[])]!=[('r10',100,'nuknuk-9b-compare100-r10'),('r13',100,'nuknuk-9b-compare100-r13')]or plan.get('devPrerequisiteWaivedForComparisonOnly')is not True or plan.get('productionActivation')is not False:raise ValueError('unapproved_fresh100_outage_budget')
  if any(sha(path)!=digest for path,digest in plan['boundFiles'].items()):raise ValueError('mac_frozen_input_changed')
 elif plan.get('kind')=='R12_AUTHORIZED_MATCHED_MAC_TEST':
  if plan.get('testKind')not in ('r10','r12','r13') or plan['maxOutageSeconds']!=(3900 if plan['testKind']=='r13'else 3600) or plan['evaluationBudgetSeconds']!=(3600 if plan['testKind']=='r13'else 3300) or plan['independentRestoreAtSeconds']!=(3660 if plan['testKind']=='r13'else 3360) or sum(b['count']for b in plan['blocks'])!=292:raise ValueError('unapproved_mac_outage_budget')
  if any(sha(path)!=digest for path,digest in plan['boundFiles'].items()):raise ValueError('mac_frozen_input_changed')
 elif plan['maxOutageSeconds']!=2400 or not 0<plan['evaluationBudgetSeconds']<=2100 or not plan['evaluationBudgetSeconds']<plan['independentRestoreAtSeconds']<=2160:raise ValueError('unapproved_mac_outage_budget')


def original_released(live=LIVE):
 if health():return False
 commands=subprocess.run(['/bin/ps','-axo','command='],capture_output=True,text=True,check=True).stdout
 return str(live/'runtime/nuknuk-resource-guard.py') not in commands

def stop_candidate(root):
 pidfile=root/'candidate.pid'
 if not pidfile.exists():return
 pid=int(pidfile.read_text());expected=[str(root/'runtime/nuknuk-resource-guard.py')]
 if (root/'plan.json').exists()and read(root/'plan.json').get('kind')=='R13_AUTHORIZED_FRESH100_COMPARISON':expected=[str(root/kind/'runtime/nuknuk-resource-guard.py')for kind in ('r10','r13')]
 if(root/'plan.json').exists()and read(root/'plan.json').get('kind')in('R14_AUTHORIZED_SWISS_COMPARISON','R15_AUTHORIZED_SWISS_COMPARISON'):expected=[str(root/block['kind']/'runtime/nuknuk-resource-guard.py')for block in read(root/'plan.json')['blocks']]
 command=subprocess.run(['/bin/ps','-p',str(pid),'-o','command='],capture_output=True,text=True).stdout
 if not any(path in command for path in expected):return
 os.kill(pid,signal.SIGTERM)
 for _ in range(60):
  if subprocess.run(['/bin/ps','-p',str(pid)],stdout=subprocess.DEVNULL).returncode:return
  time.sleep(.5)
 # Only the exact owned supervisor can be escalated; its independent watchdog owns child cleanup.
 command=subprocess.run(['/bin/ps','-p',str(pid),'-o','command='],capture_output=True,text=True).stdout
 if any(path in command for path in expected):os.kill(pid,signal.SIGKILL)

def restore(root):
 plan=read(root/'plan.json');stop_candidate(root)
 swiss=plan.get('kind')in('R14_AUTHORIZED_SWISS_COMPARISON','R15_AUTHORIZED_SWISS_COMPARISON')
 expected_alias='nuknuk-9b-r13'if swiss else'nuknuk-9b-r10';expected_adapter=R13_ADAPTER if swiss else R10
 if sha(PLIST)!=plan['originalPlistSha256']:raise ValueError('original_launchagent_changed')
 subprocess.run(['/bin/launchctl','bootstrap',DOMAIN,str(PLIST)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 restoration_deadline=time.monotonic()+160
 while time.monotonic()<restoration_deadline:
  h=health();managed=subprocess.run(['/bin/launchctl','print',LABEL],capture_output=True).returncode==0
  gateway=False
  try:
   urllib.request.urlopen('http://127.0.0.1:8092/v1/chat/completions',timeout=1)
  except urllib.error.HTTPError as e:gateway=e.code==401
  except Exception:pass
  if managed and h and h.get('model')==expected_alias and h.get('adapterSha256')==expected_adapter and gateway:
   write(root/'restored.json',{'status':'HEALTHY_R13_RESTORED'if swiss else'HEALTHY_R10_RESTORED','at':time.time(),'health':h,'launchAgentManaged':True,'gatewayUnauthenticatedDenied':True,'plistUnchanged':True});return
  time.sleep(1)
 raise RuntimeError('r13_restoration_not_confirmed'if swiss else'r10_restoration_not_confirmed')

def watch(root):
 timing=read(root/'timing.json')
 while time.time()<timing['watchdogRestoreAt']:
  if (root/'restored.json').exists():return
  parent=subprocess.run(['/bin/ps','-p',str(timing['parentPid']),'-o','command='],capture_output=True,text=True).stdout
  if f'{Path(__file__).name} run'not in parent:break
  time.sleep(1)
 try:restore(root)
 except Exception as e:write(root/'restore-error.json',{'error':type(e).__name__,'message':str(e),'at':time.time()});raise

def run(root):
 plan=read(root/'plan.json');evaluation=Path(plan['evaluation'])
 validate_pause_budget(plan)
 if plan.get('kind')in('R13_AUTHORIZED_FRESH100_COMPARISON','R14_AUTHORIZED_SWISS_COMPARISON','R15_AUTHORIZED_SWISS_COMPARISON'):return run_fresh_comparison(root,plan)
 repair=plan.get('kind')=='R12_AUTHORIZED_MATCHED_MAC_TEST';kind=plan['testKind']if repair else'r11'
 if not repair and any(sha(path)!=digest for path,digest in [(PLIST,plan['originalPlistSha256']),(root/'model-config.json',plan['configSha256']),(evaluation/'r11-requests.json',plan['requestsSha256']),(evaluation/'cases.json',plan['casesSha256']),(root/'runtime/nuknuk-http.py',plan['runtimeHttpSha256']),(root/'runtime/nuknuk-resource-guard.py',plan['sourceGuardSha256'])]):raise ValueError('mac_frozen_input_changed')
 if (root/'timing.json').exists():raise ValueError('mac_test_already_started')
 h=health()
 if not h or h.get('adapterSha256')!=R10:raise ValueError('original_r10_not_ready')
 started=time.time();write(root/'timing.json',{'parentPid':os.getpid(),'pauseStartedAt':started,'watchdogRestoreAt':started+plan['independentRestoreAtSeconds'],'maxOutageSeconds':plan['maxOutageSeconds']})
 with(root/'restoration-watch.log').open('w')as watch_log:
  watcher=subprocess.Popen([str(PYTHON),'-B',__file__,'watch','--root',str(root)],start_new_session=True,stdout=watch_log,stderr=subprocess.STDOUT)
 subprocess.Popen(['/usr/bin/caffeinate','-i','-w',str(watcher.pid)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  subprocess.run(['/bin/launchctl','bootout',LABEL],check=True)
  for _ in range(90):
   if original_released():break
   time.sleep(1)
  else:raise ValueError('original_model_not_released')
  env={**os.environ,'HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1'}
  candidate=subprocess.Popen([str(PYTHON),'-B',str(root/'runtime/nuknuk-resource-guard.py'),'--receipt',str(root/'candidate-resources.json'),'--persistent-serving','backyrd.nuknuk-http','--config',str(root/'model-config.json')],cwd=root,env=env,stdout=(root/'candidate-model.log').open('w'),stderr=subprocess.STDOUT,start_new_session=True)
  (root/'candidate.pid').write_text(str(candidate.pid))
  for _ in range(120):
   if candidate.poll()is not None:raise ValueError('candidate_exited_before_ready')
   h=health()
   if h and h.get('model')=='nuknuk-9b-'+kind and h.get('adapterSha256')==plan['candidateAdapterSha256']:break
   time.sleep(1)
  else:raise ValueError('candidate_not_ready')
  write(root/'candidate-health.json',h)
  print(json.dumps({'phase':'CANDIDATE_READY','model':h['model']}),flush=True)
  blocks=plan['blocks']if repair else[{'root':str(evaluation),'kind':'r11'}]
  for index,block in enumerate(blocks):
   timeout=started+plan['evaluationBudgetSeconds']-time.time()
   if timeout<=0:raise TimeoutError('candidate_budget_exhausted')
   evaluator=root/'runtime/nuknuk-temporal-http-evaluate.py'if repair else Path(__file__).with_name('nuknuk-temporal-http-evaluate.py')
   subprocess.run([str(PYTHON),'-B',str(evaluator),'--root',block['root'],'--kind',kind],check=True,timeout=timeout)
   if repair and kind in ('r12','r13')and index==0:
    timeout=started+plan['evaluationBudgetSeconds']-time.time()
    subprocess.run(['node',str(Path(__file__).with_name('nuknuk-training-quality.mjs')),'dev-gate',block['root'],str(root/'dev-gate.json')],check=True,timeout=max(.1,min(30,timeout)))

 finally:
  signal.signal(signal.SIGTERM,signal.SIG_IGN);signal.signal(signal.SIGINT,signal.SIG_IGN)
  restore(root)
  print(json.dumps({'phase':'R10_RESTORED','pauseSeconds':round(time.time()-started,2)}),flush=True)

def prepare_fresh_comparison(root,evaluation,authorization,checkpoint,cloud_state):
 if root.exists():raise ValueError('fresh100_operation_already_exists')
 authority=read(authorization);windows=authority.get('macTestWindows',{})
 if authority.get('purpose')!='FRESH100_PRODUCT_COMPARISON'or authority.get('devPrerequisiteWaivedForComparisonOnly')is not True or windows!={'count':1,'maximumSecondsEach':3300,'maximumRequestsEach':200,'allowedKinds':['r10','r13']}:raise ValueError('fresh100_explicit_authorization_required')
 freeze=read(evaluation/'freeze.json');cases=read(evaluation/'cases.json')
 if freeze.get('kind')!='FRESH100_PRODUCT_COMPARISON_V1'or freeze.get('holdoutStatus')!='FRESH_LOCKED'or freeze.get('baselineProtocol')!='r10'or freeze.get('candidateProtocol')!='r12'or len(cases)!=100 or sha(evaluation/'cases.json')!=freeze.get('casesSha256'):raise ValueError('fresh100_frozen_inventory_required')
 for kind in ('r10','r13'):
  if (evaluation/(kind+'-responses.jsonl')).exists():raise ValueError('fresh100_already_exposed')
 state=read(cloud_state);receipt=read(checkpoint/'receipt.json')
 if state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True or state.get('failure')is not None or state.get('optimizerUpdates')!=268 or receipt.get('step')!=268 or sha(checkpoint/'adapters.safetensors')!=receipt.get('mlxAdapterSha256'):raise ValueError('closed_selected_r13_required')
 current=health()
 if not current or current.get('model')!='nuknuk-9b-r10'or current.get('adapterSha256')!=R10:raise ValueError('original_r10_not_ready')
 original=read(LIVE/'model-config.json');deployment=read(LIVE/'deployment.json')
 for name,digest in deployment['modelBaseFiles'].items():
  if sha(Path(original['model'])/name)!=digest:raise ValueError('mac_base_changed')
 root.mkdir(mode=0o700);source=Path(__file__).parent;blocks=[]
 files=[PLIST,authorization,evaluation/'freeze.json',evaluation/'cases.json',evaluation/'review-policy.json',cloud_state,checkpoint/'receipt.json',source/'nuknuk-temporal-mac-test.py',source/'nuknuk-fresh-comparison.mjs',source/'nuknuk-temporal-evaluate.mjs']
 for kind in ('r10','r13'):
  model_root=root/kind;(model_root/'runtime').mkdir(parents=True)
  for name in ('nuknuk-resource-guard.py','nuknuk-temporal-http-evaluate.py'):shutil.copyfile(source/name,model_root/'runtime'/name)
  digest=R10 if kind=='r10'else receipt['mlxAdapterSha256'];alias='nuknuk-9b-compare100-'+kind
  http=(source/'nuknuk-http.py').read_text()
  for before,after in [("ALIAS = 'nuknuk-9b-r10'",f"ALIAS = '{alias}'"),(f"ADAPTER_HASH = '{R10}'",f"ADAPTER_HASH = '{digest}'")]:
   if http.count(before)!=1:raise ValueError('candidate_http_source_unexpected')
   http=http.replace(before,after)
  (model_root/'runtime/nuknuk-http.py').write_text(http);config=json.loads(json.dumps(original))
  if kind=='r13':
   adapter=model_root/'adapter';adapter.mkdir();shutil.copyfile(checkpoint/'adapters.safetensors',adapter/'adapters.safetensors');shutil.copyfile(checkpoint/'mlx-adapter-config.json',adapter/'adapter_config.json');config['adapter']=str(adapter)
  if sha(Path(config['adapter'])/'adapters.safetensors')!=digest or sha(Path(config['adapter'])/'adapter_config.json')!='b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a':raise ValueError('fresh100_adapter_changed')
  requests=read(evaluation/(kind+'-requests.json'));warm=read(evaluation/(kind+'-warmup.json'))
  if len(requests)!=100 or [r['id']for r in requests]!=[r['id']for r in cases]or any(r['body'].get('model')!=alias for r in requests)or warm.get('model')!=alias:raise ValueError('fresh100_request_inventory_changed')
  config.update(schema=requests[0]['body']['response_format']['json_schema']['schema'],additionalSchemas=[],warmup=warm);write(model_root/'model-config.json',config)
  blocks.append({'kind':kind,'count':100,'root':str(evaluation),'runtimeRoot':str(model_root),'modelAlias':alias,'adapterSha256':digest})
  files.extend([model_root/'model-config.json',model_root/'runtime/nuknuk-http.py',model_root/'runtime/nuknuk-resource-guard.py',model_root/'runtime/nuknuk-temporal-http-evaluate.py',Path(config['adapter'])/'adapters.safetensors',Path(config['adapter'])/'adapter_config.json',evaluation/(kind+'-requests.json'),evaluation/(kind+'-warmup.json')])
 write(root/'plan.json',{'kind':'R13_AUTHORIZED_FRESH100_COMPARISON','originalAdapterSha256':R10,'candidateAdapterSha256':receipt['mlxAdapterSha256'],'originalPlistSha256':sha(PLIST),'evaluation':str(evaluation),'blocks':blocks,'boundFiles':{str(p):sha(p)for p in files},'maxOutageSeconds':3300,'evaluationBudgetSeconds':3000,'independentRestoreAtSeconds':3060,'devPrerequisiteWaivedForComparisonOnly':True,'productionActivation':False})
 print(json.dumps({'phase':'FRESH100_COMPARISON_PREPARED','requests':200,'maxPauseMinutes':55}),flush=True)

def prepare_swiss_comparison(root,evaluation,authorization,checkpoint,cloud_state,live,parent_checkpoint=None):
 continuation=parent_checkpoint is not None
 kinds=['r14','r15']if continuation else['r13','r14']
 parent_hash='b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb'if continuation else R13_ADAPTER
 if root.exists():raise ValueError('swiss_comparison_operation_already_exists')
 authority=read(authorization)
 if authority.get('purpose')!=('R15_SWISS_MATCHED_COMPARISON'if continuation else'R14_SWISS_MATCHED_COMPARISON') or authority.get('executionAuthorized')is not True or authority.get('macTestWindows')!={'count':1,'maximumSecondsEach':3000,'maximumRequestsEach':234,'allowedKinds':kinds}:raise ValueError('swiss_explicit_new_window_required')
 state=read(cloud_state);receipt=read(checkpoint/'receipt.json');freeze=read(evaluation/'freeze.json')
 if(state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True or state.get('failure')is not None or state.get('optimizerUpdates')!=160
  or receipt.get('step')!=160 or receipt.get('parentMlxSha256')!=parent_hash or receipt.get('factorsChangedFromParent')!=64 or sha(checkpoint/'adapters.safetensors')!=receipt.get('mlxAdapterSha256')):raise ValueError('swiss_closed_corrected_r14_required')
 if freeze.get('kind')!=('R15_SWISS_TEST_AND_EXPOSED_REGRESSION_V1'if continuation else'R14_SWISS_DEV_AND_EXPOSED_REGRESSION_V1')or freeze.get('cases')!=116 or freeze.get('training')is not False or freeze.get('productionActivation')is not False:raise ValueError('swiss_frozen_evaluation_required')
 current=health();original=read(live/'model-config.json');deployment=read(live/'deployment.json')
 if not current or current.get('model')!='nuknuk-9b-r13'or current.get('adapterSha256')!=R13_ADAPTER or deployment.get('status')!='ACTIVE' or original['warmup']['model']!='nuknuk-9b-r13':raise ValueError('original_live_r13_not_ready')
 import plistlib
 plist=plistlib.loads(PLIST.read_bytes())
 if plist.get('WorkingDirectory')!=str(live):raise ValueError('swiss_live_directory_not_launchagent')
 for name,digest in deployment['modelBaseFiles'].items():
  if sha(Path(original['model'])/name)!=digest:raise ValueError('swiss_base_changed')
 root.mkdir(mode=0o700);source=Path(__file__).parent;blocks=[]
 files=[PLIST,authorization,cloud_state,checkpoint/'receipt.json',live/'deployment.json',live/'model-config.json',evaluation/'freeze.json',evaluation/'cases.json',source/'nuknuk-temporal-mac-test.py',source/'nuknuk-r14-evaluate.mjs']
 if continuation:
  if sha(parent_checkpoint/'adapters.safetensors')!=parent_hash or read(parent_checkpoint/'receipt.json').get('step')!=160:raise ValueError('swiss_exact_r14_parent_required')
  files.extend([parent_checkpoint/'adapters.safetensors',parent_checkpoint/'mlx-adapter-config.json',parent_checkpoint/'receipt.json'])
 for kind in kinds:
  model_root=root/kind;(model_root/'runtime').mkdir(parents=True);(model_root/'adapter').mkdir()
  adapter=parent_checkpoint if continuation and kind=='r14'else Path(original['adapter'])if kind=='r13'else checkpoint
  digest=parent_hash if continuation and kind=='r14'else R13_ADAPTER if kind=='r13'else receipt['mlxAdapterSha256'];alias='nuknuk-9b-swiss-compare-'+kind
  shutil.copyfile(adapter/'adapters.safetensors',model_root/'adapter/adapters.safetensors')
  shutil.copyfile(adapter/('adapter_config.json'if kind=='r13'else'mlx-adapter-config.json'),model_root/'adapter/adapter_config.json')
  if sha(model_root/'adapter/adapters.safetensors')!=digest or sha(model_root/'adapter/adapter_config.json')!='b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a':raise ValueError('swiss_adapter_identity_changed')
  text=(source/'nuknuk-http.py').read_text()
  for before,after in[("ALIAS = 'nuknuk-9b-r10'",f"ALIAS = '{alias}'"),(f"ADAPTER_HASH = '{R10}'",f"ADAPTER_HASH = '{digest}'")]:
   if text.count(before)!=1:raise ValueError('swiss_serving_patch_scope_changed')
   text=text.replace(before,after)
  (model_root/'runtime/nuknuk-http.py').write_text(text)
  for name in('nuknuk-resource-guard.py','nuknuk-temporal-http-evaluate.py'):shutil.copyfile(source/name,model_root/'runtime'/name)
  config=json.loads(json.dumps(original));config['adapter']=str(model_root/'adapter');config['warmup']=read(evaluation/(kind+'-warmup.json'));config['schema']=config['warmup']['response_format']['json_schema']['schema']
  requests=read(evaluation/(kind+'-requests.json'))
  if len(requests)!=116 or any(r['body']['model']!=alias for r in requests)or config['warmup']['model']!=alias:raise ValueError('swiss_request_inventory_changed')
  write(model_root/'model-config.json',config);files.extend([evaluation/(kind+'-requests.json'),evaluation/(kind+'-warmup.json')]);files.extend(p for p in model_root.rglob('*')if p.is_file())
  blocks.append({'kind':kind,'count':116,'root':str(evaluation),'runtimeRoot':str(model_root),'modelAlias':alias,'adapterSha256':digest})
 write(root/'plan.json',{'kind':'R15_AUTHORIZED_SWISS_COMPARISON'if continuation else'R14_AUTHORIZED_SWISS_COMPARISON','originalModelAlias':'nuknuk-9b-r13','originalAdapterSha256':R13_ADAPTER,'originalLiveDirectory':str(live),'originalPlistSha256':sha(PLIST),'evaluation':str(evaluation),'blocks':blocks,'boundFiles':{str(p):sha(p)for p in files},'maxOutageSeconds':3000,'evaluationBudgetSeconds':2700,'independentRestoreAtSeconds':2760,'executionAuthorized':True,'productionActivation':False})
 print(json.dumps({'phase':'SWISS_COMPARISON_PREPARED','casesPerModel':116,'maximumPauseMinutes':50}),flush=True)


def run_fresh_comparison(root,plan):
 if any(Path(block['runtimeRoot'])!=root/block['kind']for block in plan['blocks']):raise ValueError('fresh100_runtime_path_changed')
 if(root/'timing.json').exists():raise ValueError('mac_test_already_started')
 swiss=plan.get('kind')in('R14_AUTHORIZED_SWISS_COMPARISON','R15_AUTHORIZED_SWISS_COMPARISON')
 current=health();expected_alias='nuknuk-9b-r13'if swiss else'nuknuk-9b-r10';expected_adapter=R13_ADAPTER if swiss else R10
 if not current or current.get('model')!=expected_alias or current.get('adapterSha256')!=expected_adapter:raise ValueError('original_model_not_ready')
 started=time.time();write(root/'timing.json',{'parentPid':os.getpid(),'pauseStartedAt':started,'watchdogRestoreAt':started+plan['independentRestoreAtSeconds'],'maxOutageSeconds':plan['maxOutageSeconds']})
 with(root/'restoration-watch.log').open('w')as watch_log:
  watcher=subprocess.Popen([str(PYTHON),'-B',__file__,'watch','--root',str(root)],start_new_session=True,stdout=watch_log,stderr=subprocess.STDOUT)
 subprocess.Popen(['/usr/bin/caffeinate','-i','-w',str(watcher.pid)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  subprocess.run(['/bin/launchctl','bootout',LABEL],check=True)
  if swiss:
   for _ in range(100):
    if subprocess.run(['/bin/launchctl','print',LABEL],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode!=0:break
    time.sleep(.2)
   else:raise ValueError('original_launchagent_not_unregistered')
  for _ in range(90):
   if(original_released(Path(plan['originalLiveDirectory']))if swiss else original_released()):break
   time.sleep(1)
  else:raise ValueError('original_model_not_released')
  for index,block in enumerate(plan['blocks']):
   model_root=Path(block['runtimeRoot']);env={**os.environ,'HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1'}
   with(model_root/'candidate-model.log').open('w')as model_log:
    candidate=subprocess.Popen([str(PYTHON),'-B',str(model_root/'runtime/nuknuk-resource-guard.py'),'--receipt',str(model_root/'candidate-resources.json'),'--persistent-serving','backyrd.nuknuk-http','--config',str(model_root/'model-config.json')],cwd=model_root,env=env,stdout=model_log,stderr=subprocess.STDOUT,start_new_session=True)
   (root/'candidate.pid').write_text(str(candidate.pid))
   for _ in range(120):
    if candidate.poll()is not None:raise ValueError('fresh100_model_exited_before_ready')
    h=health()
    if h and h.get('model')==block['modelAlias']and h.get('adapterSha256')==block['adapterSha256']:break
    time.sleep(1)
   else:raise ValueError('fresh100_model_not_ready')
   write(model_root/'candidate-health.json',h);print(json.dumps({'phase':'FRESH100_MODEL_READY','kind':block['kind']}),flush=True)
   timeout=started+plan['evaluationBudgetSeconds']-time.time()
   if timeout<=0:raise TimeoutError('fresh100_budget_exhausted')
   subprocess.run([str(PYTHON),'-B',str(model_root/'runtime/nuknuk-temporal-http-evaluate.py'),'--root',block['root'],'--kind',block['kind'],'--model-alias',block['modelAlias'],'--adapter-sha256',block['adapterSha256']],check=True,timeout=timeout)
   if index==0:
    stop_candidate(root)
    for _ in range(60):
     if candidate.poll()is not None and not health():break
     time.sleep(.5)
    else:raise ValueError('fresh100_baseline_not_released')
 finally:
  signal.signal(signal.SIGTERM,signal.SIG_IGN);signal.signal(signal.SIGINT,signal.SIG_IGN);restore(root)
  print(json.dumps({'phase':'R13_RESTORED'if swiss else'R10_RESTORED','pauseSeconds':round(time.time()-started,2)}),flush=True)

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('mode',choices=['prepare','prepare-r12','prepare-fresh','prepare-swiss','run','watch']);p.add_argument('--root',type=Path,required=True);p.add_argument('--parent-checkpoint',type=Path)
 for name in ['operation','checkpoint','evaluation','live-directory']:p.add_argument('--'+name,type=Path)
 p.add_argument('--cloud-state',type=Path);p.add_argument('--kind',choices=['r10','r12','r13']);p.add_argument('--authorization',type=Path);a=p.parse_args();root=a.root.resolve()
 if a.mode=='prepare':prepare(root,a.operation.resolve(),a.checkpoint.resolve(),a.evaluation.resolve())
 elif a.mode=='prepare-r12':prepare_repair(root,a.operation.resolve(),a.evaluation.resolve(),a.kind,a.authorization.resolve(),a.checkpoint.resolve()if a.checkpoint else None,a.cloud_state.resolve()if a.cloud_state else None)
 elif a.mode=='prepare-fresh':prepare_fresh_comparison(root,a.evaluation.resolve(),a.authorization.resolve(),a.checkpoint.resolve(),a.cloud_state.resolve())
 elif a.mode=='prepare-swiss':prepare_swiss_comparison(root,a.evaluation.resolve(),a.authorization.resolve(),a.checkpoint.resolve(),a.cloud_state.resolve(),a.live_directory.resolve(),a.parent_checkpoint.resolve()if a.parent_checkpoint else None)
 elif a.mode=='watch':watch(root)
 else:
  def interrupted(_s,_f):raise KeyboardInterrupt()
  signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted);run(root)
