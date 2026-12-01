"""R15 prepaid and closed-R14 lineage guards, using synthetic CPU fixtures."""
import importlib.util,json,unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import numpy as np
from safetensors.numpy import save_file
HERE=Path(__file__).parent

def load(name):
 s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
training=load('nuknuk-dense-training');cloud=load('nuknuk-cloud-speed')
def dev():return[{'id':f'{family}-{i}','split':'DEV','family':family,'locale':'de-CH'}for family,count in training.R15_DEV_FAMILIES.items()for i in range(count)]
class R15Guards(unittest.TestCase):
 def test_prepaid_cap_does_not_expand_with_new_round(self):
  p={'kind':cloud.R15_BALANCE_KIND,'attemptDebitLimitUsd':8,'reserveUsd':2,'totalCeilingUsd':8,'runDebitCapUsd':6,'runCleanupAllowanceUsd':.25,'accountBalanceAtPreparationUsd':9.63,'budgetMode':'CURRENT_PREPAID_BALANCE_V1','cumulativeCampaignCeilingEnforced':False}
  self.assertAlmostEqual((cloud.training_budget(100,4,p)-100)*4/3600,5.75)
  for k,v in [('accountBalanceAtPreparationUsd',7.99),('reserveUsd',0),('runDebitCapUsd',8),('runCleanupAllowanceUsd',0),('cumulativeCampaignCeilingEnforced',True)]:
   with self.assertRaises(ValueError):cloud.training_budget(100,4,{**p,k:v})
 def test_full_swiss_dev_is_required(self):
  rows=dev();self.assertEqual(len(training.diagnostic_dev_rows(rows,training.R15_KIND)),96)
  for bad in [rows[:16],rows[:-1]+[rows[0]],[{**r,'split':'TRAIN'}for r in rows],[{**r,'locale':'de'}for r in rows]]:
   with self.assertRaises(ValueError):training.diagnostic_dev_rows(bad,training.R15_KIND)
 def test_r14_parent_exact_transpose_and_replay_are_required(self):
  with TemporaryDirectory()as tmp:
   r=Path(tmp);w=r/'repair-parent';w.mkdir();mapping={f'a{i}':f'b{i}'for i in range(64)}
   save_file({a:np.ones((2,3),dtype=np.float32)for a in mapping},str(w/'adapters.safetensors'))
   save_file({b:np.ones((3,2),dtype=np.float32)for b in mapping.values()},str(w/'adapter_model.safetensors'))
   mlx=training.sha(w/'adapters.safetensors');hf=training.sha(w/'adapter_model.safetensors');write=lambda p,x:p.write_text(json.dumps(x))
   state={'phase':'REMOVED','resourcesRemoved':True,'optimizerUpdates':160,'failure':None};write(w/'previous-state.json',state)
   previous={'kind':training.R14_KIND,'recipe':training.R14_RECIPE,'counts':training.R14_COUNTS,'parentMapping':mapping};write(w/'previous-manifest.json',previous)
   write(w/'receipt.json',{'step':160,'factorsChangedFromParent':64,'mlxAdapterSha256':mlx,'hfAdapterSha256':hf})
   rows=[{'id':str(i),'split':'TRAIN','provenance':'R15_BALANCED_SWISS_CONTRAST'if i<384 else'REPLAY','source':'NEW'if i<384 else'R15_R13_TRAIN_RETENTION'if i<512 else'R15_R10_TRAIN_REPLAY'}for i in range(640)]
   (r/'train.jsonl').write_text(''.join(json.dumps(x)+'\n'for x in rows));(r/'dev.jsonl').write_text(''.join(json.dumps(x)+'\n'for x in dev()))
   write(r/'native-surface-audit.json',{'status':'PASS'});freeze={'kind':'R15_R14_BALANCED_SWISS_PACKAGE','counts':training.R15_COUNTS,'independentOracleMatched':295,'testUploadedForTraining':False,'localTestCount':96,'files':{n:training.sha(r/n)for n in ['train.jsonl','dev.jsonl','native-surface-audit.json']}};write(r/'repair-freeze.json',freeze)
   with patch.object(training,'R15_MLX',mlx),patch.object(training,'R15_HF',hf):
    manifest={'kind':training.R15_KIND,'repairWarmstart':training.r15_warmstart(),'optimizerStateResumed':False,'parentMapping':mapping}
    training.verify_r15(r,manifest)
    altered=dict(freeze);altered['files']={**freeze['files'],'test.jsonl':'not-permitted'};write(r/'repair-freeze.json',altered)
    with self.assertRaises(ValueError):training.verify_r15(r,manifest)
    write(r/'repair-freeze.json',freeze)
    save_file({b:np.zeros((3,2),dtype=np.float32)for b in mapping.values()},str(w/'adapter_model.safetensors'))
    with self.assertRaises(ValueError):training.verify_r15(r,manifest)
    save_file({b:np.ones((3,2),dtype=np.float32)for b in mapping.values()},str(w/'adapter_model.safetensors'))
    for field,value in [('resourcesRemoved',False),('optimizerUpdates',174),('failure','synthetic')]:
     write(w/'previous-state.json',{**state,field:value})
     with self.assertRaises(ValueError):training.verify_r15(r,manifest)
    write(w/'previous-state.json',state)
    write(w/'previous-manifest.json',{**previous,'kind':training.R12_KIND})
    with self.assertRaises(ValueError):training.verify_r15(r,manifest)
    write(w/'previous-manifest.json',previous)
    rows[-1]['source']='NEW';(r/'train.jsonl').write_text(''.join(json.dumps(x)+'\n'for x in rows));freeze['files']['train.jsonl']=training.sha(r/'train.jsonl');write(r/'repair-freeze.json',freeze)
    with self.assertRaisesRegex(ValueError,'sampler_changed'):training.verify_r15(r,manifest)
if __name__=='__main__':unittest.main()
