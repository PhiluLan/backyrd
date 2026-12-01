"""Frozen synthetic native HTTP benchmark; never starts, stops or trains a model."""
from pathlib import Path
import argparse,hashlib,json,time,urllib.request,urllib.error

def evaluate(root,kind,limit=None,model_alias=None,expected_adapter=None):
    requests=json.loads((root/(kind+'-requests.json')).read_text())
    if limit:requests=requests[:limit]
    output=root/(kind+'-responses.jsonl')
    if output.exists():raise ValueError('native_evaluation_output_already_exists')
    with urllib.request.urlopen('http://127.0.0.1:8088/health',timeout=5)as r:health=json.load(r)
    expected_alias=model_alias or 'nuknuk-9b-'+kind
    if health.get('model')!=expected_alias:raise ValueError('native_evaluation_wrong_model')
    if any(row['body'].get('model')!=expected_alias for row in requests):raise ValueError('native_evaluation_request_alias_changed')
    adapter=health['adapterSha256']
    if expected_adapter is not None and adapter!=expected_adapter:raise ValueError('native_evaluation_wrong_adapter')
    failed_contracts=0
    with output.open('x')as log:
        for i,row in enumerate(requests):
            with urllib.request.urlopen('http://127.0.0.1:8088/health',timeout=5)as r:current=json.load(r)
            if current.get('model')!=health['model']or current.get('adapterSha256')!=adapter:raise ValueError('native_evaluation_model_changed')
            body=json.dumps(row['body'],ensure_ascii=False,separators=(',',':')).encode()
            if len(body)>65536:raise ValueError('native_evaluation_body_too_large')
            started=time.monotonic()
            result={'id':row['id'],'requestSha256':hashlib.sha256(body).hexdigest()}
            try:
                req=urllib.request.Request('http://127.0.0.1:8088/v1/chat/completions',data=body,headers={'Content-Type':'application/json'},method='POST')
                with urllib.request.urlopen(req,timeout=60)as response:result.update(status=response.status,response=json.load(response))
            except urllib.error.HTTPError as error:result.update(status=error.code,error=error.read(512).decode(errors='replace'))
            except Exception as error:result.update(status=0,error=type(error).__name__)
            result['seconds']=time.monotonic()-started
            log.write(json.dumps(result,ensure_ascii=False)+'\n');log.flush()
            print(json.dumps({'kind':kind,'case':i+1,'total':len(requests),'id':row['id'],'status':result['status'],'seconds':round(result['seconds'],2)}),flush=True)
            failed_contracts=failed_contracts+1 if result['status']==422 else 0
            if failed_contracts>=3:raise ValueError('native_evaluation_repeated_contract_failure')
            if result['status']==0:raise ValueError('native_evaluation_transport_lost')
            time.sleep(.5)
    (root/(kind+'-receipt.json')).write_text(json.dumps({'kind':kind,'modelAlias':expected_alias,'completed':len(requests),'adapterSha256':adapter,'requestsSha256':hashlib.sha256((root/(kind+'-requests.json')).read_bytes()).hexdigest(),'responsesSha256':hashlib.sha256(output.read_bytes()).hexdigest(),'productionDataUsed':False},indent=2)+'\n')
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,required=True);p.add_argument('--kind',choices=['r10','r11','r12','r13','r14','r15'],required=True);p.add_argument('--limit',type=int);p.add_argument('--model-alias');p.add_argument('--adapter-sha256');a=p.parse_args();evaluate(a.root,a.kind,a.limit,a.model_alias,a.adapter_sha256)
