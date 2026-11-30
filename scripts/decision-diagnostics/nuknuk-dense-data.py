"""CPU-only audit of training token sequences against the deployed decoder.

JSON Schema validity alone does not prove that a constrained decoder admits
the training surface. This command uses the installed native tokenizer and
LLGuidance without importing MLX or loading model weights.
"""
from pathlib import Path
import argparse
import copy
import hashlib
import importlib.metadata
import importlib.util
import json
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def target_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(', ', ': '))


def conditioned_query_variant(first, row):
    """Admit R10 reference counterfactuals within one split and scenario only.

    Equivalent ISO spellings of an instant are not different model inputs.
    Query-only split separation remains mandatory in the combined audit.
    """
    provenance = 'POST_R9_TIME_FOCUS_CONTRAST'
    if (first.get('provenance') != provenance or row.get('provenance') != provenance
            or first.get('split') != row.get('split')
            or first.get('split') not in ('TRAIN', 'DEV', 'TEST')
            or first.get('scenarioGroup') != row.get('scenarioGroup')
            or first.get('family') != row.get('family')):
        return False
    def identity(example):
        ref = example['reference']
        instant = datetime.fromisoformat(ref['now'].replace('Z', '+00:00'))
        if instant.tzinfo is None:
            raise ValueError('dense9b_conditioned_reference_requires_timezone')
        return instant.astimezone(timezone.utc), ZoneInfo(ref['timezone']).key
    return identity(first) != identity(row)


def validate_references(target):
    """Check graph identity before tokenization; never silently repair a label."""
    meaning = target['meaning']
    entities = meaning.get('entities', [])
    facts = meaning['facts']
    weather = meaning.get('weatherConditions', [])
    extensions = meaning.get('extensions', [])
    groups = (entities, facts, weather, extensions)
    all_ids = [item['id'] for group in groups for item in group]
    if len(set(all_ids)) != len(all_ids):
        raise ValueError('dense9b_duplicate_graph_id')
    entity_ids = {x['id'] for x in entities}
    fact_ids = {x['id'] for x in facts}
    condition_ids = fact_ids | {x['id'] for x in weather}
    for item in entities:
        if any(member not in entity_ids or member == item['id'] for member in item.get('members', [])):
            raise ValueError('dense9b_invalid_entity_member')
    for group in (facts, weather, extensions):
        for item in group:
            if any(subject not in entity_ids for subject in item.get('subjectIds', [])):
                raise ValueError('dense9b_invalid_subject_entity')
            reference = item.get('value', {}).get('referenceEntityId')
            if reference is not None and reference not in entity_ids:
                raise ValueError('dense9b_invalid_distance_reference')
    def walk(value):
        if isinstance(value, list):
            for item in value:
                walk(item)
        elif isinstance(value, dict):
            for key, item in value.items():
                allowed = fact_ids if key in ('factId', 'factIds') else condition_ids
                if key in ('factId', 'conditionFactId') and item not in allowed:
                    raise ValueError('dense9b_invalid_logic_reference')
                if key == 'factIds' and any(id not in fact_ids for id in item):
                    raise ValueError('dense9b_invalid_binding_reference')
                if key == 'relatedIds' and any(id not in all_ids for id in item):
                    raise ValueError('dense9b_invalid_uncertainty_reference')
                walk(item)
    walk({key: value for key, value in meaning.items() if key not in ('entities', 'facts')})


def system_reference(template, reference):
    """Replace only the existing canonical R15 calendar block."""
    pattern = r'(?<=NORMALIZATION_REFERENCE \(nur Rechenhilfe, niemals Nutzerwunsch\):\n)[^\n]+'
    if len(re.findall(pattern, template)) != 1:
        raise ValueError('dense9b_missing_unique_reference_block')
    now = datetime.fromisoformat(reference['now'].replace('Z', '+00:00')).astimezone(ZoneInfo(reference['timezone']))
    weekdays = ['Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag']
    calendar = {'today':now.date().isoformat(), 'tomorrow':(now+timedelta(days=1)).date().isoformat(),
        'localTime':now.strftime('%H:%M'), 'days':[
            {'date':(now+timedelta(days=i)).date().isoformat(),
             'weekday':weekdays[(now+timedelta(days=i)).weekday()]} for i in range(14)]}
    return re.sub(pattern, json.dumps({'reference':reference,'calendar':calendar},
                  ensure_ascii=False,separators=(',',':')), template)


def validate_semantic_checks(target, checks):
    """Explicit authored dataset assertions; never infer intent from user prose.

    JSON/grammar validity cannot detect a missing age or a wrong comparison
    operator. These assertions reject the observed loss/scope/polarity errors
    in a repair label before it can be exported as a training target.
    """
    validate_references(target)
    meaning=target['meaning'];facts=meaning['facts'];entities={e['id']:e for e in meaning.get('entities',[])}
    def matches(actual,wanted):
        return all(actual.get(key)==value for key,value in wanted.items())
    for wanted in checks.get('required',[]):
        if not any(matches(f,wanted)for f in facts):raise ValueError('dense9b_semantic_missing_or_changed_fact')
    for wanted in checks.get('requiredExtensions',[]):
        if not any(matches(x,wanted)for x in meaning.get('extensions',[])):
            raise ValueError('dense9b_semantic_missing_priority_or_language_extension')
    for unwanted in checks.get('forbidden',[]):
        if any(matches(f,unwanted)for f in facts):raise ValueError('dense9b_semantic_forbidden_fact')
    if any(f['key']in checks.get('forbidKeys',[])for f in facts):raise ValueError('dense9b_semantic_unrequested_key')
    for id,kind in checks.get('entityKinds',{}).items():
        if entities.get(id,{}).get('kind')!=kind:raise ValueError('dense9b_semantic_entity_kind')
    for id,members in checks.get('entityMembers',{}).items():
        if sorted(entities.get(id,{}).get('members',[]))!=sorted(members):raise ValueError('dense9b_semantic_group_membership')
    for id,n in checks.get('exclusiveCounts',{}).items():
        values=[f['value']for f in facts if f['key']=='people.count'and id in f.get('subjectIds',[])]
        if not values or any(v.get('operator')!='EQ'or v.get('amount')!=n or v.get('unit')!='PEOPLE'for v in values):
            raise ValueError('dense9b_semantic_conflicting_count')
    for scope in checks.get('onlyScopes',[]):
        for f in facts:
            if f['key']==scope['key']and('value'not in scope or f['value']==scope['value']):
                if f.get('subjectIds')!=scope['subjectIds']:raise ValueError('dense9b_semantic_wrong_scope')
    conditional=checks.get('conditionalAreas')
    if conditional:
        cid=conditional['conditionId'];conditions=meaning.get('weatherConditions',[])
        if not any(w['id']==cid and w['state']==conditional['state']and w['role']=='CONDITIONAL'for w in conditions):
            raise ValueError('dense9b_semantic_weather_condition')
        def active(node,truth):
            if node is None:return set()
            if node['kind']=='FACT':return{node['factId']}
            if node['kind']=='ALL':return set().union(*(active(c,truth)for c in node['children']))
            if node['kind']=='IF'and node['conditionFactId']==cid:return active(node['then']if truth else node['else'],truth)
            raise ValueError('dense9b_semantic_weather_logic')
        for truth,key in [(True,'then'),(False,'else')]:
            ids=active(meaning.get('logic'),truth)
            areas=[f['value']['text']for f in facts if f.get('id')in ids and f['key']=='offer.area'and f['modality']=='REQUIRED']
            if sorted(areas)!=sorted(conditional[key])or not set(conditional['commonFactIds'])<=ids:
                raise ValueError('dense9b_semantic_weather_branch_or_common_fact')


def repair_rows(previous, catalog, corrections, tokenizer, retired_queries):
    """Apply exact, reviewed errata and add authored contrasts, preserving history."""
    rows = copy.deepcopy(previous)
    template = rows['TRAIN'][0]['messages'][0]['content']
    seen_corrections = set()
    corrections_by_id = {c['id']: c for c in corrections}
    if len(corrections_by_id) != len(corrections):
        raise ValueError('dense9b_duplicate_correction_id')
    for split, items in rows.items():
        for row in items:
            correction = corrections_by_id.get(row['id'])
            if correction is not None:
                if split != 'TRAIN' or row['target'] != correction['before'] or row['query'] != correction['query']:
                    raise ValueError('dense9b_stale_correction_source:' + row['id'])
                row['target'] = copy.deepcopy(correction['correctedTarget'])
                row['source'] = 'R2_CONFIRMED_DESSERT_ERRATUM'
                seen_corrections.add(row['id'])
    if seen_corrections != set(corrections_by_id):
        raise ValueError('dense9b_missing_correction_source')
    for case in catalog:
        if case['split'] not in ('TRAIN','DEV'):
            raise ValueError('dense9b_repair_catalog_test_leakage')
        if case.get('provenance')=='POST_R3_COVERAGE_GAP_SYNTHETIC_CONTRAST'and not case.get('semanticChecks'):
            raise ValueError('dense9b_missing_integrated_semantic_checks')
        rows[case['split']].append({key:copy.deepcopy(case[key]) for key in
            ('id','scenarioGroup','family','split','query','rubric','reference','provenance')})
        row = rows[case['split']][-1]
        for key in ('locale','semanticChecks','authoredStyle','nativeDialectProvenanceVerified'):
            if key in case:row[key]=copy.deepcopy(case[key])
        row.update({'source':'R2_DIAGNOSIS_DERIVED_CONTRAST', 'target':copy.deepcopy(case['expected']),
            'messages':[{'role':'system','content':system_reference(template,case['reference'])},
                        {'role':'user','content':json.dumps({'request':case['query']},ensure_ascii=False)}]})
    split_sets = {}
    for split, items in rows.items():
        ids, queries, groups = set(), set(), set()
        for row in items:
            query = row['query'].strip().casefold()
            if row['id'] in ids or query in queries:
                raise ValueError('dense9b_duplicate_repair_row:' + row['id'])
            if query in retired_queries:
                raise ValueError('dense9b_retired_test_query_in_repair_training:' + row['id'])
            if row.get('split',split) != split:
                raise ValueError('dense9b_repair_split_mismatch')
            validate_references(row['target'])
            if 'semanticChecks'in row:validate_semantic_checks(row['target'],row['semanticChecks'])
            row['prefixIds'] = tokenizer.apply_chat_template(row['messages'],tokenize=True,
                add_generation_prompt=True,enable_thinking=False,return_dict=False)
            row['targetIds'] = tokenizer.encode(target_text(row['target']),add_special_tokens=False)+[tokenizer.eos_token_id]
            if len(row['prefixIds'])+len(row['targetIds']) > 5120:
                raise ValueError('dense9b_repair_no_truncation:' + row['id'])
            ids.add(row['id']); queries.add(query); groups.add(row['scenarioGroup'])
        split_sets[split] = (ids,queries,groups)
    if any(a & b for a,b in zip(split_sets['TRAIN'],split_sets['DEV'])):
        raise ValueError('dense9b_repair_train_dev_overlap')
    return rows


def validate_rows(rows, tokenizer, accepted_tokens):
    """Inject the real matcher in production; reject any partial admission."""
    seen_ids, seen_queries, groups = set(), {}, set()
    maximum = 0
    for row in rows:
        query = row['query'].strip().casefold()
        if row['id'] in seen_ids or any(not conditioned_query_variant(prior, row)
                for prior in seen_queries.get(query, [])):
            raise ValueError('dense9b_duplicate_training_id_or_query:' + row['id'])
        if row.get('split') == 'TEST':
            raise ValueError('dense9b_test_in_training_surface')
        if [m['role'] for m in row['messages']] != ['system', 'user']:
            raise ValueError('dense9b_training_message_roles')
        if json.loads(row['messages'][1]['content']) != {'request': row['query']}:
            raise ValueError('dense9b_training_request_changed')
        if (row.get('provenance') == 'POST_R9_TIME_FOCUS_CONTRAST'
                and system_reference(row['messages'][0]['content'], row['reference'])
                    != row['messages'][0]['content']):
            raise ValueError('dense9b_conditioned_system_reference_changed')
        if row.get('provenance')=='POST_R3_COVERAGE_GAP_SYNTHETIC_CONTRAST'and not row.get('semanticChecks'):
            raise ValueError('dense9b_missing_integrated_semantic_checks')
        if 'semanticChecks'in row:validate_semantic_checks(row['target'],row['semanticChecks'])
        prefix = tokenizer.apply_chat_template(row['messages'], tokenize=True,
            add_generation_prompt=True, enable_thinking=False, return_dict=False)
        target = tokenizer.encode(target_text(row['target']), add_special_tokens=False)
        target.append(tokenizer.eos_token_id)
        if prefix != row['prefixIds'] or target != row['targetIds']:
            raise ValueError('dense9b_training_native_token_mismatch:' + row['id'])
        length = len(prefix) + len(target)
        if not prefix or len(target) < 2 or length > 5120:
            raise ValueError('dense9b_training_no_silent_truncation:' + row['id'])
        if accepted_tokens(target) != len(target):
            raise ValueError('dense9b_training_target_rejected_by_decoder:' + row['id'])
        seen_ids.add(row['id']); seen_queries.setdefault(query, []).append(row); groups.add(row['scenarioGroup'])
        maximum = max(maximum, length)
    if not rows:
        raise ValueError('dense9b_empty_training_split')
    return {'ids': seen_ids, 'queries': set(seen_queries), 'groups': groups,
            'rows': len(rows), 'maximumTokens': maximum}


def audit(data, tokenizer_path, schema_path):
    from transformers import AutoTokenizer
    import llguidance
    from llguidance.hf import from_tokenizer
    tokenizer = AutoTokenizer.from_pretrained(tokenizer_path, local_files_only=True)
    native = from_tokenizer(tokenizer)
    grammar = llguidance.JsonCompiler(separators=(', ', ': '), whitespace_pattern='').compile(
        schema_path.read_text())
    accept = lambda ids: llguidance.LLMatcher(native, grammar).validate_tokens(ids)
    results = {}
    for split in ('TRAIN', 'DEV'):
        rows = [json.loads(line) for line in (data / (split.lower()+'.jsonl')).read_text().splitlines()]
        results[split] = validate_rows(rows, tokenizer, accept)
    for key in ('ids', 'queries', 'groups'):
        if results['TRAIN'][key] & results['DEV'][key]:
            raise ValueError('dense9b_combined_train_dev_overlap:' + key)
    sample = json.loads((data/'train.jsonl').read_text().splitlines()[0])['target']
    compact = tokenizer.encode(json.dumps(sample, ensure_ascii=False, separators=(',', ':')),
                               add_special_tokens=False) + [tokenizer.eos_token_id]
    if accept(compact) == len(compact):
        raise ValueError('dense9b_negative_compact_surface_control_did_not_fail')
    files = {name: sha(data/name) for name in ('train.jsonl', 'dev.jsonl')}
    tokenizer_files = {name: sha(tokenizer_path/name) for name in
                       ('tokenizer.json', 'tokenizer_config.json', 'chat_template.jinja')}
    return {'kind': 'NUKNUK_NATIVE_TRAINING_SURFACE_AUDIT_V1', 'status': 'PASS',
        'counts': {k: v['rows'] for k,v in results.items()}, 'files': files,
        'sourceSha256': sha(__file__), 'schemaSha256': sha(schema_path),
        'tokenizerFiles': tokenizer_files,
        'runtime': {n: importlib.metadata.version(n) for n in ('transformers','tokenizers','llguidance')},
        'separators': [', ', ': '], 'whitespacePattern': '',
        'allTargetsIncludingEosAccepted': True, 'allNativePrefixesAndTargetsIdentical': True,
        'compactNegativeControlRejected': True, 'trainDevOverlap': False,
        'maximumTokens': max(v['maximumTokens'] for v in results.values()),
        'modelLoaded': False, 'semanticCorrectnessProven': False}



def calibrated_replay(rows, count=864):
    """Reproducible family/locale-stratified replay, preserving entire rows."""
    import random
    from collections import defaultdict
    buckets=defaultdict(list)
    for row in rows:
        locale=row.get('locale') or ('de-CH' if row['id'].endswith('de-ch') else 'de')
        buckets[(row.get('family',row['id'].split('-')[0]),locale)].append(row)
    rng=random.Random(20261129)
    for key in sorted(buckets):rng.shuffle(buckets[key])
    result=[]
    while len(result)<count:
        before=len(result)
        for key in sorted(buckets):
            if buckets[key]:result.append(buckets[key].pop())
            if len(result)==count:break
        if before==len(result):raise ValueError('calibrated_replay_insufficient_source')
    return result

def prepare_repair(args):
    from transformers import AutoTokenizer
    source = Path(__file__).with_name('nuknuk-dense-repair-cases.py')
    spec = importlib.util.spec_from_file_location('repair_cases', source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    integrated=getattr(args,'repair_catalog','r2')=='integrated-v1'
    calibrated=getattr(args,'repair_catalog','r2')=='calibrated-v1'
    polish=getattr(args,'repair_catalog','r2')=='swiss-polish-v1'
    catalog = module.swiss_polish_catalog() if polish else module.calibrated_repair_catalog()+module.swiss_language_catalog() if calibrated else module.integrated_repair_catalog()if integrated else module.repair_catalog()
    previous = {split: [json.loads(line) for line in
        (args.previous/(split.lower()+'.jsonl')).read_text().splitlines()] for split in ('TRAIN','DEV')}
    if polish:
        import random
        candidates=list(previous['TRAIN']);random.Random(20261130).shuffle(candidates)
        previous['TRAIN']=candidates[:80]
    elif calibrated:
        previous['TRAIN']=calibrated_replay(previous['TRAIN'])
    corrections = json.loads(args.errata.read_text())['corrections']
    retired = json.loads(args.retired_test.read_text())['cases']
    tokenizer = AutoTokenizer.from_pretrained(args.tokenizer, local_files_only=True)
    rows = repair_rows(previous, catalog, corrections, tokenizer,
                       {case['query'].strip().casefold() for case in retired})
    # Do not replace a prior run, admitted bundle, or partially built package.
    args.data.mkdir(parents=True, exist_ok=False)
    for split, items in rows.items():
        (args.data/(split.lower()+'.jsonl')).write_text(''.join(
            json.dumps(row,ensure_ascii=False)+'\n' for row in items))
    (args.data/'contrast-catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n')
    receipt = {'kind':'NUKNUK_SWISS_COVERAGE_POLISH_DATA_V1'if polish else'NUKNUK_POST_R4_SWISS_CALIBRATED_DATA_V1'if calibrated else'NUKNUK_POST_R3_INTEGRATED_REPAIR_DATA_V1'if integrated else'NUKNUK_R2_DIAGNOSIS_REPAIR_DATA_V1',
        'counts':{k:len(v)for k,v in rows.items()},
        'newContrastCounts':{k:sum(c['split']==k for c in catalog)for k in rows},
        'scenarioGroups':{k:len({c['scenarioGroup']for c in catalog if c['split']==k})for k in rows},
        'changedPreviousIds':sorted(c['id']for c in corrections),
        'previousFiles':{k:sha(args.previous/(k.lower()+'.jsonl'))for k in rows},
        'sourceSha256':sha(__file__),'contrastSourceSha256':sha(source),
        'errataSha256':sha(args.errata),'retiredTestSha256':sha(args.retired_test),
        'retiredTestRole':'DIAGNOSIS_ONLY_NOT_INDEPENDENT_TEST',
        'exactRetiredQueriesInTraining':0,'independentHumanReview':False,
        'newCandidateTrained':False,'cloudAdmissionGranted':False,
        'modelLoaded':False,'gpuAllocated':False}
    (args.data/'audit.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('data','tokenizer','schema','output'):
        parser.add_argument('--'+name, type=Path, required=True)
    parser.add_argument('--prepare-repair',action='store_true')
    parser.add_argument('--repair-catalog',choices=['r2','integrated-v1','calibrated-v1','swiss-polish-v1'],default='r2')
    for name in ('previous','errata','retired-test'):
        parser.add_argument('--'+name,type=Path)
    args = parser.parse_args()
    if args.prepare_repair:
        if not all((args.previous,args.errata,args.retired_test)):
            parser.error('--prepare-repair requires --previous, --errata and --retired-test')
        prepare_repair(args)
    result = audit(args.data, args.tokenizer, args.schema)
    with args.output.open('x') as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2); stream.write('\n')
    print(json.dumps({'status':result['status'],'counts':result['counts'],'modelLoaded':False}))
