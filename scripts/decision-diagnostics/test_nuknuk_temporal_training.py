"""R11 lineage, split and current-prepaid guards; CPU fixtures, no Pod allocation."""
import importlib.util,json,unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import numpy as np
from safetensors.numpy import save_file
HERE=Path(__file__).parent

def load(name):
 spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
training=load('nuknuk-dense-training');cloud=load('nuknuk-cloud-speed')

def dev_fixture():
 return [{'id':f'{family}-{i}','split':'DEV','family':family,'locale':'de'if i%2==0 else'de-CH'} for family,count in training.SYMBOLIC_DEV_FAMILIES.items()for i in range(count)]

class TemporalTrainingGuards(unittest.TestCase):
 def test_all_dev_families_and_negative_cases_are_mandatory(self):
  rows=dev_fixture();self.assertEqual(len(training.diagnostic_dev_rows(rows,training.SYMBOLIC_KIND)),96)
  for invalid in [rows[:16],rows[:-1]+[rows[0]],[{**r,'split':'TEST'}for r in rows],[{**r,'locale':'de'}for r in rows]]:
   with self.assertRaisesRegex(ValueError,'complete_diverse_dev'):training.diagnostic_dev_rows(invalid,training.SYMBOLIC_KIND)
  self.assertEqual(training.diagnostic_dev_rows(rows,training.TIME_KIND),rows[:16])

 def test_actual_balance_and_reserve_are_mandatory(self):
  plan={'kind':cloud.SYMBOLIC_BALANCE_KIND,'attemptDebitLimitUsd':7,'reserveUsd':2,'totalCeilingUsd':7,'runDebitCapUsd':5,'runCleanupAllowanceUsd':.25,'accountBalanceAtPreparationUsd':20.94,'budgetMode':'CURRENT_PREPAID_BALANCE_V1','cumulativeCampaignCeilingEnforced':False}
  self.assertGreater(cloud.training_budget(100,2,plan),100)
  for key,value in [('accountBalanceAtPreparationUsd',6.99),('reserveUsd',0),('runDebitCapUsd',20),('cumulativeCampaignCeilingEnforced',True)]:
   with self.assertRaises(ValueError):cloud.training_budget(100,2,{**plan,key:value})
 def test_r12_budget_and_full_dev_are_separately_bound(self):
  rows=[{'id':f'{family}-{i}','split':'DEV','family':family,'locale':'de'if i%2==0 else'de-CH'}for family,count in training.R12_DEV_FAMILIES.items()for i in range(count)]
  self.assertEqual(len(training.diagnostic_dev_rows(rows,training.R12_KIND)),128)
  with self.assertRaises(ValueError):training.diagnostic_dev_rows(rows[:96],training.R12_KIND)
  plan={'kind':cloud.R12_BALANCE_KIND,'attemptDebitLimitUsd':8,'reserveUsd':2,'totalCeilingUsd':8,'runDebitCapUsd':6,'runCleanupAllowanceUsd':.25,'accountBalanceAtPreparationUsd':17.97,'budgetMode':'CURRENT_PREPAID_BALANCE_V1','cumulativeCampaignCeilingEnforced':False}
  self.assertAlmostEqual((cloud.training_budget(100,4,plan)-100)*4/3600,5.75)
  for key,value in [('accountBalanceAtPreparationUsd',7.99),('runDebitCapUsd',5),('reserveUsd',1)]:
   with self.assertRaises(ValueError):cloud.training_budget(100,4,{**plan,key:value})
  self.assertEqual(len(training.training_batches(list(range(696)),training.R12_RECIPE)),174)
  self.assertEqual(training.r12_warmstart()['mlxSha256'],training.SYMBOLIC_MLX)

 def test_r12_worker_accepts_only_exact_prepaid_authority_and_live_guard(self):
  root=Path('/workspace/backyrd-cloud-speed');authority={'optimizerAllowed':True,'productionActivation':False,'totalCeilingUsd':8,'budgetMode':'CURRENT_PREPAID_BALANCE_V1','balanceAtAllocationUsd':17,'runDebitCapUsd':6,'reserveUsd':2,'podId':'owned','deadline':200};heartbeat={'podId':'owned','deadline':200,'heartbeat':100}
  self.assertTrue(training.worker_authority_valid(root,authority,heartbeat,110,ceiling=8))
  for field,value in [('reserveUsd',1),('runDebitCapUsd',7),('balanceAtAllocationUsd',7.99),('productionActivation',True)]:
   self.assertFalse(training.worker_authority_valid(root,{**authority,field:value},heartbeat,110,ceiling=8))
  self.assertFalse(training.worker_authority_valid(root,authority,{**heartbeat,'podId':'foreign'},110,ceiling=8))
  self.assertFalse(training.worker_authority_valid(root,authority,heartbeat,110,True,ceiling=8))

 def test_r13_needs_the_closed_exact_r12_parent_and_its_full_retention(self):
  with TemporaryDirectory()as folder:
   root=Path(folder);warm=root/'repair-parent';warm.mkdir();mapping={f'a{i}':f'b{i}'for i in range(64)}
   save_file({a:np.ones((2,3),dtype=np.float32)for a in mapping},str(warm/'adapters.safetensors'));save_file({b:np.ones((3,2),dtype=np.float32)for b in mapping.values()},str(warm/'adapter_model.safetensors'))
   mlx=training.sha(warm/'adapters.safetensors');hf=training.sha(warm/'adapter_model.safetensors');write=lambda p,x:p.write_text(json.dumps(x))
   state={'phase':'REMOVED','resourcesRemoved':True,'optimizerUpdates':174,'failure':None};write(warm/'previous-state.json',state)
   previous={'kind':training.R12_KIND,'recipe':training.R12_RECIPE,'counts':training.R12_COUNTS,'parentMapping':mapping};write(warm/'previous-manifest.json',previous)
   write(warm/'receipt.json',{'step':174,'factorsChangedFromParent':64,'mlxAdapterSha256':mlx,'hfAdapterSha256':hf})
   rows=[{'id':str(i),'split':'TRAIN','provenance':'R13_TARGETED_CORRECTION'if i<312 else'R12_TARGETED_REPAIR','source':'NEW'if i<312 else'R13_R12_TRAIN_RETENTION'if i<408 else'R13_R10_TRAIN_REPLAY'}for i in range(536)]
   (root/'train.jsonl').write_text(''.join(json.dumps(r)+'\n'for r in rows));dev=[{'id':f'{family}-{i}','split':'DEV','family':family,'locale':'de'if i%2==0 else'de-CH'}for family,count in training.R12_DEV_FAMILIES.items()for i in range(count)];(root/'dev.jsonl').write_text(''.join(json.dumps(r)+'\n'for r in dev))
   freeze={'kind':'R13_DEV_DERIVED_TYPED_CORRECTION','counts':training.R13_COUNTS,'testRowsInBundle':0,'trainSha256':training.sha(root/'train.jsonl'),'devSha256':training.sha(root/'dev.jsonl')};write(root/'repair-freeze.json',freeze)
   with patch.object(training,'R13_MLX',mlx),patch.object(training,'R13_HF',hf):
    manifest={'kind':training.R13_KIND,'repairWarmstart':training.r13_warmstart(),'optimizerStateResumed':False,'parentMapping':mapping};training.verify_symbolic(root,manifest)
    self.assertEqual(len(training.diagnostic_dev_rows(dev,training.R13_KIND)),128);self.assertEqual(len(training.training_batches(rows,training.R13_RECIPE)),268)
    write(warm/'previous-state.json',{**state,'optimizerUpdates':128})
    with self.assertRaises(ValueError):training.verify_symbolic(root,manifest)
    write(warm/'previous-state.json',state);write(warm/'previous-manifest.json',{**previous,'kind':training.TIME_KIND})
    with self.assertRaises(ValueError):training.verify_symbolic(root,manifest)
    write(warm/'previous-manifest.json',previous);rows[-1]['source']='NEW';(root/'train.jsonl').write_text(''.join(json.dumps(r)+'\n'for r in rows));freeze['trainSha256']=training.sha(root/'train.jsonl');write(root/'repair-freeze.json',freeze)
    with self.assertRaisesRegex(ValueError,'retention_inventory'):training.verify_symbolic(root,manifest)
  plan={'kind':cloud.R13_BALANCE_KIND,'attemptDebitLimitUsd':8,'reserveUsd':2,'totalCeilingUsd':8,'runDebitCapUsd':6,'runCleanupAllowanceUsd':.25,'accountBalanceAtPreparationUsd':13.95,'budgetMode':'CURRENT_PREPAID_BALANCE_V1','cumulativeCampaignCeilingEnforced':False}
  self.assertAlmostEqual((cloud.training_budget(100,4,plan)-100)*4/3600,5.75)
  with self.assertRaises(ValueError):cloud.training_budget(100,4,{**plan,'accountBalanceAtPreparationUsd':6.99})

 def test_selected_r10_and_train_only_rows_are_required(self):
  with TemporaryDirectory()as folder:
   root=Path(folder);warm=root/'repair-parent';warm.mkdir()
   mapping={f'a{i}':f'b{i}'for i in range(64)}
   save_file({a:np.ones((2,3),dtype=np.float32)for a in mapping},str(warm/'adapters.safetensors'))
   save_file({b:np.ones((3,2),dtype=np.float32)for b in mapping.values()},str(warm/'adapter_model.safetensors'))
   mlx=training.sha(warm/'adapters.safetensors');hf=training.sha(warm/'adapter_model.safetensors')
   write=lambda p,x:p.write_text(json.dumps(x))
   state={'phase':'REMOVED','resourcesRemoved':True,'optimizerUpdates':128,'failure':None}
   write(warm/'previous-state.json',state)
   write(warm/'previous-manifest.json',{'kind':training.TIME_KIND,'recipe':training.TIME_RECIPE,'counts':training.TIME_COUNTS,'parentMapping':mapping})
   write(warm/'receipt.json',{'step':128,'factorsChangedFromParent':64,'mlxAdapterSha256':mlx,'hfAdapterSha256':hf})
   rows=[{'id':str(i),'split':'TRAIN','provenance':'POST_R10_SOURCE_BOUND_TEMPORAL_INTENT'if i<384 else'REPLAY'}for i in range(512)]
   (root/'train.jsonl').write_text(''.join(json.dumps(r)+'\n'for r in rows));(root/'dev.jsonl').write_text(''.join(json.dumps(r)+'\n'for r in dev_fixture()))
   write(root/'repair-freeze.json',{'kind':'R11_SOURCE_BOUND_TIME_DATA_PACKAGE','counts':training.SYMBOLIC_COUNTS,'testRowsInBundle':0,'trainSha256':training.sha(root/'train.jsonl'),'devSha256':training.sha(root/'dev.jsonl')})
   with patch.object(training,'SYMBOLIC_MLX',mlx),patch.object(training,'SYMBOLIC_HF',hf):
    manifest={'repairWarmstart':training.symbolic_warmstart(),'optimizerStateResumed':False,'parentMapping':mapping}
    training.verify_symbolic(root,manifest)
    write(warm/'previous-state.json',{**state,'resourcesRemoved':False})
    with self.assertRaisesRegex(ValueError,'closed_selected_r10'):training.verify_symbolic(root,manifest)
    write(warm/'previous-state.json',state)
    rows[0]['split']='TEST';(root/'train.jsonl').write_text(''.join(json.dumps(r)+'\n'for r in rows))
    freeze=json.loads((root/'repair-freeze.json').read_text());freeze['trainSha256']=training.sha(root/'train.jsonl');write(root/'repair-freeze.json',freeze)
    with self.assertRaisesRegex(ValueError,'train_only_sampler'):training.verify_symbolic(root,manifest)

if __name__=='__main__':unittest.main()
