"""Independent zoneinfo oracle and native token audit. No model weights or GPU allocation."""
from pathlib import Path
from datetime import datetime,timedelta,date,timezone
from zoneinfo import ZoneInfo
import argparse,calendar,hashlib,importlib.util,json

def expected_time(intent,reference):
    instant=datetime.fromisoformat(reference['now'].replace('Z','+00:00'))
    local=instant.astimezone(ZoneInfo(reference['timezone']))
    result={'date':local.date().isoformat(),'timezone':reference['timezone']}
    kind=intent['kind']
    if kind=='NOW':result['time']=local.strftime('%H:%M')
    elif kind=='MINUTES_FROM_NOW':
        target=(instant.astimezone(timezone.utc)+timedelta(minutes=intent['minutes'])).astimezone(ZoneInfo(reference['timezone']))
        result.update(date=target.date().isoformat(),time=target.strftime('%H:%M'))
    elif kind=='DAYS_FROM_TODAY':result['date']=(local.date()+timedelta(days=intent['days'])).isoformat()
    elif kind=='NEXT_WEEKDAY':result['date']=(local.date()+timedelta(days=(intent['isoWeekday']-local.isoweekday())%7 or 7)).isoformat()
    elif kind=='MONTH_OF_YEAR':
        year=local.year+intent['yearOffset'];month=intent['month']
        result.update(date=date(year,month,1).isoformat(),endDate=date(year,month,calendar.monthrange(year,month)[1]).isoformat())
    else:raise ValueError('unknown_intent')
    return result

def r12_operation(value):
    kind=value['kind']
    if kind in ('NOW','MINUTES_FROM_NOW','DAYS_FROM_TODAY'):return dict(value)
    if kind=='NEXT_WEEKDAY':return {'kind':'NEXT_WEEKDAY','isoWeekday':['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'].index(value['weekday'])+1}
    if kind=='MONTH_NEXT_YEAR':return {'kind':'MONTH_OF_YEAR','month':['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'].index(value['month'])+1,'yearOffset':1}
    raise ValueError('r12_unknown_operation')

def prepare(root,tokenizer_path,profile='r11'):
    from transformers import AutoTokenizer
    tokenizer=AutoTokenizer.from_pretrained(tokenizer_path,local_files_only=True)
    if (root/'data').exists():raise ValueError('temporal_data_already_exists')
    rows={split:[json.loads(line)for line in(root/f'{split.lower()}-authored.jsonl').read_text().splitlines()]for split in ['TRAIN','DEV','TEST']}
    counts={'TRAIN':536,'DEV':128,'TEST':144}if profile=='r13'else{'TRAIN':696,'DEV':128,'TEST':144}if profile in ('r12','r13')else{'TRAIN':512,'DEV':96,'TEST':144}
    assert {k:len(v)for k,v in rows.items()}==counts
    ids=set();queries=set();groups={};checked=0;calendar_checked=0;duration_checked=0
    for split,items in rows.items():
        for row in items:
            assert row['split']==split and row['id']not in ids
            query=row['query'].strip().casefold();assert query not in queries
            group=row['scenarioGroup'];assert group not in groups or groups[group]==split
            ids.add(row['id']);queries.add(query);groups[group]=split
            if row.get('intent'):
                if profile in ('r12','r13'):assert r12_operation(row['r12TimeValue'])==row['intent'],row['id']
                assert expected_time(row['intent'],row['reference'])==row['expectedTime'],row['id'];checked+=1;calendar_checked+=1
            elif row.get('family')=='duration-not-delay':
                assert (row['target'].get('timeIntents')is None if profile in ('r12','r13')else row['target']['timeIntents']==[]) and row['expectedTime']is None
                facts=row['target']['meaning']['facts'];duration=[f for f in facts if f['key']=='time.duration']
                assert len(duration)==1 and duration[0]['value']=={'amount':row['durationMinutes'],'operator':'LTE','unit':'MINUTES','measurementScope':'AVAILABLE_TOTAL','includes':['TRAVEL','ACTIVITY','RETURN']if profile in ('r12','r13')else['TRAVEL','RETURN']}
                assert not any(f['key'].startswith(('time.date','time.clock','time.original','time.visit_intent'))for f in facts)
                checked+=1;duration_checked+=1
            if split=='TEST':continue
            row['prefixIds']=tokenizer.apply_chat_template(row['messages'],tokenize=True,add_generation_prompt=True,enable_thinking=False,return_dict=False)
            row['targetIds']=tokenizer.encode(json.dumps(row['target'],ensure_ascii=False,separators=(', ',': ')),add_special_tokens=False)+[tokenizer.eos_token_id]
            assert 0<len(row['prefixIds']) and 1<len(row['targetIds']) and len(row['prefixIds'])+len(row['targetIds'])<=5120,row['id']
    (root/'data').mkdir()
    for split in ['TRAIN','DEV']:
        (root/'data'/f'{split.lower()}.jsonl').write_text(''.join(json.dumps(row,ensure_ascii=False)+'\n'for row in rows[split]))
    spec=importlib.util.spec_from_file_location('native_audit',Path(__file__).with_name('nuknuk-dense-data.py'));audit=importlib.util.module_from_spec(spec);spec.loader.exec_module(audit)
    native=audit.audit(root/'data',tokenizer_path,root/'output-schema.json')
    (root/'data/native-surface-audit.json').write_text(json.dumps(native,indent=2)+'\n')
    receipt={'kind':'R13_CORRECTION_INDEPENDENT_ORACLE_AND_NATIVE_AUDIT'if profile=='r13'else'R12_REPAIR_INDEPENDENT_ORACLE_AND_NATIVE_AUDIT'if profile in ('r12','r13')else'R11_TEMPORAL_INDEPENDENT_ORACLE_AND_NATIVE_AUDIT','calendarOracle':'Python datetime + zoneinfo, independent of TypeScript resolver','oracleMatched':checked,'calendarOracleMatched':calendar_checked,'negativeDurationChecks':duration_checked,'counts':counts,'testRowsInUpload':0,'nativeSurface':native['status'],'modelLoaded':False,'independentHumanReview':False}
    (root/'oracle-audit.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--profile',choices=['r11','r12','r13'],default='r11');p.add_argument('--package',type=Path,required=True);p.add_argument('--tokenizer',type=Path,required=True);args=p.parse_args();prepare(args.package,args.tokenizer,args.profile)
