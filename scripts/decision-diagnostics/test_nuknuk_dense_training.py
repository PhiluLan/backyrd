"""Paid-training gates and matrix export; CPU-only, no provider calls."""
import importlib.util,json,unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import numpy as np
from safetensors.numpy import save_file,load_file
ROOT=Path(__file__).parent

def module(name):
 s=importlib.util.spec_from_file_location(name,ROOT/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

cloud=module('nuknuk-cloud-speed');training=module('nuknuk-dense-training')

class DenseTrainingBoundaries(unittest.TestCase):
 def test_integrated_sampling_preserves_old_replay_and_only_repeats_new144(self):
  from collections import Counter
  rows=[{'id':i,'source':'R2_DIAGNOSIS_DERIVED_CONTRAST',
         'provenance':'POST_R3_COVERAGE_GAP_SYNTHETIC_CONTRAST'if i<144 else'OLD'}for i in range(3288)]
  batches=training.training_batches(rows,training.INTEGRATED_RECIPE);counts=Counter(r['id']for b in batches for r in b)
  self.assertEqual(len(batches),930);self.assertEqual(sum(counts.values()),3720)
  self.assertEqual(set(counts),set(range(3288)));self.assertTrue(all(n==(4 if id<144 else 1)for id,n in counts.items()))

 def test_integrated_requires_closed_complete_r3_parent_and_exact_new_data(self):
  with TemporaryDirectory()as temporary:
   root=Path(temporary);warm=root/'repair-parent';warm.mkdir()
   (warm/'adapters.safetensors').write_bytes(b'mlx4');(warm/'adapter_model.safetensors').write_bytes(b'hf4')
   mlx=training.sha(warm/'adapters.safetensors');hf=training.sha(warm/'adapter_model.safetensors')
   previous={'kind':training.REPAIR_KIND,'recipe':dict(training.REPAIR_RECIPE),'counts':{'TRAIN':3144,'DEV':676},'parentMapping':{'a':'b'}}
   state={'phase':'REMOVED','resourcesRemoved':True,'optimizerUpdates':957,'limitPolicy':'COST_ONLY_50_USD'}
   receipt={'step':957,'parentMlxSha256':training.REPAIR_MLX,'factorsChangedFromParent':64,'mlxAdapterSha256':mlx,'hfAdapterSha256':hf}
   rows=[{'id':i,'provenance':training.INTEGRATED_RECIPE['repairProvenance']if i<144 else'OLD'}for i in range(3288)]
   (root/'train.jsonl').write_text('\n'.join(map(json.dumps,rows)));(root/'dev.jsonl').write_text('frozen')
   freeze={'kind':'VERIFIED_POST_R3_SEMANTIC_DATA_REPAIR_FREEZE','counts':{'TRAIN':3288,'DEV':748},'testRowsInBundle':0,
           'trainSha256':training.sha(root/'train.jsonl'),'devSha256':training.sha(root/'dev.jsonl')}
   for name,value in [('previous-manifest.json',previous),('previous-state.json',state),('receipt.json',receipt)]:
    (warm/name).write_text(json.dumps(value))
   (root/'repair-freeze.json').write_text(json.dumps(freeze))
   with patch.object(training,'INTEGRATED_MLX',mlx),patch.object(training,'INTEGRATED_HF',hf):
    manifest={'repairWarmstart':training.integrated_warmstart(),'optimizerStateResumed':False,'parentMapping':previous['parentMapping'],'counts':freeze['counts']}
    training.verify_integrated(root,manifest)
    for field,value in [('resourcesRemoved',False),('optimizerUpdates',956)]:
     (warm/'previous-state.json').write_text(json.dumps({**state,field:value}))
     with self.assertRaisesRegex(ValueError,'closed_parent'):training.verify_integrated(root,manifest)
    (warm/'previous-state.json').write_text(json.dumps(state))
    with self.assertRaisesRegex(ValueError,'warmstart_scope'):training.verify_integrated(root,{**manifest,'optimizerStateResumed':True})
    rows[0]['provenance']='OLD';(root/'train.jsonl').write_text('\n'.join(map(json.dumps,rows)));freeze['trainSha256']=training.sha(root/'train.jsonl');(root/'repair-freeze.json').write_text(json.dumps(freeze))
    with self.assertRaisesRegex(ValueError,'sampling_coverage'):training.verify_integrated(root,manifest)

 def test_larger_training_upload_is_bounded_by_cost_deadline(self):
  self.assertEqual(cloud.upload_timeout(1000,0,True),180)
  self.assertEqual(cloud.upload_timeout(200,0,True),80)
  self.assertEqual(cloud.upload_timeout(1000,0,False),60)
  with self.assertRaisesRegex(ValueError,'upload_cost_deadline'):cloud.upload_timeout(120,0,True)

 def test_repair_sampling_repeats_only_corrections_and_preserves_all_replay(self):
  rows=[{'id':i,'source':'R2_DIAGNOSIS_DERIVED_CONTRAST'if i<224 else
         'R2_CONFIRMED_DESSERT_ERRATUM'if i<228 else'broad-catalog'}for i in range(3144)]
  from collections import Counter
  batches=training.training_batches(rows,training.REPAIR_RECIPE)
  self.assertEqual(len(batches),957)
  counts=Counter(r['id']for b in batches for r in b)
  self.assertEqual(set(counts),set(range(3144)))
  self.assertTrue(all(n==(4 if id<228 else 1)for id,n in counts.items()))
  self.assertEqual(len(rows),3144)

 def test_repair_warmstart_requires_closed_r2_and_complete_human_freeze(self):
  with TemporaryDirectory()as temporary:
   root=Path(temporary);warm=root/'repair-parent';warm.mkdir()
   (warm/'adapters.safetensors').write_bytes(b'mlx');(warm/'adapter_model.safetensors').write_bytes(b'hf')
   mlx=training.sha(warm/'adapters.safetensors');hf=training.sha(warm/'adapter_model.safetensors')
   previous={'kind':training.GRAMMAR_KIND,'recipe':dict(training.GRAMMAR_RECIPE),
             'counts':{'TRAIN':2920,'DEV':564},'parentMapping':{'a':'b'}}
   state={'phase':'REMOVED','resourcesRemoved':True,'optimizerUpdates':1460,'limitPolicy':'COST_ONLY_50_USD'}
   receipt={'step':1460,'factorsChangedFromParent':64,'parentMlxSha256':training.PARENT,
            'mlxAdapterSha256':mlx,'hfAdapterSha256':hf}
   rows=[{'source':'R2_DIAGNOSIS_DERIVED_CONTRAST'if i<228 else'broad-catalog'}for i in range(3144)]
   (root/'train.jsonl').write_text('\n'.join(map(json.dumps,rows)));(root/'dev.jsonl').write_text('frozen')
   freeze={'humanSummaryReviewCompleted':True,'humanReviewedCases':20,'freshOutputsSeen':0,
           'trainSha256':training.sha(root/'train.jsonl'),'devSha256':training.sha(root/'dev.jsonl')}
   for name,value in [('previous-manifest.json',previous),('previous-state.json',state),('receipt.json',receipt)]:
    (warm/name).write_text(json.dumps(value))
   (root/'repair-freeze.json').write_text(json.dumps(freeze))
   manifest={'parentMapping':previous['parentMapping'],'repairWarmstart':{'mlxSha256':mlx,'hfSha256':hf,
       'priorOptimizerUpdates':1460,'optimizerStateResumed':False,'repairRows':228,'processedExamples':3828,'updates':957}}
   with patch.object(training,'REPAIR_MLX',mlx),patch.object(training,'REPAIR_HF',hf):
    training.verify_repair(root,manifest)
    (warm/'previous-state.json').write_text(json.dumps({**state,'resourcesRemoved':False}))
    with self.assertRaisesRegex(ValueError,'closed_parent'):training.verify_repair(root,manifest)
    (warm/'previous-state.json').write_text(json.dumps(state))
    (root/'repair-freeze.json').write_text(json.dumps({**freeze,'humanReviewedCases':19}))
    with self.assertRaisesRegex(ValueError,'closed_parent'):training.verify_repair(root,manifest)

 def test_epochs_cover_every_row_and_preserve_old_continuation_cursor(self):
  import random
  rows=list(range(750));recipe={'epochs':1,'gradientAccumulation':4,'seed':20261126}
  expected=list(rows);random.Random(recipe['seed']).shuffle(expected)
  batches=training.training_batches(rows,recipe)
  self.assertEqual([x for batch in batches for x in batch],expected)
  self.assertEqual([x for batch in batches[100:]for x in batch],expected[400:])
  broad=training.training_batches(rows,{**recipe,'epochs':2})
  self.assertEqual(len(broad),376)
  self.assertEqual(sorted(x for batch in broad[188:]for x in batch),rows)
  self.assertNotEqual(broad[:188],broad[188:])
  self.assertEqual(rows,list(range(750)))

 def test_corrected_scope_binds_native_receipt_and_rejects_data_changes(self):
  import copy
  with TemporaryDirectory()as temporary:
   root=Path(temporary)
   for name in ['training-data-audit.py','output-schema.json','train.jsonl','dev.jsonl','tokenizer/tokenizer.json','tokenizer/tokenizer_config.json','tokenizer/chat_template.jinja']:
    p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('synthetic '+name)
   audit={'kind':'NUKNUK_NATIVE_TRAINING_SURFACE_AUDIT_V1','status':'PASS','counts':{'TRAIN':2920,'DEV':564},'sourceSha256':training.sha(root/'training-data-audit.py'),'schemaSha256':training.sha(root/'output-schema.json'),'separators':[', ',': '],'whitespacePattern':'','modelLoaded':False,'semanticCorrectnessProven':False,'trainDevOverlap':False,'maximumTokens':4681,'allTargetsIncludingEosAccepted':True,'allNativePrefixesAndTargetsIdentical':True,'compactNegativeControlRejected':True,'files':{n:training.sha(root/n)for n in ['train.jsonl','dev.jsonl']},'tokenizerFiles':{n:training.sha(root/'tokenizer'/n)for n in ['tokenizer.json','tokenizer_config.json','chat_template.jinja']}}
   p=root/'native-surface-audit.json';p.write_text(json.dumps(audit))
   manifest={'counts':audit['counts'],'generationGrammarSeparators':[', ',': '],'files':{'native-surface-audit.json':'bound','training-data-audit.py':'bound','audit.json':'bound'}}
   training.verify_grammar(root,manifest)
   for key,value in [('allTargetsIncludingEosAccepted',False),('trainDevOverlap',True),('maximumTokens',5121),('separators',[',',':'])]:
    p.write_text(json.dumps({**audit,key:value}))
    with self.assertRaisesRegex(ValueError,'receipt_changed'):training.verify_grammar(root,manifest)
   p.write_text(json.dumps(audit));(root/'train.jsonl').write_text('changed targets')
   with self.assertRaisesRegex(ValueError,'receipt_changed'):training.verify_grammar(root,manifest)

 def test_funded_attempt_cap_keeps_two_dollar_reserve(self):
  plan={'attemptDebitLimitUsd':8,'reserveUsd':2}
  self.assertAlmostEqual((cloud.training_budget(100,4.4,plan)-100)*4.4/3600,6)
  self.assertAlmostEqual((cloud.training_budget(100,4.4,plan,1)-100)*4.4/3600,5)
  for bad in (True,0,-1,4.51,float('nan'),float('inf')):
   with self.assertRaises(ValueError):cloud.training_budget(0,bad,plan)
  for cap,reserve in ((51,2),(8,0),(8,8),(True,2),(8,float('nan'))):
   with self.assertRaises(ValueError):cloud.training_budget(0,1,{'attemptDebitLimitUsd':cap,'reserveUsd':reserve})
  with self.assertRaises(ValueError):cloud.training_budget(0,1,plan,6)

 def test_training_launch_stays_detached_and_uses_explicit_command(self):
  code=cloud.launch_code(cloud.REMOTE,True)
  self.assertIn("'worker','--root'",code);self.assertIn('start_new_session=True',code)
  self.assertIn('stdin=subprocess.DEVNULL',code)
  self.assertNotIn("'worker','--root'",cloud.launch_code(cloud.REMOTE))
  compile(code,'synthetic-launch','exec')

 def test_learned_parent_matrix_product_and_coverage_survive_export(self):
  with TemporaryDirectory()as temporary:
   root=Path(temporary);parent=root/'parent';parent.mkdir();values={}
   for target in training.targets():
    width={'q_proj':8192,'k_proj':1024,'v_proj':1024,'o_proj':4096}[target.rsplit('.',1)[1]]
    values[target+'.lora_a']=np.full((4096,16),.125,dtype=np.float32)
    values[target+'.lora_b']=np.full((16,width),.25,dtype=np.float32)
   save_file(values,str(parent/'adapters.safetensors'))
   (parent/'adapter_config.json').write_text(json.dumps({'lora_parameters':{'rank':16,'scale':2.0,'dropout':0.0,'keys':sorted(training.targets())}}))
   with patch.object(training,'PARENT',training.sha(parent/'adapters.safetensors')):
    mapping=training.transpose_adapter(parent,root/'converted')
   converted=load_file(str(root/'converted/adapter_model.safetensors'));self.assertEqual(len(mapping),64)
   for original,hf in mapping.items():
    self.assertTrue(hf.startswith('base_model.model.model.layers.'))
    np.testing.assert_array_equal(values[original],converted[hf].T)
   target=training.targets()[0];x=np.arange(4096,dtype=np.float32)/4096
   mlx=(x@values[target+'.lora_a'])@values[target+'.lora_b']*2
   hf=converted[mapping[target+'.lora_b']]@(converted[mapping[target+'.lora_a']]@x)*2
   np.testing.assert_allclose(mlx,hf,rtol=1e-6)
   with self.assertRaisesRegex(ValueError,'parent_changed'):training.transpose_adapter(parent,root/'wrong')

 def test_worker_identity_uses_guard_receipt_without_ssh_environment(self):
  authority={'optimizerAllowed':True,'productionActivation':False,'totalCeilingUsd':50,'podId':'ownedpod','deadline':200}
  heartbeat={'podId':'ownedpod','deadline':200,'heartbeat':100}
  root=Path('/workspace/backyrd-cloud-speed')
  with patch.dict('os.environ',{},clear=True):self.assertTrue(training.worker_authority_valid(root,authority,heartbeat,110))
  for change in ({'podId':'other'},{'deadline':201},{'heartbeat':0},{'heartbeat':120}):
   self.assertFalse(training.worker_authority_valid(root,authority,{**heartbeat,**change},110))
  self.assertFalse(training.worker_authority_valid(root,authority,heartbeat,110,True))
  self.assertFalse(training.worker_authority_valid(Path('/workspace/other'),authority,heartbeat,110))

 def test_retry_cost_survives_deposit_and_never_resets(self):
  with TemporaryDirectory()as temporary:
   path=Path(temporary)/'state.json'
   state={'phase':'REMOVED','resourcesRemoved':True,'limitPolicy':'COST_ONLY_50_USD','totalCeilingUsd':50,
    'runName':'backyrd-train9b-test','podId':'owned','preexistingPodIds':['old'],
    'priorConservativeUsd':0,'allInHourlyRateUsd':4,'heartbeat':460,'started':100,
    'observedAttemptDebitUsd':0,'conservativeTotalCostUsd':.4}
   path.write_text(json.dumps(state));entry={'stateFile':str(path),'stateSha256':training.sha(path)}
   plan={'priorAttempts':[entry],'priorConservativeUsd':.41}
   self.assertEqual(cloud.training_prior_cost(plan),.41)
   with self.assertRaises(ValueError):cloud.training_prior_cost({**plan,'priorConservativeUsd':0})
   with self.assertRaises(ValueError):cloud.training_prior_cost({**plan,'priorAttempts':[entry,entry]})
   state['resourcesRemoved']=False;path.write_text(json.dumps(state))
   with self.assertRaises(ValueError):cloud.training_prior_cost(plan)

 def test_continuation_preserves_data_cursor_and_requires_closed_parent(self):
  import copy
  with TemporaryDirectory()as temporary:
   root=Path(temporary);folder=root/'continuation';folder.mkdir()
   (folder/'adapter_model.safetensors').write_bytes(b'synthetic-hf')
   (folder/'adapters.safetensors').write_bytes(b'synthetic-mlx')
   hf=training.sha(folder/'adapter_model.safetensors');mlx=training.sha(folder/'adapters.safetensors')
   previous={'kind':training.KIND,'parentMlxSha256':training.PARENT,'recipe':{'epochs':1},'files':{'train.jsonl':'frozen-data','worker.py':'old-worker'}}
   (folder/'previous-manifest.json').write_text(json.dumps(previous))
   state={'phase':'REMOVED','resourcesRemoved':True,'limitPolicy':'COST_ONLY_50_USD'}
   (folder/'previous-state.json').write_text(json.dumps(state))
   receipt={'step':100,'parentMlxSha256':training.PARENT,'factorsChangedFromParent':64,'mlxAdapterSha256':mlx,'hfAdapterSha256':hf}
   (folder/'checkpoint-receipt.json').write_text(json.dumps(receipt))
   current={**previous,'kind':training.CONTINUATION_KIND,'files':{**previous['files'],'worker.py':'new-worker'},'continuation':{'startStep':100,'optimizerStateResumed':False,'optimizerReset':True,'warmStartMlxSha256':mlx,'warmStartHfSha256':hf}}
   with patch.object(training,'CONTINUATION_MLX',mlx),patch.object(training,'CONTINUATION_HF',hf):
    training.verify_continuation(root,current)
    for key,value in [('startStep',99),('optimizerStateResumed',True)]:
     changed=copy.deepcopy(current);changed['continuation'][key]=value
     with self.assertRaises(ValueError):training.verify_continuation(root,changed)
    changed=copy.deepcopy(current);changed['files']['train.jsonl']='changed-data'
    with self.assertRaises(ValueError):training.verify_continuation(root,changed)
    state['resourcesRemoved']=False;(folder/'previous-state.json').write_text(json.dumps(state))
    with self.assertRaises(ValueError):training.verify_continuation(root,current)

 def test_snapshot_transfers_only_one_published_checkpoint(self):
  import subprocess,sys,shlex
  from types import SimpleNamespace
  with TemporaryDirectory()as temporary:
   root=Path(temporary);remote=root/'remote';results=remote/'results';results.mkdir(parents=True)
   (remote/'worker.log').write_text('synthetic log')
   for name in ['checkpoint-0020','checkpoint-0040','.pending-0060']:
    (results/name).mkdir();(results/name/'weights.bin').write_bytes(name.encode())
   (results/'latest.json').write_text(json.dumps({'checkpoint':'checkpoint-0040','step':40}))
   (results/'updates.jsonl').write_text('synthetic updates')
   def ssh(_ssh,command,timeout):
    args=shlex.split(command);self.assertEqual(args[3],cloud.REMOTE);self.assertEqual(timeout,60)
    return subprocess.check_output([sys.executable,'-c',args[2],str(remote)])
   target=cloud.sync(SimpleNamespace(ssh_call=ssh),[],root,'secured',training=True)
   self.assertTrue((target/'results/checkpoint-0040/weights.bin').exists())
   self.assertFalse((target/'results/checkpoint-0020').exists())
   self.assertFalse((target/'results/.pending-0060').exists())
   self.assertEqual(json.loads((target/'results/latest.json').read_text())['step'],40)

 def test_test_leakage_and_recipe_changes_rejected(self):
  recipe={'epochs':1,'gradientAccumulation':4,'learningRate':2e-5,'warmupFraction':.07,'weightDecay':0.0,'seed':20261126,'checkpointEvery':20}
  valid={'kind':training.KIND,'modelRevision':training.REVISION,'parentMlxSha256':training.PARENT,'productionActivation':False,'testRowsInBundle':0,'expectedKeys':[str(i) for i in range(427)],'sourceRepo':'mlx-community/Qwen3.5-9B-4bit','counts':{'TRAIN':750,'DEV':76},'optimizerAllowed':True,'recipe':recipe,'files':{}}
  with TemporaryDirectory()as temporary:
   root=Path(temporary)
   for name in ['train.jsonl','dev.jsonl','worker.py','common-base.py','parent/adapter_model.safetensors','parent/adapter_config.json','mlx-adapter-config.json','output-schema.json','mac-transfer-probe.json']:
    file=root/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(b'synthetic');valid['files'][name]=training.sha(file)
   (root/'manifest.json').write_text(json.dumps(valid));self.assertEqual(training.verify(root)['kind'],training.KIND)
   for key,value in [('testRowsInBundle',1),('optimizerAllowed',False),('productionActivation',True),('kind','OLD_35B_PILOT'),('recipe',{**recipe,'epochs':100})]:
    (root/'manifest.json').write_text(json.dumps({**valid,key:value}))
    with self.assertRaises(ValueError):training.verify(root)
   (root/'manifest.json').write_text(json.dumps({**valid,'files':{'../escape':'a'*64}}))
   with self.assertRaises(ValueError):training.verify(root)

if __name__=='__main__':unittest.main()
