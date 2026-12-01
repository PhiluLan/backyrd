"""CPU-only R14 token, split, native grammar and independent time-oracle admission."""
import argparse,hashlib,importlib.util,json
from pathlib import Path

def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def prepare(root,tokenizer_path,continuation=False):
 from transformers import AutoTokenizer
 t=AutoTokenizer.from_pretrained(tokenizer_path,local_files_only=True)
 oracle=load('oracle',Path(__file__).with_name('nuknuk-temporal-data.py'))
 audit=load('audit',Path(__file__).with_name('nuknuk-dense-data.py'))
 checked=0;duration=0
 data=root/'data';data.mkdir(exist_ok=False)
 for split,count in [('TRAIN',640),('DEV',96)]:
  rows=[json.loads(s)for s in(root/(split.lower()+'-authored.jsonl')).read_text().splitlines()]
  assert len(rows)==count
  for r in rows:
   assert r['split']==split
   if r.get('intent'):
    assert oracle.r12_operation(r['r12TimeValue'])==r['intent']
    assert oracle.expected_time(r['intent'],r['reference'])==r['expectedTime'],r['id'];checked+=1
   e=r.get('expectations')or{}
   facts=r['target']['meaning']['facts']
   if e.get('noVisitTime'):assert not any(f['key'].startswith(('time.date','time.clock','time.visit_intent'))and f['modality']in('REQUIRED','PREFERRED')for f in facts),r['id']
   if 'durationMinutes'in e:
    d=[f for f in facts if f['key']=='time.duration'];assert len(d)==1 and d[0]['value']['amount']==e['durationMinutes'] and d[0]['value']['measurementScope']=='AVAILABLE_TOTAL';duration+=1
   r['prefixIds']=t.apply_chat_template(r['messages'],tokenize=True,add_generation_prompt=True,enable_thinking=False,return_dict=False)
   r['targetIds']=t.encode(json.dumps(r['target'],ensure_ascii=False,separators=(', ',': ')),add_special_tokens=False)+[t.eos_token_id]
   assert len(r['prefixIds'])+len(r['targetIds'])<=5120,r['id']
  (data/(split.lower()+'.jsonl')).write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n'for r in rows))
 native=audit.audit(data,tokenizer_path,root/'output-schema.json')
 (data/'native-surface-audit.json').write_text(json.dumps(native,indent=2)+'\n')
 freeze={'kind':'R15_R14_BALANCED_SWISS_PACKAGE'if continuation else'R14_R13_SWISS_CONTEXT_PACKAGE','counts':{'TRAIN':640,'DEV':96},'optimizerUpdates':0,'independentOracleMatched':checked,'durationChecks':duration,'testUploadedForTraining':False,'independentHumanReview':False,'localTestCount':96 if continuation else 0,'files':{p.name:hashlib.sha256(p.read_bytes()).hexdigest()for p in data.iterdir()if p.is_file()}}
 (root/'training-freeze.json').write_text(json.dumps(freeze,indent=2)+'\n')
 print(json.dumps({**freeze,'nativeStatus':native['status'],'maximumTokens':native['maximumTokens']}))
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--package',type=Path,required=True);p.add_argument('--tokenizer',type=Path,required=True);p.add_argument('--continuation',action='store_true');a=p.parse_args();prepare(a.package,a.tokenizer,a.continuation)
