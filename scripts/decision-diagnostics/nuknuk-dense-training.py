"""Offline 9B campaign preparation and bounded GPU LoRA training.

The deployed caller remains MLX. GPU training uses the represented MLX base,
not an unrelated BF16 checkpoint. TEST never enters this worker's bundle.
"""
from pathlib import Path
import argparse
import hashlib
import importlib.util
import json
import math
import os
import shutil
import time

KIND = 'NUKNUK_DENSE9B_REPRESENTED_BASE_SFT_V1'
CONTINUATION_KIND = 'NUKNUK_DENSE9B_WEIGHTS100_CONTINUATION_V1'
GRAMMAR_KIND = 'NUKNUK_DENSE9B_GRAMMAR_CORRECTED_BROAD_SFT_V1'
REPAIR_KIND = 'NUKNUK_DENSE9B_HUMAN_CALIBRATED_REPAIR_SFT_V1'
REPAIR_MLX = 'f9b4b30d48ce09b11d364094ecdb1c005a9c4ca1b9cd4713dcea8a36589631cf'
REPAIR_HF = '7be38e6ef97829f5e48c9ab070cc95d7bdb87e1a633bccf9e4804d19d51cb41c'
REPAIR_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':5e-5,
                 'warmupFraction':.07,'weightDecay':0.0,'seed':20261127,
                 'checkpointEvery':100,'repairRepeats':4}
INTEGRATED_KIND = 'NUKNUK_DENSE9B_INTEGRATED_REPAIR_SFT_V1'
INTEGRATED_MLX = '27e833b49c987f84de344dbf64175d653c95b501211b454a15e6dfd6fc4ac652'
INTEGRATED_HF = '96873f15e3d776f76b729fd39fe6e35b3493bf59d4799de6712a4cdd72df5439'
INTEGRATED_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':2e-5,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261128,'checkpointEvery':100,
    'repairRepeats':4,'repairProvenance':'POST_R3_COVERAGE_GAP_SYNTHETIC_CONTRAST'}
SWISS_KIND = 'NUKNUK_DENSE9B_CALIBRATED_SWISS_SFT_V1'
SWISS_MLX = '19ef0f6f9b906eaf3644d5e6e76d292e80efd9a14acd9981fd0a01cee33812e8'
SWISS_HF = '305d8916fe275673acb9225daf9b7a0d22f597422686ed28953d938d24777afb'
SWISS_COUNTS = {'TRAIN':1888,'DEV':1068}
SWISS_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':1e-5,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261129,'checkpointEvery':100,
    'repairRepeats':3,'repairProvenance':'POST_R4_CALIBRATED_SEMANTIC_CONTRAST'}


def swiss_warmstart():
    return {'mlxSha256':SWISS_MLX,'hfSha256':SWISS_HF,'priorOptimizerUpdates':930,
        'optimizerStateResumed':False,'repairRows':1024,'processedExamples':2400,'updates':600}


POLISH_KIND = 'NUKNUK_DENSE9B_SWISS_COVERAGE_POLISH_SFT_V1'
POLISH_COUNTS = {'TRAIN':400,'DEV':1228}
POLISH_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':5e-6,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261130,'checkpointEvery':50}

ALIGNMENT_KIND = 'NUKNUK_DENSE9B_SWISS_PAIRED_ALIGNMENT_SFT_V1'
ALIGNMENT_RESUME_KIND = 'NUKNUK_DENSE9B_SWISS_ALIGNMENT_WEIGHTS_CONTINUATION_V1'
ALIGNMENT_COUNTS = {'TRAIN':1392,'DEV':1684}
ALIGNMENT_MLX = '901fe6c089fe072d8751e5062ec02dc238a69d72cf24c4f776b71848fc6f004e'
ALIGNMENT_HF = 'cc82588473926d31b9cbad0a80c1015fb7ff5b0f7891af900574398c67f87430'
ALIGNMENT_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':5e-6,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261201,'checkpointEvery':60}

TARGETED_KIND = 'NUKNUK_DENSE9B_RECURRING_ERRORS_SFT_V1'
TARGETED_MLX = 'c3897cbb9bf3e43331ee467c5a2da2d0c4fad1f41b198f2b0475adbe14abaa4f'
TARGETED_HF = '54a991c3a74d2bf58db9316a7bfac11b76ffc321016fae4be4a986d94dd778f0'
TARGETED_COUNTS = {'TRAIN':624,'DEV':1762}
TARGETED_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':5e-6,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261202,'checkpointEvery':40}


FIELD_KIND = 'NUKNUK_DENSE9B_R7_MISSING_FIELDS_SFT_V1'
FIELD_MLX = '2eea90c42a5ac9be792e867bf2348dd3580b7b6fa83fd22b95a8243f9aeea49b'
FIELD_HF = '9c7902cf08fdc1aabdb5eef4248f704e108ea4cc1a963a5f1efb2306007f9f04'
FIELD_COUNTS = {'TRAIN':1024,'DEV':1890}
FIELD_RECIPE = {'epochs':2,'gradientAccumulation':4,'learningRate':1e-5,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261203,'checkpointEvery':256}


CALENDAR_KIND = 'NUKNUK_DENSE9B_R8_CALENDAR_LOCATION_SFT_V1'
CALENDAR_MLX = '57364225e0b23a50ddef41e44a7cb423fa9cdffd242b4c331eb735adccf6f2bd'
CALENDAR_HF = 'c577e2e61d0f2df0bfd51a9f418df873b5ef6f7af2e4c3b8ff0025a8a211468e'
CALENDAR_COUNTS = {'TRAIN':512,'DEV':1954}
CALENDAR_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':1e-5,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261204,'checkpointEvery':64}
TIME_KIND = 'NUKNUK_DENSE9B_R9_TIME_FOCUS_SFT_V1'
TIME_MLX = '881d5dd4ecd516cea5d325c0a14c6a13ccdeba95b98d3548b9ac75a490f40d31'
TIME_HF = 'a1a850e7628e3bfe88a326a3243ab5e05b21bde05febc1ba96525316eb9789c0'
TIME_COUNTS = {'TRAIN':512,'DEV':2066}
TIME_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':1e-5,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261205,'checkpointEvery':64}

SYMBOLIC_KIND = 'NUKNUK_DENSE9B_R10_SYMBOLIC_TIME_SFT_V1'
SYMBOLIC_MLX = '8ce019ee73a672fb138b147601fbf4cc481132963cc18527a449978e4fd9a53f'
SYMBOLIC_HF = 'f6ab13746409d4ec1961bfc79c9a18cc8c93d880e49c384ba588c589f8718d4e'
SYMBOLIC_COUNTS = {'TRAIN':512,'DEV':96}
SYMBOLIC_RECIPE = {'epochs':1,'gradientAccumulation':4,'learningRate':1e-5,
    'warmupFraction':.07,'weightDecay':0.0,'seed':20261206,'checkpointEvery':64}

R12_KIND = 'NUKNUK_DENSE9B_R10_TYPED_VISIT_CTO_REPAIR_V1'
R12_COUNTS = {'TRAIN':696,'DEV':128}
R12_RECIPE = {**SYMBOLIC_RECIPE,'seed':20261207,'checkpointEvery':87}
R12_DEV_FAMILIES = {'now':6,'next-weekday':14,'plus-90':8,'plus-120':8,'days':12,'month-next-year':12,
    'duration-not-delay':8,'negated-delay':6,'booking-polarity':8,'guidance-polarity':8,'area-grounding':8,
    'sequence-same-place':8,'location-intent':6,'group-age':8,'context-no-extra-demand':8}

R13_KIND = 'NUKNUK_DENSE9B_R12_DEV_CORRECTION_V1'
R13_MLX = '775cab0513ccd975cdeb6f38d9b02c6aca5d4bcedd0ebf42ae6dfe8caafe5feb'
R13_HF = '4e122cb8fd24670dca275283b3d1ef7090365573b2a967356229d0ae43364d6c'
R13_COUNTS = {'TRAIN':536,'DEV':128}
R13_RECIPE = {**SYMBOLIC_RECIPE,'epochs':2,'learningRate':5e-6,'seed':20261208,'checkpointEvery':134}

R14_KIND = 'NUKNUK_DENSE9B_R13_SWISS_CONTEXT_V1'
R14_MLX = '90ac651c1a59bfbca6211cb75d027c22f2f8565bc493273a6e887d708364b4cc'
R14_HF = '9564a484850f9190fafc75fa4faed3a58fd203f49f726c4f06e40f75ea001c98'
R14_COUNTS = {'TRAIN':640,'DEV':96}
R14_RECIPE = {**R13_RECIPE,'epochs':1,'seed':20261209,'checkpointEvery':80}
R14_DEV_FAMILIES = {f:8 for f in ('weekday','days','now','delay','duration','destination','temperature','booking','guidance','negated-delay','context','same-place')}

R15_KIND = 'NUKNUK_DENSE9B_R14_BALANCED_SWISS_V1'
R15_MLX = 'b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb'
R15_HF = '1da303dd31ee840abd1a14030151c8b62b1f31c03a312743f3e48046e68c1189'
R15_COUNTS = {'TRAIN':640,'DEV':96}
R15_RECIPE = {**R14_RECIPE,'seed':20261210}
R15_DEV_FAMILIES = {'weekday':28,'temperature':16,'same-place':16,'booking':12,'time-boundary':24}

SYMBOLIC_DEV_FAMILIES = {**{f:14 for f in ('now','next-weekday','plus-90','plus-120','days','month-next-year')},
    'duration-not-delay':6, 'negated-delay':6}

def diagnostic_dev_rows(rows, kind):
    """Full R11 DEV diagnostics. Loss remains diagnostic, never a release gate."""
    if kind in (R14_KIND,R15_KIND):
        from collections import Counter
        if(len(rows)!=96 or len({r.get('id')for r in rows})!=96 or any(r.get('split')!='DEV' or r.get('locale')!='de-CH'for r in rows) or Counter(r.get('family')for r in rows)!=(R15_DEV_FAMILIES if kind==R15_KIND else R14_DEV_FAMILIES)):raise ValueError('r14_complete_swiss_dev_required')
        return rows
    if kind not in (SYMBOLIC_KIND,R12_KIND,R13_KIND):
        return rows[:16]
    expected = R12_DEV_FAMILIES if kind in (R12_KIND,R13_KIND) else SYMBOLIC_DEV_FAMILIES
    total = R12_COUNTS['DEV'] if kind in (R12_KIND,R13_KIND) else SYMBOLIC_COUNTS['DEV']
    from collections import Counter
    if (len(rows)!=total or any(not isinstance(r,dict) or not isinstance(r.get('id'),str) or not r['id'].strip() or not isinstance(r.get('family'),str) for r in rows) or len({r.get('id')for r in rows})!=total
            or any(r.get('split')!='DEV'for r in rows)
            or Counter(r.get('family')for r in rows)!=expected
            or any({r.get('locale')for r in rows if r.get('family')==family}!={'de','de-CH'} for family in expected)):
        raise ValueError('symbolic_complete_diverse_dev_required')
    return rows


def r13_warmstart():
    return {'mlxSha256':R13_MLX,'hfSha256':R13_HF,'priorOptimizerUpdates':174,
        'optimizerStateResumed':False,'repairRows':312,'processedExamples':1072,'updates':268}

def r12_warmstart():
    return {**symbolic_warmstart(),'repairRows':568,'processedExamples':696,'updates':174}

def symbolic_warmstart():
    return {'mlxSha256':SYMBOLIC_MLX,'hfSha256':SYMBOLIC_HF,'priorOptimizerUpdates':128,
        'optimizerStateResumed':False,'repairRows':384,'processedExamples':512,'updates':128}


def time_warmstart():
    return {'mlxSha256':TIME_MLX,'hfSha256':TIME_HF,'priorOptimizerUpdates':128,
        'optimizerStateResumed':False,'repairRows':256,'processedExamples':512,'updates':128}


def calendar_warmstart():
    return {'mlxSha256':CALENDAR_MLX,'hfSha256':CALENDAR_HF,'priorOptimizerUpdates':256,
        'optimizerStateResumed':False,'repairRows':256,'processedExamples':512,'updates':128}


def field_warmstart():
    return {'mlxSha256':FIELD_MLX,'hfSha256':FIELD_HF,'priorOptimizerUpdates':156,
        'optimizerStateResumed':False,'repairRows':512,'processedExamples':2048,'updates':512}


def targeted_warmstart():
    return {'mlxSha256':TARGETED_MLX,'hfSha256':TARGETED_HF,'priorOptimizerUpdates':348,
        'optimizerStateResumed':False,'repairRows':312,'processedExamples':624,'updates':156}


def alignment_warmstart():
    return {'mlxSha256':ALIGNMENT_MLX,'hfSha256':ALIGNMENT_HF,'priorOptimizerUpdates':100,
        'optimizerStateResumed':False,'repairRows':912,'processedExamples':1392,'updates':348}


def polish_warmstart(mlx,hf):
    return {'mlxSha256':mlx,'hfSha256':hf,'priorOptimizerUpdates':600,
        'optimizerStateResumed':False,'repairRows':320,'processedExamples':400,'updates':100}


GRAMMAR_RECIPE = {'epochs': 2, 'gradientAccumulation': 4, 'learningRate': 1e-4,
                  'warmupFraction': .07, 'weightDecay': 0.0, 'seed': 20261127, 'checkpointEvery': 100}
CONTINUATION_MLX = 'ebaab30153473c3f175d2bb88d30e3238ba3929b8dff36ccf75bc4655d314b8a'
CONTINUATION_HF = 'b8ad960e56a9691a6969ed2b4412a2c8457d6ed0b5e0a0df6e4c61ebb79a67a5'
REVISION = '8b2b98c00a6b4d291155e4890773ca8f769aee53'
PARENT = '7c76de1902a80729fb39236df3e99d475f8b319dcc5bf36bd7c661eb47ec2275'


def sha(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for part in iter(lambda: stream.read(4 * 1024**2), b''):
            value.update(part)
    return value.hexdigest()


def write(path, value):
    path = Path(path)
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(path)


def load_module(path):
    spec = importlib.util.spec_from_file_location('represented_base_converter', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def targets():
    return [f'language_model.model.layers.{i}.self_attn.{p}_proj'
            for i in range(3, 32, 4) for p in ('q', 'k', 'v', 'o')]


def transpose_adapter(adapter, output):
    import numpy as np
    from safetensors.numpy import load_file, save_file
    config = json.loads((adapter / 'adapter_config.json').read_text())
    if (sha(adapter / 'adapters.safetensors') != PARENT or
            config['lora_parameters'] != {'rank': 16, 'scale': 2.0, 'dropout': 0.0, 'keys': sorted(targets())}):
        raise ValueError('dense9b_bound_learned_parent_changed')
    original = load_file(str(adapter / 'adapters.safetensors'))
    if set(original) != {t + s for t in targets() for s in ('.lora_a', '.lora_b')}:
        raise ValueError('dense9b_parent_factor_coverage')
    converted, mapping = {}, {}
    for key, value in original.items():
        module, suffix = key.rsplit('.', 1)
        width = {'q_proj': 8192, 'k_proj': 1024, 'v_proj': 1024, 'o_proj': 4096}[module.rsplit('.', 1)[1]]
        shape = (4096, 16) if suffix == 'lora_a' else (16, width)
        if value.dtype != np.float32 or value.shape != shape or not np.isfinite(value).all():
            raise ValueError('dense9b_parent_shape_dtype_or_finiteness')
        name = 'base_model.model.' + module.removeprefix('language_model.')
        name += '.lora_A.weight' if suffix == 'lora_a' else '.lora_B.weight'
        mapping[key] = name
        converted[name] = np.ascontiguousarray(value.T)
    output.mkdir()
    save_file(converted, str(output / 'adapter_model.safetensors'), metadata={'format': 'pt'})
    actual = load_file(str(output / 'adapter_model.safetensors'))
    if any(not np.array_equal(original[key], actual[name].T) for key, name in mapping.items()):
        raise ValueError('dense9b_parent_transpose_roundtrip')
    write(output / 'adapter_config.json', {
        'base_model_name_or_path': '../common-base', 'peft_type': 'LORA', 'task_type': 'CAUSAL_LM',
        'r': 16, 'lora_alpha': 32, 'lora_dropout': 0.0, 'bias': 'none', 'inference_mode': False,
        'use_rslora': False, 'use_dora': False,
        'target_modules': [t.removeprefix('language_model.') for t in targets()]})
    return mapping


def prepare(args):
    from transformers import AutoTokenizer
    root = args.output
    root.mkdir(exist_ok=False)
    (root / 'results').mkdir()
    catalog = json.loads(args.catalog.read_text())
    payload = json.loads(args.payload.read_text())
    tokenizer = AutoTokenizer.from_pretrained(args.model, local_files_only=True)
    system = {json.dumps(r['reference'], sort_keys=True): r['messages'][0]
              for r in payload['train'] + payload['dev']}
    schema = payload['train'][0]['outputSchema']
    rows, changes, excluded = {'TRAIN': [], 'DEV': []}, [], []
    for case in catalog['cases']:
        if case['split'] not in rows or case['task'] != 'COMPACT_SEARCH_V7':
            continue
        # Explicit source-template audit: this ambiguous cafe-preference family
        # lacks the required place dimension. Quarantine rather than guess it.
        if case['theme'] == 'lively':
            excluded.append({'id': case['id'], 'reason': 'CAFE_PLACE_VS_ATMOSPHERE_LABEL_REVIEW'})
            continue
        target = json.loads(json.dumps(case['expected']))
        facts = target['meaning']['facts']
        if (any(f['key'] == 'food.dish' and f['modality'] == 'REQUIRED'
                and f['value'].get('text', '').lower() in ('pizza', 'pasta', 'sushi') for f in facts)
                and not any(f['key'] == 'food.meal' for f in facts)):
            ids = {f['id'] for f in facts}
            index = 1
            while f'f{index}' in ids:
                index += 1
            facts.append({'id': f'f{index}', 'modality': 'REQUIRED', 'basis': 'EXPLICIT',
                          'subjectIds': ['a1'], 'key': 'food.meal', 'value': {'text': 'meal'}})
            changes.append({'id': case['id'], 'decision': 'EXPLICIT_DISH_EATING_RETAINS_MEAL_PER_R15'})
        if case['theme'] == 'indoor-movement':
            for fact in facts:
                if fact['key'] == 'food.meal' and fact['modality'] == 'NOT_REQUIRED':
                    fact['modality'] = 'EXCLUDED'
                    changes.append({'id': case['id'], 'decision': 'EXPLICIT_NO_MEAL_IS_EXCLUSION'})
        messages = [system[json.dumps(case['reference'], sort_keys=True)],
                    {'role': 'user', 'content': case['request']['input']}]
        prefix = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True,
                                                enable_thinking=False, return_dict=False)
        target_text = json.dumps(target, ensure_ascii=False, separators=(', ', ': '))
        completion = tokenizer.encode(target_text, add_special_tokens=False) + [tokenizer.eos_token_id]
        if not prefix or not completion or len(prefix) + len(completion) > 5120:
            raise ValueError('dense9b_no_silent_truncation:' + case['id'])
        rows[case['split']].append({'id': case['id'], 'scenarioGroup': case['scenarioGroup'],
            'query': case['query'], 'rubric': case['rubric'], 'prefixIds': prefix,
            'targetIds': completion, 'target': target, 'messages': messages})
    # The existing DEV omissions are quarantined, never scored as model failures.
    for row in list(rows['DEV']):
        case = next(c for c in catalog['cases'] if c['id'] == row['id'])
        if 'restaurant' in row['query'].lower() and not any(f['key'] == 'offer.kind' for f in row['target']['meaning']['facts']):
            rows['DEV'].remove(row)
            excluded.append({'id': row['id'], 'reason': 'EXPLICIT_RESTAURANT_KIND_MISSING_IN_OLD_GOLD'})
    if {r['scenarioGroup'] for r in rows['TRAIN']} & {r['scenarioGroup'] for r in rows['DEV']}:
        raise ValueError('dense9b_train_dev_group_leakage')
    for name, data in rows.items():
        (root / (name.lower() + '.jsonl')).write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in data))
    write(root / 'output-schema.json', schema)
    mapping = transpose_adapter(args.adapter, root / 'parent')
    shutil.copyfile(args.adapter / 'adapter_config.json', root / 'mlx-adapter-config.json')
    mac_losses = json.loads(args.mac_losses.read_text())['losses']
    probe = []
    for row in payload['train'] + payload['dev']:
        if row['id'] not in mac_losses:
            continue
        prefix = tokenizer.apply_chat_template(row['messages'], tokenize=True, add_generation_prompt=True,
                                                enable_thinking=False, return_dict=False)
        completion = tokenizer.encode(row['target'], add_special_tokens=False) + [tokenizer.eos_token_id]
        probe.append({'id': row['id'], 'prefixIds': prefix, 'targetIds': completion,
                      'macLoss': mac_losses[row['id']]})
    if len(probe) != 12:
        raise ValueError('dense9b_mac_parent_probe_incomplete')
    write(root / 'mac-transfer-probe.json', {'cases': probe, 'maxAbsoluteLossDifference': .02,
          'macReceiptSha256': sha(args.mac_losses), 'optimizerUpdatesDuringProbe': 0})
    tokenizer.save_pretrained(root / 'tokenizer')
    converter = Path(__file__).with_name('nuknuk-common-base.py')
    shutil.copyfile(converter, root / 'common-base.py')
    shutil.copyfile(__file__, root / 'worker.py')
    receipt = json.loads((args.represented / 'common-base-receipt.json').read_text())
    source_files = {p.name: sha(p) for p in args.model.iterdir()
                    if p.name in ('config.json', 'model.safetensors.index.json') or p.suffix == '.safetensors'}
    manifest = {'kind': KIND, 'optimizerAllowed': True, 'productionActivation': False,
        'modelRevision': REVISION, 'sourceRepo': 'mlx-community/Qwen3.5-9B-4bit',
        'sourceFiles': source_files, 'representedReceiptSha256': sha(args.represented / 'common-base-receipt.json'),
        'representedShards': {p.name: sha(p) for p in args.represented.glob('*.safetensors')},
        'expectedKeys': sorted(receipt['tensors']), 'parentMlxSha256': PARENT,
        'parentMapping': mapping, 'optimizerStateResumed': False,
        'recipe': {'epochs': 1, 'gradientAccumulation': 4, 'learningRate': 2e-5,
                   'warmupFraction': .07, 'weightDecay': 0.0, 'seed': 20261126, 'checkpointEvery': 20},
        'counts': {k: len(v) for k, v in rows.items()}, 'testRowsInBundle': 0,
        'allPrefixAndTargetTokensBound': True,
        'files': {str(p.relative_to(root)): sha(p) for p in root.rglob('*') if p.is_file()}}
    write(root / 'manifest.json', manifest)
    write(root.parent / 'label-audit.json', {'catalogSha256': sha(args.catalog), 'changes': changes,
        'quarantined': excluded, 'counts': manifest['counts'], 'sourceTemplatesReviewed': True,
        'independentlyHumanReviewed': False, 'freshTestRequired': True})
    return manifest


def prepare_grammar(args):
    """Build a new campaign from exhaustively native-audited, corrected data."""
    previous = verify(args.previous)
    audit = json.loads((args.data / 'native-surface-audit.json').read_text())
    if (audit.get('status') != 'PASS' or audit.get('counts') != {'TRAIN': 2920, 'DEV': 564}
            or audit.get('sourceSha256') != sha(Path(__file__).with_name('nuknuk-dense-data.py'))):
        raise ValueError('dense9b_native_surface_preparation_required')
    root = args.output
    root.mkdir(exist_ok=False)
    (root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/')) or name in (
                'mlx-adapter-config.json','output-schema.json','mac-transfer-probe.json'):
            destination = root/name; destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(args.previous/name, destination)
    for name in ('train.jsonl','dev.jsonl','audit.json','native-surface-audit.json'):
        shutil.copyfile(args.data/name, root/name)
    for source, destination in ((Path(__file__), 'worker.py'),
            (Path(__file__).with_name('nuknuk-common-base.py'),'common-base.py'),
            (Path(__file__).with_name('nuknuk-dense-data.py'),'training-data-audit.py')):
        shutil.copyfile(source, root/destination)
    fields = ('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256',
              'representedShards','expectedKeys','parentMlxSha256','parentMapping')
    manifest = {key: previous[key] for key in fields}
    manifest.update({'kind': GRAMMAR_KIND, 'optimizerAllowed': True, 'productionActivation': False,
        'optimizerStateResumed': False, 'recipe': dict(GRAMMAR_RECIPE),
        'counts': {'TRAIN':2920,'DEV':564}, 'testRowsInBundle':0,
        'allPrefixAndTargetTokensBound':True, 'generationGrammarSeparators':[', ',': '],
        'files': {str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    write(root/'manifest.json', manifest)
    verify(root)
    return manifest


def prepare_repair(args):
    """Preserve original base admission, then warmstart the completed R2 weights."""
    import numpy as np
    from safetensors.numpy import load_file
    previous = verify(args.previous)
    freeze = json.loads(args.freeze.read_text())
    if (previous['kind'] != GRAMMAR_KIND or freeze.get('kind') != 'NUKNUK_REPAIR_DATA_FREEZE_V1'
            or freeze.get('counts') != {'TRAIN':3144,'DEV':676}
            or freeze.get('humanSummaryReviewCompleted') is not True
            or freeze.get('humanReviewedCases') != 20 or freeze.get('freshOutputsSeen') != 0):
        raise ValueError('dense9b_repair_frozen_review_required')
    for entry in freeze['files'].values():
        if sha(Path(entry['path'])) != entry['sha256']:
            raise ValueError('dense9b_frozen_repair_input_changed')
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/')) or name in (
                'mlx-adapter-config.json','output-schema.json','mac-transfer-probe.json'):
            destination=root/name;destination.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(args.previous/name,destination)
    for name in ('train.jsonl','dev.jsonl','audit.json','native-surface-audit.json'):
        shutil.copyfile(args.data/name,root/name)
    native_audit=json.loads((root/'native-surface-audit.json').read_text())
    for name,digest in native_audit['tokenizerFiles'].items():
        if sha(args.model/name) != digest:
            raise ValueError('dense9b_repair_native_tokenizer_source_changed')
        shutil.copyfile(args.model/name,root/'tokenizer'/name)
    for source,destination in ((Path(__file__),'worker.py'),
            (Path(__file__).with_name('nuknuk-common-base.py'),'common-base.py'),
            (Path(__file__).with_name('nuknuk-dense-data.py'),'training-data-audit.py')):
        shutil.copyfile(source,root/destination)
    warm=root/'repair-parent';warm.mkdir()
    for source,destination in ((args.repair_parent/'adapters.safetensors','adapters.safetensors'),
            (args.repair_hf_parent/'adapter_model.safetensors','adapter_model.safetensors'),
            (args.repair_hf_parent/'receipt.json','receipt.json'),
            (args.previous/'manifest.json','previous-manifest.json'),
            (args.previous_state,'previous-state.json')):
        shutil.copyfile(source,warm/destination)
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'))
    if (sha(warm/'adapters.safetensors') != REPAIR_MLX or sha(warm/'adapter_model.safetensors') != REPAIR_HF
            or set(mlx) != set(previous['parentMapping']) or set(hf) != set(previous['parentMapping'].values())
            or any(mlx[k].dtype != np.float32 or not np.isfinite(mlx[k]).all()
                   or not np.array_equal(mlx[k],hf[v].T) for k,v in previous['parentMapping'].items())):
        raise ValueError('dense9b_repair_warmstart_exact_roundtrip_required')
    # Upload hashes and review status, never holdout queries or human test answers.
    write(root/'repair-freeze.json', {'kind':freeze['kind'],'counts':freeze['counts'],
        'humanSummaryReviewCompleted':True,'humanReviewedCases':20,'entireDatasetHumanGoldCertified':False,
        'freshOutputsSeen':0,'sourceFreezeSha256':sha(args.freeze),
        'trainSha256':freeze['files']['train']['sha256'],'devSha256':freeze['files']['dev']['sha256']})
    fields=('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256',
            'representedShards','expectedKeys','parentMlxSha256','parentMapping')
    manifest={key:previous[key]for key in fields}
    manifest.update({'kind':REPAIR_KIND,'optimizerAllowed':True,'productionActivation':False,
        'optimizerStateResumed':False,'recipe':dict(REPAIR_RECIPE),'counts':{'TRAIN':3144,'DEV':676},
        'testRowsInBundle':0,'allPrefixAndTargetTokensBound':True,'generationGrammarSeparators':[', ',': '],
        'repairWarmstart':{'mlxSha256':REPAIR_MLX,'hfSha256':REPAIR_HF,'priorOptimizerUpdates':1460,
            'optimizerStateResumed':False,'repairRows':228,'processedExamples':3828,'updates':957},
        'files':{str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_repair(root, manifest):
    expected={'mlxSha256':REPAIR_MLX,'hfSha256':REPAIR_HF,'priorOptimizerUpdates':1460,
              'optimizerStateResumed':False,'repairRows':228,'processedExamples':3828,'updates':957}
    if manifest.get('repairWarmstart') != expected or 'continuation' in manifest:
        raise ValueError('dense9b_repair_warmstart_scope_changed')
    warm=root/'repair-parent'
    previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text())
    receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (previous.get('kind') != GRAMMAR_KIND or previous.get('recipe') != GRAMMAR_RECIPE
            or previous.get('counts') != {'TRAIN':2920,'DEV':564}
            or previous.get('parentMapping') != manifest['parentMapping']
            or state.get('phase') != 'REMOVED' or state.get('resourcesRemoved') is not True
            or state.get('optimizerUpdates') != 1460 or state.get('limitPolicy') != 'COST_ONLY_50_USD'
            or receipt.get('step') != 1460 or receipt.get('factorsChangedFromParent') != 64
            or receipt.get('parentMlxSha256') != PARENT
            or receipt.get('mlxAdapterSha256') != REPAIR_MLX or receipt.get('hfAdapterSha256') != REPAIR_HF
            or sha(warm/'adapters.safetensors') != REPAIR_MLX or sha(warm/'adapter_model.safetensors') != REPAIR_HF
            or freeze.get('humanSummaryReviewCompleted') is not True or freeze.get('humanReviewedCases') != 20
            or freeze.get('freshOutputsSeen') != 0
            or freeze.get('trainSha256') != sha(root/'train.jsonl')
            or freeze.get('devSha256') != sha(root/'dev.jsonl')):
        raise ValueError('dense9b_repair_closed_parent_or_freeze_changed')
    rows=[json.loads(line)for line in (root/'train.jsonl').read_text().splitlines()]
    repaired=[r for r in rows if repair_row(r)]
    if len(repaired) != 228 or sum(len(b)for b in training_batches(rows,REPAIR_RECIPE)) != 3828:
        raise ValueError('dense9b_repair_sampling_coverage_changed')


def integrated_warmstart():
    return {'mlxSha256':INTEGRATED_MLX,'hfSha256':INTEGRATED_HF,'priorOptimizerUpdates':957,
            'optimizerStateResumed':False,'repairRows':144,'processedExamples':3720,'updates':930}


def prepare_integrated(args, calibrated=False, polish=False, alignment=False):
    """Retain the original anchor and admit the explicit closed learned parent."""
    import numpy as np
    from safetensors.numpy import load_file
    previous=verify(args.previous);freeze=json.loads(args.freeze.read_text())
    parent_receipt=json.loads((args.repair_hf_parent/'receipt.json').read_text()) if polish else {}
    warm_mlx=ALIGNMENT_MLX if alignment else parent_receipt.get('mlxAdapterSha256') if polish else SWISS_MLX if calibrated else INTEGRATED_MLX
    warm_hf=ALIGNMENT_HF if alignment else parent_receipt.get('hfAdapterSha256') if polish else SWISS_HF if calibrated else INTEGRATED_HF
    counts=ALIGNMENT_COUNTS if alignment else POLISH_COUNTS if polish else SWISS_COUNTS if calibrated else {'TRAIN':3288,'DEV':748}
    if alignment:
        if (previous['kind']!=POLISH_KIND or freeze.get('kind')!='FROZEN_SWISS_UNDERSTANDING_EXPANSION_DATA_PACKAGE'
                or freeze.get('trainingStarted')is not False or freeze.get('freshTransferMustNotBeUploadedForTraining')is not True):
            raise ValueError('alignment_frozen_data_required')
    elif (previous['kind']!=(SWISS_KIND if polish else INTEGRATED_KIND if calibrated else REPAIR_KIND) or freeze.get('kind')!=('VERIFIED_SWISS_POLISH_DATA_FREEZE_V1' if polish else 'VERIFIED_POST_R4_SWISS_DATA_FREEZE_V1' if calibrated else 'VERIFIED_POST_R3_SEMANTIC_DATA_REPAIR_FREEZE')
            or freeze.get('counts')!=counts
            or freeze.get('newContrastCounts')!=({'TRAIN':320,'DEV':160} if polish else {'TRAIN':1024,'DEV':320} if calibrated else {'TRAIN':144,'DEV':72})
            or freeze.get('trainingExecuted')is not False):raise ValueError('integrated_frozen_data_required')
    for name,digest in freeze['files'].items():
        if sha(args.freeze.parent/name)!=digest:raise ValueError('integrated_frozen_input_changed:'+name)
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/'))or name in ('mlx-adapter-config.json','output-schema.json','mac-transfer-probe.json'):
            p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(args.previous/name,p)
    for name in ('train.jsonl','dev.jsonl','audit.json','native-surface-audit.json'):shutil.copyfile(args.data/name,root/name)
    for src,dst in [(Path(__file__),'worker.py'),(Path(__file__).with_name('nuknuk-common-base.py'),'common-base.py'),
                    (Path(__file__).with_name('nuknuk-dense-data.py'),'training-data-audit.py')]:shutil.copyfile(src,root/dst)
    warm=root/'repair-parent';warm.mkdir()
    for src,name in [(args.repair_parent/'adapters.safetensors','adapters.safetensors'),
                     (args.repair_hf_parent/'adapter_model.safetensors','adapter_model.safetensors'),
                     (args.repair_hf_parent/'receipt.json','receipt.json'),(args.previous/'manifest.json','previous-manifest.json'),
                     (args.previous_state,'previous-state.json')]:shutil.copyfile(src,warm/name)
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'))
    if (sha(warm/'adapters.safetensors')!=warm_mlx or sha(warm/'adapter_model.safetensors')!=warm_hf
            or set(mlx)!=set(previous['parentMapping'])or set(hf)!=set(previous['parentMapping'].values())
            or any(mlx[k].dtype!=np.float32 or not np.isfinite(mlx[k]).all()or not np.array_equal(mlx[k],hf[v].T)
                   for k,v in previous['parentMapping'].items())):raise ValueError('integrated_parent_roundtrip_required')
    write(root/'repair-freeze.json',{'kind':freeze['kind'],'counts':counts,
        'sourceFreezeSha256':sha(args.freeze),'independentHumanReview':False,'testRowsInBundle':0,
        'trainSha256':sha(root/'train.jsonl'),'devSha256':sha(root/'dev.jsonl')})
    fields=('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256','representedShards','expectedKeys','parentMlxSha256','parentMapping')
    manifest={key:previous[key]for key in fields}
    manifest.update({'kind':POLISH_KIND if polish else SWISS_KIND if calibrated else INTEGRATED_KIND,'optimizerAllowed':True,'productionActivation':False,'optimizerStateResumed':False,
        'recipe':dict(ALIGNMENT_RECIPE if alignment else POLISH_RECIPE if polish else SWISS_RECIPE if calibrated else INTEGRATED_RECIPE),'counts':counts,'testRowsInBundle':0,
        'allPrefixAndTargetTokensBound':True,'generationGrammarSeparators':[', ',': '],
        'repairWarmstart':alignment_warmstart() if alignment else polish_warmstart(warm_mlx,warm_hf) if polish else swiss_warmstart() if calibrated else integrated_warmstart(),
        'files':{str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    if alignment:manifest['kind']=ALIGNMENT_KIND
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_alignment(root, manifest):
    warm=root/'repair-parent';previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text());receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart')!=alignment_warmstart() or 'continuation'in manifest
            or manifest.get('optimizerStateResumed')is not False
            or previous.get('kind')!=POLISH_KIND or previous.get('recipe')!=POLISH_RECIPE or previous.get('counts')!=POLISH_COUNTS
            or previous.get('parentMapping')!=manifest['parentMapping']
            or state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True
            or state.get('optimizerUpdates')!=100 or state.get('failure')is not None
            or state.get('limitPolicy')!='COST_ONLY_60_USD'
            or receipt.get('step')!=100 or receipt.get('factorsChangedFromParent')!=64
            or receipt.get('parentMlxSha256')!=previous['repairWarmstart']['mlxSha256']
            or receipt.get('mlxAdapterSha256')!=ALIGNMENT_MLX or receipt.get('hfAdapterSha256')!=ALIGNMENT_HF
            or sha(warm/'adapters.safetensors')!=ALIGNMENT_MLX or sha(warm/'adapter_model.safetensors')!=ALIGNMENT_HF
            or freeze.get('kind')!='FROZEN_SWISS_UNDERSTANDING_EXPANSION_DATA_PACKAGE'
            or freeze.get('counts')!=ALIGNMENT_COUNTS or freeze.get('testRowsInBundle')!=0
            or freeze.get('trainSha256')!=sha(root/'train.jsonl') or freeze.get('devSha256')!=sha(root/'dev.jsonl')):
        raise ValueError('alignment_closed_r5_parent_or_freeze_changed')
    rows=[json.loads(line)for line in(root/'train.jsonl').read_text().splitlines()]
    if (len(rows)!=1392 or len(training_batches(rows,ALIGNMENT_RECIPE))!=348
            or len({r['id'] for r in rows})!=1392 or any(r.get('split')=='TEST'for r in rows)):
        raise ValueError('alignment_sampling_changed')


def verify_alignment_resume(root, manifest):
    shadow={k:v for k,v in manifest.items()if k!='continuation'}
    shadow['kind']=ALIGNMENT_KIND
    verify_alignment(root,shadow)
    folder=root/'continuation';previous=json.loads((folder/'previous-manifest.json').read_text())
    state=json.loads((folder/'previous-state.json').read_text());result=json.loads((folder/'training-result.json').read_text())
    receipt=json.loads((folder/'receipt.json').read_text());start=result.get('updates')
    scope=manifest.get('continuation',{})
    if (isinstance(start,bool)or not isinstance(start,int)or not 0<start<348
            or scope!={'startStep':start,'optimizerStateResumed':False,'optimizerReset':True,
                'warmStartMlxSha256':receipt.get('mlxAdapterSha256'),'warmStartHfSha256':receipt.get('hfAdapterSha256'),
                'sourceManifestSha256':sha(folder/'previous-manifest.json')}
            or previous.get('kind')!=ALIGNMENT_KIND or previous.get('recipe')!=ALIGNMENT_RECIPE
            or previous.get('counts')!=ALIGNMENT_COUNTS or previous.get('parentMapping')!=manifest['parentMapping']
            or previous.get('repairWarmstart')!=alignment_warmstart()
            or result.get('status')!='BUDGET_STOP_PARTIAL' or result.get('plannedUpdates')!=348
            or result.get('productionActivation')is not False
            or state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True
            or state.get('optimizerUpdates')!=start or state.get('failure')is not None
            or state.get('trainingStatus')!='BUDGET_STOP_PARTIAL'
            or state.get('limitPolicy')!='CURRENT_PREPAID_TRAINING_V1'
            or not state.get('runName','').startswith('backyrd-train9b-')
            or state.get('podId')in state.get('preexistingPodIds',[])
            or state.get('productionActivation')is not False
            or receipt.get('step')!=start or receipt.get('parentMlxSha256')!=ALIGNMENT_MLX
            or receipt.get('factorsChangedFromParent')!=64
            or sha(folder/'adapters.safetensors')!=receipt.get('mlxAdapterSha256')
            or sha(folder/'adapter_model.safetensors')!=receipt.get('hfAdapterSha256')
            or sha(folder/'previous-worker.py')!=previous['files']['worker.py']
            or any(manifest['files'].get(k)!=v for k,v in previous['files'].items()if k!='worker.py')):
        raise ValueError('alignment_resume_requires_exact_closed_partial')
    proof=json.loads((folder/'repair-parent-loaded.json').read_text())
    admission=json.loads((folder/'base-parent-admission.json').read_text());probe=json.loads((folder/'parent-mac-gpu-loss.json').read_text())
    if (proof.get('status')!='PASS' or proof.get('startStep')!=0
            or proof.get('all64FactorsEqualSavedCheckpoint')is not True
            or proof.get('warmStartMlxSha256')!=ALIGNMENT_MLX or proof.get('warmStartHfSha256')!=ALIGNMENT_HF
            or proof.get('optimizerStateResumed')is not False or proof.get('priorR5PolishOptimizerUpdates')!=100
            or proof.get('optimizerReset')is not True or proof.get('originalMacAnchorProbeRepeatedBeforeWarmstart')is not True
            or admission.get('allRepresentedValuesAndLearnedParentVerified')is not True
            or admission.get('baseTensors')!=427 or admission.get('parentFactors')!=64
            or probe.get('status')!='PASS' or probe.get('optimizerUpdates')!=0 or len(probe.get('cases',[]))!=12):
        raise ValueError('alignment_resume_original_r5_or_base_proof_changed')
    updates=[json.loads(line)for line in(folder/'updates.jsonl').read_text().splitlines()]
    if (len(updates)!=start or [r.get('step')for r in updates]!=list(range(1,start+1))
            or any(r.get('of')!=348 or not math.isfinite(r.get('loss',float('nan')))
                or not math.isfinite(r.get('gradientNorm',float('nan')))or r.get('gradientNorm',0)<=0 for r in updates)):
        raise ValueError('alignment_resume_prior_gradient_ledger_changed')
    verify_alignment_resume_factors(root,manifest['parentMapping'])
    return start


def verify_alignment_resume_factors(root,mapping):
    import numpy as np
    from safetensors.numpy import load_file
    mlx=load_file(str(root/'continuation/adapters.safetensors'))
    hf=load_file(str(root/'continuation/adapter_model.safetensors'))
    reference=load_file(str(root/'repair-parent/adapters.safetensors'))
    if (len(mapping)!=64 or set(mlx)!=set(mapping)or set(reference)!=set(mapping)
            or set(hf)!=set(mapping.values())or any(mlx[k].dtype!=np.float32 or hf[v].dtype!=np.float32
                or not np.isfinite(mlx[k]).all()or not np.array_equal(mlx[k],hf[v].T)
                or np.array_equal(mlx[k],reference[k])for k,v in mapping.items())):
        raise ValueError('alignment_resume_all64_learned_factors_or_roundtrip_changed')


def alignment_resume_start(partial,latest):
    start=partial.get('updates')
    if (isinstance(start,bool)or not isinstance(start,int)or not 0<start<348
            or partial.get('status')!='BUDGET_STOP_PARTIAL'or latest.get('step')!=start
            or latest.get('checkpoint')!=f'checkpoint-{start:04d}'):
        raise ValueError('alignment_resume_partial_checkpoint_required')
    return start


def prepare_alignment_resume(args):
    import numpy as np
    from safetensors.numpy import load_file
    previous=verify(args.previous);state=json.loads(args.previous_state.read_text())
    if previous['kind']!=ALIGNMENT_KIND or state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True:
        raise ValueError('alignment_resume_closed_partial_required')
    result=Path(state['results'])/'results';latest=json.loads((result/'latest.json').read_text())
    partial=json.loads((result/'training-result.json').read_text());start=alignment_resume_start(partial,latest)
    checkpoint=result/latest['checkpoint'];receipt=json.loads((checkpoint/'receipt.json').read_text())
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name=='worker.py':continue
        p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(args.previous/name,p)
    shutil.copyfile(__file__,root/'worker.py');folder=root/'continuation';folder.mkdir()
    paths={'adapters.safetensors':checkpoint/'adapters.safetensors',
        'adapter_model.safetensors':checkpoint/'adapter_model.safetensors','receipt.json':checkpoint/'receipt.json',
        'previous-manifest.json':args.previous/'manifest.json','previous-worker.py':args.previous/'worker.py',
        'previous-state.json':args.previous_state}
    for name in ['training-result.json','repair-parent-loaded.json','updates.jsonl','base-parent-admission.json','parent-mac-gpu-loss.json']:
        paths[name]=result/name
    for name,path in paths.items():shutil.copyfile(path,folder/name)
    mlx=load_file(str(folder/'adapters.safetensors'));hf=load_file(str(folder/'adapter_model.safetensors'))
    if (set(mlx)!=set(previous['parentMapping'])or set(hf)!=set(previous['parentMapping'].values())
            or any(mlx[k].dtype!=np.float32 or not np.isfinite(mlx[k]).all()or not np.array_equal(mlx[k],hf[v].T)
                or hf[v].dtype!=np.float32 for k,v in previous['parentMapping'].items())):raise ValueError('alignment_resume_factor_roundtrip')
    manifest={k:v for k,v in previous.items()if k!='files'}
    manifest.update(kind=ALIGNMENT_RESUME_KIND,continuation={'startStep':partial['updates'],
        'optimizerStateResumed':False,'optimizerReset':True,'warmStartMlxSha256':receipt['mlxAdapterSha256'],
        'warmStartHfSha256':receipt['hfAdapterSha256'],'sourceManifestSha256':sha(folder/'previous-manifest.json')})
    manifest['files']={str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_integrated(root,manifest):
    if (manifest.get('repairWarmstart')!=integrated_warmstart()or 'continuation'in manifest
            or manifest.get('optimizerStateResumed')is not False):
        raise ValueError('integrated_warmstart_scope_changed')
    warm=root/'repair-parent';previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text());receipt=json.loads((warm/'receipt.json').read_text());freeze=json.loads((root/'repair-freeze.json').read_text())
    if (previous.get('kind')!=REPAIR_KIND or previous.get('recipe')!=REPAIR_RECIPE
            or previous.get('counts')!={'TRAIN':3144,'DEV':676}or previous.get('parentMapping')!=manifest['parentMapping']
            or state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True or state.get('optimizerUpdates')!=957
            or state.get('limitPolicy')!='COST_ONLY_50_USD'or receipt.get('step')!=957
            or receipt.get('parentMlxSha256')!=REPAIR_MLX or receipt.get('factorsChangedFromParent')!=64
            or receipt.get('mlxAdapterSha256')!=INTEGRATED_MLX or receipt.get('hfAdapterSha256')!=INTEGRATED_HF
            or sha(warm/'adapters.safetensors')!=INTEGRATED_MLX or sha(warm/'adapter_model.safetensors')!=INTEGRATED_HF
            or freeze.get('kind')!='VERIFIED_POST_R3_SEMANTIC_DATA_REPAIR_FREEZE'or freeze.get('counts')!=manifest['counts']
            or freeze.get('testRowsInBundle')!=0 or freeze.get('trainSha256')!=sha(root/'train.jsonl')
            or freeze.get('devSha256')!=sha(root/'dev.jsonl')):raise ValueError('integrated_closed_parent_or_freeze_changed')
    rows=[json.loads(line)for line in(root/'train.jsonl').read_text().splitlines()]
    new=[row for row in rows if row.get('provenance')==INTEGRATED_RECIPE['repairProvenance']]
    if len(rows)!=3288 or len(new)!=144 or len(training_batches(rows,INTEGRATED_RECIPE))!=930:
        raise ValueError('integrated_sampling_coverage_changed')


def verify_swiss(root,manifest):
    if manifest.get('repairWarmstart')!=swiss_warmstart() or 'continuation' in manifest or manifest.get('optimizerStateResumed') is not False:
        raise ValueError('swiss_warmstart_scope_changed')
    warm=root/'repair-parent';previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text());receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (previous.get('kind')!=INTEGRATED_KIND or previous.get('recipe')!=INTEGRATED_RECIPE
            or previous.get('counts')!={'TRAIN':3288,'DEV':748} or previous.get('parentMapping')!=manifest['parentMapping']
            or state.get('phase')!='REMOVED' or state.get('resourcesRemoved') is not True or state.get('optimizerUpdates')!=930
            or state.get('limitPolicy')!='COST_ONLY_50_USD' or receipt.get('step')!=930
            or receipt.get('parentMlxSha256')!=INTEGRATED_MLX or receipt.get('factorsChangedFromParent')!=64
            or receipt.get('mlxAdapterSha256')!=SWISS_MLX or receipt.get('hfAdapterSha256')!=SWISS_HF
            or sha(warm/'adapters.safetensors')!=SWISS_MLX or sha(warm/'adapter_model.safetensors')!=SWISS_HF
            or freeze.get('kind')!='VERIFIED_POST_R4_SWISS_DATA_FREEZE_V1' or freeze.get('counts')!=SWISS_COUNTS
            or freeze.get('testRowsInBundle')!=0 or freeze.get('trainSha256')!=sha(root/'train.jsonl')
            or freeze.get('devSha256')!=sha(root/'dev.jsonl')):
        raise ValueError('swiss_closed_parent_or_freeze_changed')
    rows=[json.loads(line) for line in (root/'train.jsonl').read_text().splitlines()]
    core=[r for r in rows if r.get('provenance')==SWISS_RECIPE['repairProvenance']]
    bridge=[r for r in rows if r.get('provenance')=='POST_R4_AUTHORED_SWISS_LANGUAGE_BRIDGE']
    if len(rows)!=1888 or len(core)!=256 or len(bridge)!=768 or len(training_batches(rows,SWISS_RECIPE))!=600:
        raise ValueError('swiss_sampling_coverage_changed')


def verify_polish(root,manifest):
    warm=root/'repair-parent';previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text());receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text());mlx=receipt.get('mlxAdapterSha256');hf=receipt.get('hfAdapterSha256')
    if (manifest.get('repairWarmstart')!=polish_warmstart(mlx,hf) or 'continuation' in manifest
            or manifest.get('optimizerStateResumed') is not False
            or previous.get('kind')!=SWISS_KIND or previous.get('recipe')!=SWISS_RECIPE or previous.get('counts')!=SWISS_COUNTS
            or previous.get('parentMapping')!=manifest['parentMapping'] or previous.get('repairWarmstart')!=swiss_warmstart()
            or state.get('phase')!='REMOVED' or state.get('resourcesRemoved') is not True or state.get('optimizerUpdates')!=600
            or state.get('limitPolicy')!='COST_ONLY_60_USD' or state.get('failure') is not None
            or receipt.get('step')!=600 or receipt.get('parentMlxSha256')!=SWISS_MLX or receipt.get('factorsChangedFromParent')!=64
            or sha(warm/'adapters.safetensors')!=mlx or sha(warm/'adapter_model.safetensors')!=hf
            or freeze.get('kind')!='VERIFIED_SWISS_POLISH_DATA_FREEZE_V1' or freeze.get('counts')!=POLISH_COUNTS
            or freeze.get('testRowsInBundle')!=0 or freeze.get('trainSha256')!=sha(root/'train.jsonl')
            or freeze.get('devSha256')!=sha(root/'dev.jsonl')):
        raise ValueError('swiss_polish_closed600_parent_or_freeze_changed')
    rows=[json.loads(line)for line in(root/'train.jsonl').read_text().splitlines()]
    if len(rows)!=400 or sum(r.get('provenance')=='POST_R4_SWISS_ALIAS_PRIORITY_POLISH'for r in rows)!=320 or len(training_batches(rows,POLISH_RECIPE))!=100:
        raise ValueError('swiss_polish_sampling_changed')


def verify_grammar(root, manifest):
    required = {'native-surface-audit.json','training-data-audit.py','audit.json'}
    if not required <= set(manifest['files']):
        raise ValueError('dense9b_native_surface_receipt_missing')
    audit = json.loads((root/'native-surface-audit.json').read_text())
    if (audit.get('kind') != 'NUKNUK_NATIVE_TRAINING_SURFACE_AUDIT_V1'
            or audit.get('status') != 'PASS' or audit.get('counts') != manifest['counts']
            or audit.get('sourceSha256') != sha(root/'training-data-audit.py')
            or audit.get('schemaSha256') != sha(root/'output-schema.json')
            or audit.get('separators') != [', ',': '] or audit.get('whitespacePattern') != ''
            or manifest.get('generationGrammarSeparators') != [', ',': ']
            or audit.get('modelLoaded') is not False or audit.get('semanticCorrectnessProven') is not False
            or audit.get('trainDevOverlap') is not False
            or not 0 < audit.get('maximumTokens',0) <= 5120
            or any(audit.get(key) is not True for key in ('allTargetsIncludingEosAccepted',
                'allNativePrefixesAndTargetsIdentical','compactNegativeControlRejected'))
            or audit.get('files') != {name:sha(root/name)for name in ('train.jsonl','dev.jsonl')}
            or audit.get('tokenizerFiles') != {name:sha(root/'tokenizer'/name)for name in
                ('tokenizer.json','tokenizer_config.json','chat_template.jinja')}):
        raise ValueError('dense9b_native_surface_receipt_changed')


def prepare_targeted(args, *, field=False, calendar_round=False, time_focus=False):
    """Admit the closed, selected parent and the round's audited package."""
    counts = TIME_COUNTS if time_focus else CALENDAR_COUNTS if calendar_round else FIELD_COUNTS if field else TARGETED_COUNTS
    recipe = TIME_RECIPE if time_focus else CALENDAR_RECIPE if calendar_round else FIELD_RECIPE if field else TARGETED_RECIPE
    parent_step = 128 if time_focus else 256 if calendar_round else 156 if field else 348
    package_kind = "R10_TIME_FOCUS_DATA_PACKAGE" if time_focus else "R9_CALENDAR_LOCATION_DATA_PACKAGE" if calendar_round else "R8_MISSING_FIELDS_DATA_PACKAGE" if field else "TARGETED_RECURRING_ERRORS_DATA_PACKAGE"
    previous = verify(args.previous)
    freeze = json.loads(args.freeze.read_text())
    state = json.loads(args.previous_state.read_text())
    receipt = json.loads((args.repair_hf_parent/'receipt.json').read_text())
    if (previous['kind']!=(CALENDAR_KIND if time_focus else FIELD_KIND if calendar_round else TARGETED_KIND if field else ALIGNMENT_RESUME_KIND) or state.get('phase')!='REMOVED'
            or state.get('resourcesRemoved')is not True or state.get('optimizerUpdates')!=(128 if time_focus else 512 if calendar_round else parent_step)
            or state.get('failure')is not None or receipt.get('step')!=parent_step
            or receipt.get('factorsChangedFromParent')!=64
            or freeze.get('kind')!=package_kind
            or freeze.get('counts')!=counts or freeze.get('optimizerUpdates')!=0
            or freeze.get('exposedQueryOverlap')!=0 or freeze.get('testUploadedForTraining')is not False):
        raise ValueError('targeted_closed_r6_and_audited_data_required')
    for name,digest in freeze['files'].items():
        if Path(name).is_absolute()or '..'in Path(name).parts or sha(args.freeze.parent/name)!=digest:
            raise ValueError('targeted_frozen_data_changed')
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/'))or name in ('mlx-adapter-config.json','output-schema.json','mac-transfer-probe.json'):
            dest=root/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(args.previous/name,dest)
    for name in ('train.jsonl','dev.jsonl','native-surface-audit.json'):
        shutil.copyfile(args.data/name,root/name)
    write(root/'audit.json',{'kind':'TARGETED_DATA_BOUND_RECEIPT','sourceFreezeSha256':sha(args.freeze),
        'counts':counts,'testRowsInBundle':0})
    for name,destination in [('nuknuk-dense-training.py','worker.py'),('nuknuk-common-base.py','common-base.py'),
            ('nuknuk-dense-data.py','training-data-audit.py')]:
        shutil.copyfile(Path(__file__).with_name(name),root/destination)
    warm=root/'repair-parent';warm.mkdir()
    for source,name in [(args.repair_parent/'adapters.safetensors','adapters.safetensors'),
            (args.repair_hf_parent/'adapter_model.safetensors','adapter_model.safetensors'),
            (args.repair_hf_parent/'receipt.json','receipt.json'),(args.previous_state,'previous-state.json'),
            (args.previous/'manifest.json','previous-manifest.json')]:
        shutil.copyfile(source,warm/name)
    write(root/'repair-freeze.json',{'kind':freeze['kind'],'counts':counts,
        'sourceFreezeSha256':sha(args.freeze),'trainSha256':sha(root/'train.jsonl'),
        'devSha256':sha(root/'dev.jsonl'),'testRowsInBundle':0})
    fields=('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256','representedShards',
        'expectedKeys','parentMlxSha256','parentMapping')
    manifest={k:previous[k]for k in fields}
    manifest.update({'kind':TIME_KIND if time_focus else CALENDAR_KIND if calendar_round else FIELD_KIND if field else TARGETED_KIND,'optimizerAllowed':True,'productionActivation':False,
        'optimizerStateResumed':False,'recipe':dict(recipe),'counts':counts,
        'repairWarmstart':time_warmstart() if time_focus else calendar_warmstart() if calendar_round else field_warmstart() if field else targeted_warmstart(),'testRowsInBundle':0,'allPrefixAndTargetTokensBound':True,
        'generationGrammarSeparators':[', ',': '],
        'files':{str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_targeted(root,manifest):
    import numpy as np
    from safetensors.numpy import load_file
    warm=root/'repair-parent'
    previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text())
    receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart')!=targeted_warmstart()or manifest.get('optimizerStateResumed')is not False
            or 'continuation'in manifest or previous.get('kind')!=ALIGNMENT_RESUME_KIND
            or previous.get('recipe')!=ALIGNMENT_RECIPE or previous.get('counts')!=ALIGNMENT_COUNTS
            or previous.get('parentMapping')!=manifest['parentMapping']
            or state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True
            or state.get('optimizerUpdates')!=348 or state.get('failure')is not None
            or receipt.get('step')!=348 or receipt.get('factorsChangedFromParent')!=64
            or receipt.get('mlxAdapterSha256')!=TARGETED_MLX or receipt.get('hfAdapterSha256')!=TARGETED_HF
            or sha(warm/'adapters.safetensors')!=TARGETED_MLX or sha(warm/'adapter_model.safetensors')!=TARGETED_HF
            or freeze.get('kind')!='TARGETED_RECURRING_ERRORS_DATA_PACKAGE'
            or freeze.get('counts')!=TARGETED_COUNTS or freeze.get('testRowsInBundle')!=0
            or freeze.get('trainSha256')!=sha(root/'train.jsonl')or freeze.get('devSha256')!=sha(root/'dev.jsonl')):
        raise ValueError('targeted_r6_lineage_or_data_changed')
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'))
    mapping=manifest['parentMapping']
    if (len(mapping)!=64 or set(mlx)!=set(mapping)or set(hf)!=set(mapping.values())
            or any(mlx[k].dtype!=np.float32 or hf[v].dtype!=np.float32 or not np.isfinite(mlx[k]).all()
                or not np.array_equal(mlx[k],hf[v].T)for k,v in mapping.items())):
        raise ValueError('targeted_exact_gpu_mac_parent_required')
    rows=[json.loads(l)for l in(root/'train.jsonl').read_text().splitlines()]
    if (len(rows)!=624 or len({r['id']for r in rows})!=624
            or sum(r.get('provenance')=='POST_R6_RECURRING_ERROR_CONTRAST'for r in rows)!=312
            or any(r.get('split','TRAIN')!='TRAIN'for r in rows)or len(training_batches(rows,TARGETED_RECIPE))!=156):
        raise ValueError('targeted_sampler_changed')


def verify_field(root,manifest):
    import numpy as np
    from safetensors.numpy import load_file
    warm=root/'repair-parent'
    previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text())
    receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart')!=field_warmstart()or manifest.get('optimizerStateResumed')is not False
            or 'continuation'in manifest or previous.get('kind')!=TARGETED_KIND
            or previous.get('recipe')!=TARGETED_RECIPE or previous.get('counts')!=TARGETED_COUNTS
            or previous.get('parentMapping')!=manifest['parentMapping']
            or state.get('phase')!='REMOVED'or state.get('resourcesRemoved')is not True
            or state.get('optimizerUpdates')!=156 or state.get('failure')is not None
            or receipt.get('step')!=156 or receipt.get('factorsChangedFromParent')!=64
            or receipt.get('mlxAdapterSha256')!=FIELD_MLX or receipt.get('hfAdapterSha256')!=FIELD_HF
            or sha(warm/'adapters.safetensors')!=FIELD_MLX or sha(warm/'adapter_model.safetensors')!=FIELD_HF
            or freeze.get('kind')!='R8_MISSING_FIELDS_DATA_PACKAGE'
            or freeze.get('counts')!=FIELD_COUNTS or freeze.get('testRowsInBundle')!=0
            or freeze.get('trainSha256')!=sha(root/'train.jsonl')or freeze.get('devSha256')!=sha(root/'dev.jsonl')):
        raise ValueError('field_r6_lineage_or_data_changed')
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'))
    mapping=manifest['parentMapping']
    if (len(mapping)!=64 or set(mlx)!=set(mapping)or set(hf)!=set(mapping.values())
            or any(mlx[k].dtype!=np.float32 or hf[v].dtype!=np.float32 or not np.isfinite(mlx[k]).all()
                or not np.array_equal(mlx[k],hf[v].T)for k,v in mapping.items())):
        raise ValueError('field_exact_gpu_mac_parent_required')
    rows=[json.loads(l)for l in(root/'train.jsonl').read_text().splitlines()]
    if (len(rows)!=1024 or len({r['id']for r in rows})!=1024
            or sum(r.get('provenance')=='POST_R7_MISSING_FIELD_CONTRAST'for r in rows)!=512
            or any(r.get('split','TRAIN')!='TRAIN'for r in rows)or len(training_batches(rows,FIELD_RECIPE))!=512):
        raise ValueError('field_sampler_changed')


def verify_calendar(root, manifest):
    import numpy as np
    from safetensors.numpy import load_file
    warm = root/'repair-parent'
    previous = json.loads((warm/'previous-manifest.json').read_text())
    state = json.loads((warm/'previous-state.json').read_text())
    receipt = json.loads((warm/'receipt.json').read_text())
    freeze = json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart') != calendar_warmstart()
            or manifest.get('optimizerStateResumed') is not False or 'continuation' in manifest
            or previous.get('kind') != FIELD_KIND or previous.get('recipe') != FIELD_RECIPE
            or previous.get('counts') != FIELD_COUNTS or previous.get('parentMapping') != manifest['parentMapping']
            or state.get('phase') != 'REMOVED' or state.get('resourcesRemoved') is not True
            or state.get('optimizerUpdates') != 512 or state.get('failure') is not None
            or receipt.get('step') != 256 or receipt.get('factorsChangedFromParent') != 64
            or receipt.get('mlxAdapterSha256') != CALENDAR_MLX or receipt.get('hfAdapterSha256') != CALENDAR_HF
            or sha(warm/'adapters.safetensors') != CALENDAR_MLX
            or sha(warm/'adapter_model.safetensors') != CALENDAR_HF
            or freeze.get('kind') != 'R9_CALENDAR_LOCATION_DATA_PACKAGE'
            or freeze.get('counts') != CALENDAR_COUNTS or freeze.get('testRowsInBundle') != 0
            or freeze.get('trainSha256') != sha(root/'train.jsonl')
            or freeze.get('devSha256') != sha(root/'dev.jsonl')):
        raise ValueError('calendar_closed_selected_r8_and_data_required')
    mlx = load_file(str(warm/'adapters.safetensors'))
    hf = load_file(str(warm/'adapter_model.safetensors'))
    mapping = manifest['parentMapping']
    if (len(mapping) != 64 or set(mlx) != set(mapping) or set(hf) != set(mapping.values())
            or any(mlx[k].dtype != np.float32 or hf[v].dtype != np.float32
                or not np.isfinite(mlx[k]).all() or not np.array_equal(mlx[k], hf[v].T)
                for k, v in mapping.items())):
        raise ValueError('calendar_exact_gpu_mac_parent_required')
    rows = [json.loads(line) for line in (root/'train.jsonl').read_text().splitlines()]
    if (len(rows) != 512 or len({r['id'] for r in rows}) != 512
            or sum(r.get('provenance') == 'POST_R8_CALENDAR_LOCATION_CONTRAST' for r in rows) != 256
            or any(r.get('split', 'TRAIN') != 'TRAIN' for r in rows)
            or len(training_batches(rows, CALENDAR_RECIPE)) != 128):
        raise ValueError('calendar_sampler_changed')


def verify_time_focus(root, manifest):
    import numpy as np
    from safetensors.numpy import load_file
    warm = root/'repair-parent'
    previous = json.loads((warm/'previous-manifest.json').read_text())
    state = json.loads((warm/'previous-state.json').read_text())
    receipt = json.loads((warm/'receipt.json').read_text())
    freeze = json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart') != time_warmstart()
            or manifest.get('optimizerStateResumed') is not False or 'continuation' in manifest
            or previous.get('kind') != CALENDAR_KIND or previous.get('recipe') != CALENDAR_RECIPE
            or previous.get('counts') != CALENDAR_COUNTS or previous.get('parentMapping') != manifest['parentMapping']
            or state.get('phase') != 'REMOVED' or state.get('resourcesRemoved') is not True
            or state.get('optimizerUpdates') != 128 or state.get('failure') is not None
            or receipt.get('step') != 128 or receipt.get('factorsChangedFromParent') != 64
            or receipt.get('mlxAdapterSha256') != TIME_MLX or receipt.get('hfAdapterSha256') != TIME_HF
            or sha(warm/'adapters.safetensors') != TIME_MLX
            or sha(warm/'adapter_model.safetensors') != TIME_HF
            or freeze.get('kind') != 'R10_TIME_FOCUS_DATA_PACKAGE'
            or freeze.get('counts') != TIME_COUNTS or freeze.get('testRowsInBundle') != 0
            or freeze.get('trainSha256') != sha(root/'train.jsonl')
            or freeze.get('devSha256') != sha(root/'dev.jsonl')):
        raise ValueError('time_closed_selected_r9_and_data_required')
    mlx = load_file(str(warm/'adapters.safetensors'))
    hf = load_file(str(warm/'adapter_model.safetensors'))
    mapping = manifest['parentMapping']
    if (len(mapping) != 64 or set(mlx) != set(mapping) or set(hf) != set(mapping.values())
            or any(mlx[k].dtype != np.float32 or hf[v].dtype != np.float32
                or not np.isfinite(mlx[k]).all() or not np.array_equal(mlx[k], hf[v].T)
                for k, v in mapping.items())):
        raise ValueError('time_exact_gpu_mac_parent_required')
    rows = [json.loads(line) for line in (root/'train.jsonl').read_text().splitlines()]
    if (len(rows) != 512 or len({r['id'] for r in rows}) != 512
            or sum(r.get('provenance') == 'POST_R9_TIME_FOCUS_CONTRAST' for r in rows) != 256
            or any(r.get('split', 'TRAIN') != 'TRAIN' for r in rows)
            or len(training_batches(rows, TIME_RECIPE)) != 128):
        raise ValueError('time_sampler_changed')


def prepare_symbolic(args,r12=False,r13=False):
    counts=R13_COUNTS if r13 else R12_COUNTS if r12 else SYMBOLIC_COUNTS
    recipe=R13_RECIPE if r13 else R12_RECIPE if r12 else SYMBOLIC_RECIPE
    kind=R13_KIND if r13 else R12_KIND if r12 else SYMBOLIC_KIND
    data_kind='R13_DEV_DERIVED_TYPED_CORRECTION'if r13 else'R12_TYPED_VISIT_AND_CTO_REPAIR'if r12 else'R11_SOURCE_BOUND_TIME_DATA_PACKAGE'
    oracle=366 if r13 else 446 if r12 else 624
    previous=verify(args.previous)
    freeze=json.loads(args.freeze.read_text())
    state=json.loads(args.previous_state.read_text())
    receipt=json.loads((args.repair_hf_parent/'receipt.json').read_text())
    if (previous['kind']!=(R12_KIND if r13 else TIME_KIND) or freeze.get('kind')!=data_kind
            or freeze.get('counts')!=counts or freeze.get('testUploadedForTraining')is not False
            or freeze.get('optimizerUpdates')!=0 or freeze.get('independentOracleMatched')!=oracle
            or state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True or state.get('failure')is not None
            or state.get('optimizerUpdates')!=(174 if r13 else 128) or receipt.get('step')!=(174 if r13 else 128)
            or receipt.get('mlxAdapterSha256')!=(R13_MLX if r13 else SYMBOLIC_MLX) or receipt.get('hfAdapterSha256')!=(R13_HF if r13 else SYMBOLIC_HF)):
        raise ValueError('symbolic_reviewed_data_and_closed_r10_required')
    for name,digest in freeze['files'].items():
        if Path(name).is_absolute()or '..'in Path(name).parts or sha(args.data/name)!=digest:
            raise ValueError('symbolic_source_data_changed')
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/'))or name in('mlx-adapter-config.json','mac-transfer-probe.json'):
            destination=root/name;destination.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(args.previous/name,destination)
    shutil.copyfile(args.data.parent/'output-schema.json',root/'output-schema.json')
    for name in('train.jsonl','dev.jsonl','native-surface-audit.json'):shutil.copyfile(args.data/name,root/name)
    write(root/'audit.json',{'kind':'TARGETED_DATA_BOUND_RECEIPT','sourceFreezeSha256':sha(args.freeze),'counts':counts,'testRowsInBundle':0})
    for source,dest in [('nuknuk-dense-training.py','worker.py'),('nuknuk-common-base.py','common-base.py'),('nuknuk-dense-data.py','training-data-audit.py')]:shutil.copyfile(Path(__file__).with_name(source),root/dest)
    warm=root/'repair-parent';warm.mkdir()
    for src,dest in [(args.repair_parent/'adapters.safetensors','adapters.safetensors'),(args.repair_hf_parent/'adapter_model.safetensors','adapter_model.safetensors'),(args.repair_hf_parent/'receipt.json','receipt.json'),(args.previous_state,'previous-state.json'),(args.previous/'manifest.json','previous-manifest.json')]:shutil.copyfile(src,warm/dest)
    write(root/'repair-freeze.json',{'kind':freeze['kind'],'counts':counts,'sourceFreezeSha256':sha(args.freeze),'trainSha256':sha(root/'train.jsonl'),'devSha256':sha(root/'dev.jsonl'),'testRowsInBundle':0})
    manifest={k:previous[k]for k in('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256','representedShards','expectedKeys','parentMlxSha256','parentMapping')}
    manifest.update({'kind':kind,'optimizerAllowed':True,'productionActivation':False,'optimizerStateResumed':False,'recipe':dict(recipe),'counts':counts,'repairWarmstart':r13_warmstart()if r13 else r12_warmstart()if r12 else symbolic_warmstart(),'testRowsInBundle':0,'allPrefixAndTargetTokensBound':True,'generationGrammarSeparators':[', ',': '],
        'files':{str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_symbolic(root, manifest):
    r13=manifest.get('kind')==R13_KIND
    r12=manifest.get('kind')==R12_KIND
    counts=R13_COUNTS if r13 else R12_COUNTS if r12 else SYMBOLIC_COUNTS
    recipe=R13_RECIPE if r13 else R12_RECIPE if r12 else SYMBOLIC_RECIPE
    data_kind='R13_DEV_DERIVED_TYPED_CORRECTION'if r13 else'R12_TYPED_VISIT_AND_CTO_REPAIR'if r12 else'R11_SOURCE_BOUND_TIME_DATA_PACKAGE'
    import numpy as np
    from safetensors.numpy import load_file
    warm=root/'repair-parent'
    previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text())
    receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart')!=(r13_warmstart()if r13 else r12_warmstart()if r12 else symbolic_warmstart()) or manifest.get('optimizerStateResumed')is not False
            or 'continuation'in manifest or previous.get('kind')!=(R12_KIND if r13 else TIME_KIND) or previous.get('recipe')!=(R12_RECIPE if r13 else TIME_RECIPE)
            or previous.get('counts')!=(R12_COUNTS if r13 else TIME_COUNTS) or previous.get('parentMapping')!=manifest['parentMapping']
            or state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True or state.get('failure')is not None
            or state.get('optimizerUpdates')!=(174 if r13 else 128) or receipt.get('step')!=(174 if r13 else 128) or receipt.get('factorsChangedFromParent')!=64
            or receipt.get('mlxAdapterSha256')!=(R13_MLX if r13 else SYMBOLIC_MLX) or receipt.get('hfAdapterSha256')!=(R13_HF if r13 else SYMBOLIC_HF)
            or sha(warm/'adapters.safetensors')!=(R13_MLX if r13 else SYMBOLIC_MLX) or sha(warm/'adapter_model.safetensors')!=(R13_HF if r13 else SYMBOLIC_HF)
            or freeze.get('kind')!=data_kind or freeze.get('counts')!=counts
            or freeze.get('testRowsInBundle')!=0 or freeze.get('trainSha256')!=sha(root/'train.jsonl')
            or freeze.get('devSha256')!=sha(root/'dev.jsonl')):
        raise ValueError('symbolic_closed_selected_r10_and_data_required')
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'))
    mapping=manifest['parentMapping']
    if (len(mapping)!=64 or set(mlx)!=set(mapping) or set(hf)!=set(mapping.values())
            or any(mlx[k].dtype!=np.float32 or hf[v].dtype!=np.float32 or not np.isfinite(mlx[k]).all()
                or not np.array_equal(mlx[k],hf[v].T)for k,v in mapping.items())):
        raise ValueError('symbolic_exact_gpu_mac_parent_required')
    rows=[json.loads(line)for line in(root/'train.jsonl').read_text().splitlines()]
    if (len(rows)!=counts['TRAIN'] or len({r['id']for r in rows})!=counts['TRAIN']
            or sum(r.get('provenance')==('R13_TARGETED_CORRECTION'if r13 else'R12_TARGETED_REPAIR'if r12 else'POST_R10_SOURCE_BOUND_TEMPORAL_INTENT')for r in rows)!=(312 if r13 else 568 if r12 else 384)
            or any(r.get('split')!='TRAIN'for r in rows) or len(training_batches(rows,recipe))!=(268 if r13 else 174 if r12 else 128)):
        raise ValueError('symbolic_train_only_sampler_changed')
    if r13 and (sum(r.get('source')=='R13_R12_TRAIN_RETENTION'for r in rows)!=96 or sum(r.get('source')=='R13_R10_TRAIN_REPLAY'for r in rows)!=128):raise ValueError('r13_train_retention_inventory_changed')
    diagnostic_dev_rows([json.loads(line)for line in(root/'dev.jsonl').read_text().splitlines()], R13_KIND if r13 else R12_KIND if r12 else SYMBOLIC_KIND)


def r14_warmstart():
    return {'mlxSha256':R14_MLX,'hfSha256':R14_HF,'priorOptimizerUpdates':268,
        'optimizerStateResumed':False,'repairRows':384,'processedExamples':640,'updates':160}


def prepare_r14(args):
    previous=verify(args.previous)
    if previous['kind']!=R13_KIND:raise ValueError('r14_requires_r13_parent')
    freeze=json.loads(args.freeze.read_text())
    if (freeze.get('kind')!='R14_R13_SWISS_CONTEXT_PACKAGE' or freeze.get('counts')!=R14_COUNTS
        or freeze.get('optimizerUpdates')!=0 or freeze.get('independentOracleMatched')!=259
        or freeze.get('testUploadedForTraining')is not False):raise ValueError('r14_audited_package_required')
    for name,digest in freeze['files'].items():
        if Path(name).is_absolute()or'..'in Path(name).parts or sha(args.data/name)!=digest:raise ValueError('r14_frozen_data_changed')
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/'))or name in('mlx-adapter-config.json','mac-transfer-probe.json'):
            p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(args.previous/name,p)
    shutil.copyfile(args.data.parent/'output-schema.json',root/'output-schema.json')
    for name in('train.jsonl','dev.jsonl','native-surface-audit.json'):shutil.copyfile(args.data/name,root/name)
    for source,dest in [('nuknuk-dense-training.py','worker.py'),('nuknuk-common-base.py','common-base.py'),('nuknuk-dense-data.py','training-data-audit.py'),('nuknuk-swiss-lexicon.json','swiss-lexicon.json')]:shutil.copyfile(Path(__file__).with_name(source),root/dest)
    warm=root/'repair-parent';warm.mkdir()
    for src,dest in[(args.repair_parent/'adapters.safetensors','adapters.safetensors'),(args.repair_hf_parent/'adapter_model.safetensors','adapter_model.safetensors'),(args.repair_hf_parent/'receipt.json','receipt.json'),(args.previous_state,'previous-state.json'),(args.previous/'manifest.json','previous-manifest.json')]:shutil.copyfile(src,warm/dest)
    write(root/'repair-freeze.json',{**freeze,'sourceFreezeSha256':sha(args.freeze)})
    write(root/'audit.json',{'kind':'R14_SWISS_CONTEXT_AUDITED_PACKAGE','testRowsInBundle':0,'sourceFreezeSha256':sha(args.freeze)})
    manifest={k:previous[k]for k in('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256','representedShards','expectedKeys','parentMlxSha256','parentMapping')}
    manifest.update({'kind':R14_KIND,'optimizerAllowed':True,'productionActivation':False,'optimizerStateResumed':False,'recipe':dict(R14_RECIPE),'counts':R14_COUNTS,'repairWarmstart':r14_warmstart(),'testRowsInBundle':0,'allPrefixAndTargetTokensBound':True,'generationGrammarSeparators':[', ',': '],
        'files':{str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_r14(root,manifest):
    import numpy as np
    from safetensors.numpy import load_file
    from collections import Counter
    warm=root/'repair-parent'
    previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text())
    receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart')!=r14_warmstart() or manifest.get('optimizerStateResumed')is not False
        or'continuation'in manifest or previous.get('kind')!=R13_KIND or previous.get('recipe')!=R13_RECIPE or previous.get('counts')!=R13_COUNTS
        or previous.get('parentMapping')!=manifest['parentMapping']
        or state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True or state.get('failure')is not None
        or state.get('optimizerUpdates')!=268 or receipt.get('step')!=268 or receipt.get('factorsChangedFromParent')!=64
        or receipt.get('mlxAdapterSha256')!=R14_MLX or receipt.get('hfAdapterSha256')!=R14_HF
        or sha(warm/'adapters.safetensors')!=R14_MLX or sha(warm/'adapter_model.safetensors')!=R14_HF
        or freeze.get('kind')!='R14_R13_SWISS_CONTEXT_PACKAGE' or freeze.get('counts')!=R14_COUNTS
        or freeze.get('independentOracleMatched')!=259 or freeze.get('testUploadedForTraining')is not False
        or any(sha(root/name)!=digest for name,digest in freeze['files'].items())):raise ValueError('r14_closed_r13_parent_and_frozen_data_required')
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'));mapping=manifest['parentMapping']
    if(len(mapping)!=64 or set(mlx)!=set(mapping)or set(hf)!=set(mapping.values())or any(mlx[k].dtype!=np.float32 or hf[v].dtype!=np.float32 or not np.isfinite(mlx[k]).all()or not np.isfinite(hf[v]).all()or not np.array_equal(mlx[k],hf[v].T)for k,v in mapping.items())):raise ValueError('r14_exact_gpu_mac_parent_required')
    rows=[json.loads(s)for s in(root/'train.jsonl').read_text().splitlines()]
    if(len(rows)!=640 or len({r['id']for r in rows})!=640 or any(r.get('split')!='TRAIN'for r in rows)
        or sum(r.get('provenance')=='R14_SWISS_CONTEXT_CONTRAST'for r in rows)!=384
        or sum(r.get('source')=='R14_R13_TRAIN_RETENTION'for r in rows)!=128
        or sum(r.get('source')=='R14_R10_TRAIN_REPLAY'for r in rows)!=128
        or len(training_batches(rows,R14_RECIPE))!=160):raise ValueError('r14_train_only_sampler_changed')
    diagnostic_dev_rows([json.loads(s)for s in(root/'dev.jsonl').read_text().splitlines()],R14_KIND)


def r15_warmstart():
    return {'mlxSha256':R15_MLX,'hfSha256':R15_HF,'priorOptimizerUpdates':160,
        'optimizerStateResumed':False,'repairRows':384,'processedExamples':640,'updates':160}


def prepare_r15(args):
    previous=verify(args.previous)
    if previous['kind']!=R14_KIND:raise ValueError('r15_requires_r14_parent')
    freeze=json.loads(args.freeze.read_text())
    if (freeze.get('kind')!='R15_R14_BALANCED_SWISS_PACKAGE' or freeze.get('counts')!=R15_COUNTS
        or freeze.get('optimizerUpdates')!=0 or freeze.get('independentOracleMatched')!=295
        or freeze.get('testUploadedForTraining')is not False or freeze.get('localTestCount')!=96
        or set(freeze.get('files',{}))!={'train.jsonl','dev.jsonl','native-surface-audit.json'}):raise ValueError('r15_audited_package_required')
    for name,digest in freeze['files'].items():
        if Path(name).is_absolute()or'..'in Path(name).parts or sha(args.data/name)!=digest:raise ValueError('r15_frozen_data_changed')
    root=args.output;root.mkdir(exist_ok=False);(root/'results').mkdir()
    for name in previous['files']:
        if name.startswith(('parent/','tokenizer/'))or name in('mlx-adapter-config.json','mac-transfer-probe.json'):
            p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(args.previous/name,p)
    shutil.copyfile(args.data.parent/'output-schema.json',root/'output-schema.json')
    for name in('train.jsonl','dev.jsonl','native-surface-audit.json'):shutil.copyfile(args.data/name,root/name)
    for source,dest in [('nuknuk-dense-training.py','worker.py'),('nuknuk-common-base.py','common-base.py'),('nuknuk-dense-data.py','training-data-audit.py'),('nuknuk-swiss-lexicon.json','swiss-lexicon.json')]:shutil.copyfile(Path(__file__).with_name(source),root/dest)
    warm=root/'repair-parent';warm.mkdir()
    for src,dest in[(args.repair_parent/'adapters.safetensors','adapters.safetensors'),(args.repair_hf_parent/'adapter_model.safetensors','adapter_model.safetensors'),(args.repair_hf_parent/'receipt.json','receipt.json'),(args.previous_state,'previous-state.json'),(args.previous/'manifest.json','previous-manifest.json')]:shutil.copyfile(src,warm/dest)
    write(root/'repair-freeze.json',{**freeze,'sourceFreezeSha256':sha(args.freeze)})
    write(root/'audit.json',{'kind':'R15_SWISS_CONTEXT_AUDITED_PACKAGE','testRowsInBundle':0,'sourceFreezeSha256':sha(args.freeze)})
    manifest={k:previous[k]for k in('modelRevision','sourceRepo','sourceFiles','representedReceiptSha256','representedShards','expectedKeys','parentMlxSha256','parentMapping')}
    manifest.update({'kind':R15_KIND,'optimizerAllowed':True,'productionActivation':False,'optimizerStateResumed':False,'recipe':dict(R15_RECIPE),'counts':R15_COUNTS,'repairWarmstart':r15_warmstart(),'testRowsInBundle':0,'allPrefixAndTargetTokensBound':True,'generationGrammarSeparators':[', ',': '],
        'files':{str(p.relative_to(root)):sha(p)for p in root.rglob('*')if p.is_file()}})
    write(root/'manifest.json',manifest);verify(root);return manifest


def verify_r15(root,manifest):
    import numpy as np
    from safetensors.numpy import load_file
    from collections import Counter
    warm=root/'repair-parent'
    previous=json.loads((warm/'previous-manifest.json').read_text())
    state=json.loads((warm/'previous-state.json').read_text())
    receipt=json.loads((warm/'receipt.json').read_text())
    freeze=json.loads((root/'repair-freeze.json').read_text())
    if (manifest.get('repairWarmstart')!=r15_warmstart() or manifest.get('optimizerStateResumed')is not False
        or'continuation'in manifest or previous.get('kind')!=R14_KIND or previous.get('recipe')!=R14_RECIPE or previous.get('counts')!=R14_COUNTS
        or previous.get('parentMapping')!=manifest['parentMapping']
        or state.get('phase')!='REMOVED' or state.get('resourcesRemoved')is not True or state.get('failure')is not None
        or state.get('optimizerUpdates')!=160 or receipt.get('step')!=160 or receipt.get('factorsChangedFromParent')!=64
        or receipt.get('mlxAdapterSha256')!=R15_MLX or receipt.get('hfAdapterSha256')!=R15_HF
        or sha(warm/'adapters.safetensors')!=R15_MLX or sha(warm/'adapter_model.safetensors')!=R15_HF
        or freeze.get('kind')!='R15_R14_BALANCED_SWISS_PACKAGE' or freeze.get('counts')!=R15_COUNTS
        or freeze.get('independentOracleMatched')!=295 or freeze.get('testUploadedForTraining')is not False or freeze.get('localTestCount')!=96
        or set(freeze.get('files',{}))!={'train.jsonl','dev.jsonl','native-surface-audit.json'}
        or any(sha(root/name)!=digest for name,digest in freeze['files'].items())):raise ValueError('r15_closed_r14_parent_and_frozen_data_required')
    mlx=load_file(str(warm/'adapters.safetensors'));hf=load_file(str(warm/'adapter_model.safetensors'));mapping=manifest['parentMapping']
    if(len(mapping)!=64 or set(mlx)!=set(mapping)or set(hf)!=set(mapping.values())or any(mlx[k].dtype!=np.float32 or hf[v].dtype!=np.float32 or not np.isfinite(mlx[k]).all()or not np.isfinite(hf[v]).all()or not np.array_equal(mlx[k],hf[v].T)for k,v in mapping.items())):raise ValueError('r15_exact_gpu_mac_parent_required')
    rows=[json.loads(s)for s in(root/'train.jsonl').read_text().splitlines()]
    if(len(rows)!=640 or len({r['id']for r in rows})!=640 or any(r.get('split')!='TRAIN'for r in rows)
        or sum(r.get('provenance')=='R15_BALANCED_SWISS_CONTRAST'for r in rows)!=384
        or sum(r.get('source')=='R15_R13_TRAIN_RETENTION'for r in rows)!=128
        or sum(r.get('source')=='R15_R10_TRAIN_REPLAY'for r in rows)!=128
        or len(training_batches(rows,R15_RECIPE))!=160):raise ValueError('r15_train_only_sampler_changed')
    diagnostic_dev_rows([json.loads(s)for s in(root/'dev.jsonl').read_text().splitlines()],R15_KIND)


def verify(root):
    manifest = json.loads((root / 'manifest.json').read_text())
    repair = manifest.get('kind') == REPAIR_KIND
    integrated=manifest.get('kind')==INTEGRATED_KIND
    swiss=manifest.get('kind')==SWISS_KIND
    polish=manifest.get('kind')==POLISH_KIND
    alignment=manifest.get('kind')==ALIGNMENT_KIND
    resume=manifest.get('kind')==ALIGNMENT_RESUME_KIND
    r15=manifest.get('kind')==R15_KIND
    r14=manifest.get('kind')==R14_KIND
    r13=manifest.get('kind')==R13_KIND
    r12=manifest.get('kind')==R12_KIND
    symbolic=manifest.get('kind')==SYMBOLIC_KIND
    time_focus=manifest.get('kind')==TIME_KIND
    calendar_round=manifest.get('kind')==CALENDAR_KIND
    field=manifest.get('kind')==FIELD_KIND
    targeted=manifest.get('kind')==TARGETED_KIND
    alignment=alignment or resume
    broad = r15 or r14 or r13 or r12 or symbolic or time_focus or calendar_round or field or targeted or manifest.get('kind') in (GRAMMAR_KIND,REPAIR_KIND,INTEGRATED_KIND,SWISS_KIND,POLISH_KIND,ALIGNMENT_KIND,ALIGNMENT_RESUME_KIND)
    counts=R15_COUNTS if r15 else R14_COUNTS if r14 else R13_COUNTS if r13 else R12_COUNTS if r12 else SYMBOLIC_COUNTS if symbolic else TIME_COUNTS if time_focus else CALENDAR_COUNTS if calendar_round else FIELD_COUNTS if field else TARGETED_COUNTS if targeted else ALIGNMENT_COUNTS if alignment else POLISH_COUNTS if polish else SWISS_COUNTS if swiss else {'TRAIN':3288,'DEV':748}if integrated else {'TRAIN':3144,'DEV':676} if repair else {'TRAIN':2920,'DEV':564} if broad else {'TRAIN':750,'DEV':76}
    if (manifest.get('kind') not in (KIND, CONTINUATION_KIND, GRAMMAR_KIND,REPAIR_KIND,INTEGRATED_KIND,SWISS_KIND,POLISH_KIND,ALIGNMENT_KIND,ALIGNMENT_RESUME_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND) or manifest.get('modelRevision') != REVISION
            or manifest.get('parentMlxSha256') != PARENT or manifest.get('productionActivation') is not False
            or manifest.get('testRowsInBundle') != 0 or len(manifest.get('expectedKeys', [])) != 427
            or len(set(manifest.get('expectedKeys', []))) != 427
            or manifest.get('sourceRepo') != 'mlx-community/Qwen3.5-9B-4bit'
            or manifest.get('counts') != counts
            or not {'train.jsonl','dev.jsonl','worker.py','common-base.py',
                    'parent/adapter_model.safetensors','parent/adapter_config.json',
                    'mlx-adapter-config.json','output-schema.json','mac-transfer-probe.json'} <= set(manifest.get('files', {}))
            or manifest.get('optimizerAllowed') is not True):
        raise ValueError('dense9b_campaign_manifest_invalid')
    for name, digest in manifest['files'].items():
        if Path(name).is_absolute() or '..' in Path(name).parts or sha(root / name) != digest:
            raise ValueError('dense9b_campaign_file_changed:' + name)
    recipe = R15_RECIPE if r15 else R14_RECIPE if r14 else R13_RECIPE if r13 else R12_RECIPE if r12 else SYMBOLIC_RECIPE if symbolic else TIME_RECIPE if time_focus else CALENDAR_RECIPE if calendar_round else FIELD_RECIPE if field else TARGETED_RECIPE if targeted else ALIGNMENT_RECIPE if alignment else POLISH_RECIPE if polish else SWISS_RECIPE if swiss else INTEGRATED_RECIPE if integrated else REPAIR_RECIPE if repair else GRAMMAR_RECIPE if broad else {'epochs': 1, 'gradientAccumulation': 4, 'learningRate': 2e-5,
            'warmupFraction': .07, 'weightDecay': 0.0, 'seed': 20261126, 'checkpointEvery': 20}
    if manifest['recipe'] != recipe:
        raise ValueError('dense9b_recipe_changed')
    if broad:
        verify_grammar(root, manifest)
    if r15:
        verify_r15(root,manifest)
    elif r14:
        verify_r14(root,manifest)
    elif symbolic or r12 or r13:
        verify_symbolic(root,manifest)
    elif time_focus:
        verify_time_focus(root,manifest)
    elif calendar_round:
        verify_calendar(root,manifest)
    elif field:
        verify_field(root,manifest)
    elif targeted:
        verify_targeted(root,manifest)
    elif resume:
        verify_alignment_resume(root,manifest)
    elif alignment:
        verify_alignment(root,manifest)
    elif polish:
        verify_polish(root,manifest)
    elif swiss:
        verify_swiss(root,manifest)
    elif integrated:
        verify_integrated(root,manifest)
    elif repair:
        verify_repair(root,manifest)
    else:
        verify_continuation(root, manifest)
    return manifest


def verify_continuation(root, manifest):
    if manifest['kind'] in (KIND, GRAMMAR_KIND):
        if 'continuation' in manifest:raise ValueError('dense9b_continuation_requires_explicit_kind')
        return
    continuation = manifest.get('continuation', {})
    if continuation != {'startStep': 100, 'optimizerStateResumed': False, 'optimizerReset': True,
                         'warmStartMlxSha256': CONTINUATION_MLX, 'warmStartHfSha256': CONTINUATION_HF}:
        raise ValueError('dense9b_continuation_scope_invalid')
    previous = json.loads((root/'continuation/previous-manifest.json').read_text())
    state = json.loads((root/'continuation/previous-state.json').read_text())
    receipt = json.loads((root/'continuation/checkpoint-receipt.json').read_text())
    protected = lambda value: {k:v for k,v in value.items()if k not in ('kind','files','continuation')}
    if (previous.get('kind') != KIND or protected(previous) != protected(manifest)
            or state.get('phase') != 'REMOVED' or state.get('resourcesRemoved') is not True
            or state.get('limitPolicy') != 'COST_ONLY_50_USD'
            or receipt.get('step') != 100 or receipt.get('parentMlxSha256') != PARENT
            or receipt.get('factorsChangedFromParent') != 64
            or receipt.get('mlxAdapterSha256') != CONTINUATION_MLX
            or receipt.get('hfAdapterSha256') != CONTINUATION_HF
            or sha(root/'continuation/adapters.safetensors') != CONTINUATION_MLX
            or sha(root/'continuation/adapter_model.safetensors') != CONTINUATION_HF
            or any(manifest['files'].get(k)!=v for k,v in previous['files'].items()if k!='worker.py')):
        raise ValueError('dense9b_continuation_lineage_or_data_changed')


def repair_row(row):
    return isinstance(row,dict) and row.get('source') in (
        'R2_DIAGNOSIS_DERIVED_CONTRAST','R2_CONFIRMED_DESSERT_ERRATUM')


def training_batches(rows, recipe):
    import random
    batches = []
    for epoch in range(recipe['epochs']):
        order = list(rows)
        if 'repairRepeats' in recipe:
            selector=(lambda row:row.get('provenance')==recipe['repairProvenance'])if 'repairProvenance'in recipe else repair_row
            order.extend(row for _ in range(recipe['repairRepeats']-1) for row in rows if selector(row))
        random.Random(recipe['seed'] + epoch).shuffle(order)
        batches.extend(order[i:i+recipe['gradientAccumulation']]
                       for i in range(0,len(order),recipe['gradientAccumulation']))
    return batches


def worker_authority_valid(root, authority, heartbeat, now, guard_failed=False, ceiling=50):
    # SSH deliberately has no provider credential environment. The independent
    # guard attests provider-injected identity read from /proc/1/environ.
    return (root == Path('/workspace/backyrd-cloud-speed')
        and authority.get('optimizerAllowed') is True and authority.get('productionActivation') is False
        and ((ceiling in (50,60)) or (authority.get('budgetMode')=='CURRENT_PREPAID_BALANCE_V1'
            and isinstance(ceiling,(int,float)) and not isinstance(ceiling,bool) and math.isfinite(ceiling)
            and 0<ceiling<=authority.get('balanceAtAllocationUsd',0)
            and ((authority.get('runDebitCapUsd')in(4,6,10) and authority.get('reserveUsd')==5) or (ceiling==7 and authority.get('runDebitCapUsd')==5 and authority.get('reserveUsd')==2) or (ceiling==8 and authority.get('runDebitCapUsd')==6 and authority.get('reserveUsd')==2))
            and authority.get('runDebitCapUsd')+authority.get('reserveUsd')==ceiling))
        and authority.get('totalCeilingUsd') == ceiling
        and heartbeat.get('podId') == authority.get('podId')
        and heartbeat.get('deadline') == authority.get('deadline')
        and 0 <= now-heartbeat.get('heartbeat', 0) < 60
        and now < authority.get('deadline', 0) and not guard_failed)


def worker(root):
    authority = json.loads((root / 'authority.json').read_text())
    kind=json.loads((root/'manifest.json').read_text()).get('kind')
    if (kind in(ALIGNMENT_KIND,ALIGNMENT_RESUME_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND)
            and (authority.get('budgetMode')!='CURRENT_PREPAID_BALANCE_V1'
                or authority.get('totalCeilingUsd')!=(8 if kind in (R12_KIND,R13_KIND,R14_KIND,R15_KIND) else 7 if kind in (CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND) else 15 if kind==FIELD_KIND else 9 if kind==ALIGNMENT_RESUME_KIND else 11))):
        raise ValueError('alignment_current_prepaid_authority_required')
    heartbeat = json.loads(Path('/tmp/backyrd-guard.ready').read_text())
    if (not worker_authority_valid(root, authority, heartbeat, time.time(), Path('/tmp/backyrd-guard.failed').exists(),
            ceiling=authority.get('totalCeilingUsd') if kind in(ALIGNMENT_KIND,ALIGNMENT_RESUME_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND) else 60 if kind in (SWISS_KIND,POLISH_KIND) else 50)
            or authority.get('manifestSha256') != sha(root / 'manifest.json')
            or os.getpid() != os.getpgrp()):
        raise ValueError('dense9b_execution_authority_invalid')
    write('/tmp/backyrd-speed-owned.json', {'kind': 'BACKYRD_CLOUD_SPEED_OWNED_GROUP_V1',
        'root': str(root), 'podId': authority['podId'], 'processGroup': os.getpgrp()})
    manifest = verify(root)
    result = root / 'results'
    result.mkdir(exist_ok=True)
    # A narrowly pinned add-on install leaves the image's Torch/Transformers intact.
    import subprocess
    subprocess.run(['python3', '-m', 'pip', 'install', '--no-deps', '--disable-pip-version-check',
                    'peft==0.21.2', 'accelerate==1.15.0'], check=True, timeout=180)
    import importlib.metadata
    versions = {name: importlib.metadata.version(name) for name in
                ('torch', 'transformers', 'peft', 'accelerate', 'safetensors', 'huggingface-hub')}
    if versions['transformers'] != '5.22.2' or versions['peft'] != '0.21.2':
        raise ValueError('dense9b_gpu_runtime_version_changed')
    write(result / 'runtime.json', versions)
    from huggingface_hub import snapshot_download
    source = Path(snapshot_download(manifest['sourceRepo'], revision=REVISION,
                  allow_patterns=list(manifest['sourceFiles']), cache_dir=str(root / 'source-cache')))
    for name, digest in manifest['sourceFiles'].items():
        if sha(source / name) != digest:
            raise ValueError('dense9b_source_hash_changed:' + name)
    converter = load_module(root / 'common-base.py')
    converter.export(source, root / 'common-base', manifest['expectedKeys'], text_model_type='qwen3_5_text')
    if sha(root / 'common-base/common-base-receipt.json') != manifest['representedReceiptSha256']:
        raise ValueError('dense9b_gpu_export_differs_from_mac')
    for name, digest in manifest['representedShards'].items():
        if sha(root / 'common-base' / name) != digest:
            raise ValueError('dense9b_gpu_export_shard_changed')
    train_gpu(root, manifest, authority, result)


def train_gpu(root, manifest, authority, result):
    import random
    import torch
    import torch.nn.functional as F
    from safetensors import safe_open
    from safetensors.torch import save_file, load_file
    from transformers import AutoModelForCausalLM
    from peft import PeftModel
    torch.manual_seed(manifest['recipe']['seed'])
    model = AutoModelForCausalLM.from_pretrained(root / 'common-base', local_files_only=True,
        trust_remote_code=False, use_safetensors=True, dtype=torch.bfloat16,
        device_map={'': 0}, attn_implementation='sdpa')
    receipt = json.loads((root / 'common-base/common-base-receipt.json').read_text())
    index = json.loads((root / 'common-base/model.safetensors.index.json').read_text())['weight_map']
    for name, entry in receipt['tensors'].items():
        if entry['dtype'] == 'F32':
            with safe_open(str(root / 'common-base' / index[name]), framework='pt', device='cpu') as stream:
                value = stream.get_tensor(name)
            parent, key = name.rsplit('.', 1)
            setattr(model.get_submodule(parent), key, torch.nn.Parameter(value.cuda().float(), requires_grad=False))
    actual = dict(model.named_parameters())
    if set(actual) != set(receipt['tensors']):
        raise ValueError('dense9b_effective_base_key_coverage')
    for name, entry in receipt['tensors'].items():
        value = actual[name].detach().cpu().contiguous()
        if (str(value.dtype) != {'BF16': 'torch.bfloat16', 'F32': 'torch.float32'}[entry['dtype']]
                or list(value.shape) != entry['shape']
                or hashlib.sha256(value.view(torch.uint8).numpy().tobytes()).hexdigest() != entry['sha256']):
            raise ValueError('dense9b_effective_base_value_changed:' + name)
    model = PeftModel.from_pretrained(model, root / 'parent', is_trainable=True)
    parent = load_file(str(root / 'parent/adapter_model.safetensors'))
    params = {n: p for n, p in model.named_parameters() if p.requires_grad}
    normalized = {n.replace('.default.', '.'): p for n, p in params.items()}
    if set(normalized) != set(parent) or any(not torch.equal(p.detach().cpu(), parent[n]) for n, p in normalized.items()):
        raise ValueError('dense9b_effective_parent_changed')
    write(result / 'base-parent-admission.json', {'status': 'PASS', 'baseTensors': 427,
        'parentFactors': len(params), 'fp32SourceTensorsRestored': sum(e['dtype']=='F32' for e in receipt['tensors'].values()),
        'allRepresentedValuesAndLearnedParentVerified': True,
        'numericalBackendParityClaimed': False, 'baseWeightsTrainable': False})
    base = model.get_base_model()
    base.model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={'use_reentrant': False})
    model.config.use_cache = False
    train = [json.loads(line) for line in (root / 'train.jsonl').read_text().splitlines()]
    dev = [json.loads(line) for line in (root / 'dev.jsonl').read_text().splitlines()]
    if len(train) != manifest['counts']['TRAIN'] or len(dev) != manifest['counts']['DEV']:
        raise ValueError('dense9b_count_mismatch')
    batches = training_batches(train, manifest['recipe'])
    optimizer = torch.optim.AdamW(list(params.values()), lr=manifest['recipe']['learningRate'], weight_decay=0)
    total = len(batches)
    warmup = math.ceil(total * manifest['recipe']['warmupFraction'])
    model.train()
    optimizer.zero_grad(set_to_none=True)
    started = time.time()

    def loss_for(row):
        prefix, target = row['prefixIds'], row['targetIds']
        ids = torch.tensor([prefix + target[:-1]], dtype=torch.long, device='cuda')
        hidden = base.model(input_ids=ids, use_cache=False).last_hidden_state[:, len(prefix)-1:]
        logits = base.lm_head(hidden)
        labels = torch.tensor(target, dtype=torch.long, device='cuda')
        return F.cross_entropy(logits.float().reshape(-1, logits.shape[-1]), labels)

    def checkpoint(step, status):
        final_path = result / f'checkpoint-{step:04d}'
        path = result / f'.pending-{step:04d}'
        path.mkdir(exist_ok=False)
        model.save_pretrained(path, safe_serialization=True, save_embedding_layers=False)
        # Export an explicit MLX transpose without merging or re-quantizing base.
        weights = load_file(str(path / 'adapter_model.safetensors'))
        mlx = {original: weights[hf].T.contiguous() for original, hf in manifest['parentMapping'].items()}
        if len(mlx) != 64 or any(not bool(torch.isfinite(v).all()) for v in mlx.values()):
            raise ValueError('dense9b_saved_factor_invalid')
        if any(not bool(torch.isfinite(p).all()) for p in params.values()):
            raise ValueError('dense9b_nonfinite_updated_factor')
        changed = sum(not torch.equal(weights[n], parent[n]) for n in parent)
        if step>0 and changed != 64:
            raise ValueError('dense9b_not_all_64_factors_learned')
        save_file(mlx, str(path / 'adapters.safetensors'))
        shutil.copyfile(root / 'mlx-adapter-config.json', path / 'mlx-adapter-config.json')
        write(path / 'receipt.json', {'step': step, 'status': status, 'elapsedSeconds': time.time()-started,
            'mlxAdapterSha256': sha(path / 'adapters.safetensors'), 'hfAdapterSha256': sha(path / 'adapter_model.safetensors'),
            'parentMlxSha256': manifest['continuation']['warmStartMlxSha256'] if manifest['kind']==ALIGNMENT_RESUME_KIND else manifest['repairWarmstart']['mlxSha256'] if manifest['kind']in(POLISH_KIND,ALIGNMENT_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND) else SWISS_MLX if manifest['kind']==SWISS_KIND else INTEGRATED_MLX if manifest['kind']==INTEGRATED_KIND else REPAIR_MLX if manifest['kind']==REPAIR_KIND else PARENT,
            'originalMacAnchorMlxSha256':PARENT,'factorsChangedFromParent': changed,
            'optimizerStateResumed': False, 'optimizerStateSaved': False,
            'optimizerResetAtStep': manifest.get('continuation',{}).get('startStep')})
        path.rename(final_path)
        write(result / 'latest.json', {'checkpoint': final_path.name, 'step': step, 'status': status})

    # Pre-optimizer compatibility screen uses exact historical Mac targets,
    # including their original serialization. This is not a semantic score.
    probe = json.loads((root / 'mac-transfer-probe.json').read_text())
    paired = []
    with torch.no_grad():
        model.eval()
        for row in probe['cases']:
            measured = float(loss_for(row))
            paired.append({'id': row['id'], 'macLoss': row['macLoss'], 'gpuLoss': measured,
                           'absoluteDifference': abs(measured-row['macLoss'])})
    compatible = all(math.isfinite(r['gpuLoss']) and r['absoluteDifference'] <= probe['maxAbsoluteLossDifference'] for r in paired)
    write(result / 'parent-mac-gpu-loss.json', {'status': 'PASS' if compatible else 'FAIL',
        'cases': paired, 'maxAbsoluteLossDifferenceAllowed': probe['maxAbsoluteLossDifference'],
        'optimizerUpdates': 0, 'generationParityClaimed': False})
    if not compatible:
        raise ValueError('dense9b_parent_mac_gpu_compatibility_screen_failed')
    if manifest['kind'] in (CONTINUATION_KIND,REPAIR_KIND,INTEGRATED_KIND,SWISS_KIND,POLISH_KIND,ALIGNMENT_KIND,ALIGNMENT_RESUME_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND):
        # Explicit weights-only warmstart; the original Mac anchor above was
        # checked again before applying checkpoint100. Adam moments start fresh.
        repairing=manifest['kind']in(REPAIR_KIND,INTEGRATED_KIND,SWISS_KIND,POLISH_KIND,ALIGNMENT_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND)
        swiss=manifest['kind']==SWISS_KIND
        polish=manifest['kind']in(POLISH_KIND,ALIGNMENT_KIND,TARGETED_KIND,FIELD_KIND,CALENDAR_KIND,TIME_KIND,SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND)
        integrated=manifest['kind']==INTEGRATED_KIND
        warm = load_file(str(root/('repair-parent' if repairing else 'continuation')/'adapter_model.safetensors'))
        if set(warm) != set(normalized) or optimizer.state:
            raise ValueError('dense9b_continuation_optimizer_or_coverage_invalid')
        with torch.no_grad():
            for name, param in normalized.items():
                value=warm[name]
                if value.dtype!=torch.float32 or value.shape!=param.shape or not bool(torch.isfinite(value).all()):
                    raise ValueError('dense9b_continuation_factor_invalid')
                param.copy_(value.to(device=param.device))
        if any(not torch.equal(param.detach().cpu(),warm[name]) for name,param in normalized.items()):
            raise ValueError('dense9b_continuation_effective_weights_changed')
        if manifest['kind']==ALIGNMENT_RESUME_KIND:
            parent=warm;scope=manifest['continuation']
            write(result/'repair-parent-loaded.json',{'status':'PASS','startStep':scope['startStep'],
                'all64FactorsEqualSavedCheckpoint':True,'warmStartMlxSha256':scope['warmStartMlxSha256'],
                'warmStartHfSha256':scope['warmStartHfSha256'],'optimizerStateResumed':False,'optimizerReset':True,
                'originalMacAnchorProbeRepeatedBeforeWarmstart':True,'priorCommittedAlignmentUpdates':scope['startStep']})
        elif repairing:
            parent=warm
            write(result/'repair-parent-loaded.json',{'status':'PASS','startStep':0,
                'all64FactorsEqualSavedCheckpoint':True,'warmStartMlxSha256':manifest['repairWarmstart']['mlxSha256'] if polish else SWISS_MLX if swiss else INTEGRATED_MLX if integrated else REPAIR_MLX,
                'warmStartHfSha256':manifest['repairWarmstart']['hfSha256'] if polish else SWISS_HF if swiss else INTEGRATED_HF if integrated else REPAIR_HF,'optimizerStateResumed':False,'optimizerReset':True,
                **({'priorR14SelectedOptimizerUpdates':160} if manifest['kind']==R15_KIND else {'priorR13SelectedOptimizerUpdates':268} if manifest['kind']==R14_KIND else {'priorR12SelectedOptimizerUpdates':174} if manifest['kind']==R13_KIND else {'priorR10SelectedOptimizerUpdates':128} if manifest['kind']in(SYMBOLIC_KIND,R12_KIND,R13_KIND,R14_KIND,R15_KIND) else {'priorR9SelectedOptimizerUpdates':128} if manifest['kind']==TIME_KIND else {'priorR8SelectedOptimizerUpdates':256} if manifest['kind']==CALENDAR_KIND else {'priorR7TargetedOptimizerUpdates':156} if manifest['kind']==FIELD_KIND else {'priorR6AlignmentOptimizerUpdates':348} if manifest['kind']==TARGETED_KIND else {'priorR5PolishOptimizerUpdates':100} if manifest['kind']==ALIGNMENT_KIND else {'priorR5OptimizerUpdates':600} if polish else {'priorR4OptimizerUpdates':930} if swiss else {'priorR3OptimizerUpdates':957}if integrated else{'priorR2OptimizerUpdates':1460}),
                'originalMacAnchorProbeRepeatedBeforeWarmstart':True})
        else:
            write(result/'continuation-loaded.json', {'status':'PASS','startStep':100,
            'all64FactorsEqualSavedCheckpoint':True,'warmStartMlxSha256':CONTINUATION_MLX,
            'warmStartHfSha256':CONTINUATION_HF,'optimizerStateResumed':False,
            'optimizerReset':True,'first400ShuffledRowsAlreadyCommitted':True,
                'originalMacAnchorProbeRepeatedBeforeWarmstart':True})
    # Cover every R11 DEV family. Free-generation DEV and a fresh TEST remain
    # separate mandatory quality gates; teacher-forced loss cannot admit a model.
    diagnostic_dev = diagnostic_dev_rows(dev, manifest['kind'])
    # Loss is diagnostic only. The final semantic TEST is absent from this Pod.
    with torch.no_grad():
        model.eval()
        initial_dev = sum(float(loss_for(row)) for row in diagnostic_dev) / len(diagnostic_dev)
    model.train()
    write(result / 'dev-before.json', {'rows': [r['id'] for r in diagnostic_dev], 'meanLoss': initial_dev})
    start_step = manifest.get('continuation', {}).get('startStep', 0)
    for step in range(start_step + 1, total + 1):
        if time.time() >= authority['deadline'] - 120:
            if not (result / f'checkpoint-{step-1:04d}').exists():
                checkpoint(step - 1, 'BUDGET_STOP_PARTIAL')
            write(result / 'training-result.json', {'status': 'BUDGET_STOP_PARTIAL', 'updates': step-1,
                'plannedUpdates': total, 'understandingRateMeasured': False, 'productionActivation': False})
            (root / 'LOCAL_COMPLETE').touch()
            return
        lr = manifest['recipe']['learningRate'] * min(step / warmup, max(.1, .5 * (1 + math.cos(math.pi * max(0, step-warmup) / max(1, total-warmup)))))
        for group in optimizer.param_groups:
            group['lr'] = lr
        batch = batches[step-1]
        losses = []
        for row in batch:
            loss = loss_for(row)
            if not bool(torch.isfinite(loss)):
                raise ValueError('dense9b_nonfinite_loss')
            losses.append(float(loss.detach()))
            (loss / len(batch)).backward()
        if any(p.grad is None or not bool(torch.isfinite(p.grad).all()) for p in params.values()):
            raise ValueError('dense9b_missing_or_nonfinite_gradient')
        norm = float(torch.nn.utils.clip_grad_norm_(list(params.values()), 1.0, error_if_nonfinite=True))
        if not math.isfinite(norm) or norm<=0:
            raise ValueError('dense9b_zero_or_invalid_gradient_norm')
        optimizer.step()
        optimizer.zero_grad(set_to_none=True)
        event = {'step': step, 'of': total, 'loss': sum(losses)/len(losses), 'gradientNorm': norm,
                 'learningRate': lr, 'elapsedSeconds': time.time()-started,
                 'peakCudaAllocatedBytes': torch.cuda.max_memory_allocated()}
        with (result / 'updates.jsonl').open('a') as stream:
            stream.write(json.dumps(event) + '\n')
        print(json.dumps(event), flush=True)
        if step % manifest['recipe']['checkpointEvery'] == 0 or step == total:
            checkpoint(step, 'TRAINING_FINISHED_REQUIRES_MAC_EVALUATION' if step == total else 'CHECKPOINT')
    with torch.no_grad():
        model.eval()
        final_dev = sum(float(loss_for(row)) for row in diagnostic_dev) / len(diagnostic_dev)
    write(result / 'dev-after.json', {'rows': [r['id'] for r in diagnostic_dev], 'meanLoss': final_dev})
    write(result / 'training-result.json', {'status': 'TRAINING_FINISHED_REQUIRES_MAC_EVALUATION',
        'updates': total, 'optimizerUpdatesThisAttempt': total-start_step, 'priorCommittedUpdates': start_step,
        'optimizerResetAtStep': start_step if start_step else None,
        'trainExamples': len(train), 'trainExamplesThisAttempt': sum(len(b)for b in batches[start_step:]), 'epochs': manifest['recipe']['epochs'],
        'epochScope': 'COMMITTED_PATH_ACROSS_WEIGHTS_ONLY_CONTINUATION' if start_step else 'THIS_ATTEMPT', 'elapsedSeconds': time.time()-started,
        'repairWarmstart':manifest.get('repairWarmstart'),
        'understandingRateMeasured': False, 'productionActivation': False})
    (root / 'LOCAL_COMPLETE').touch()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['prepare', 'prepare-grammar','prepare-repair','prepare-integrated','prepare-swiss','prepare-polish','prepare-alignment','prepare-alignment-continuation','prepare-targeted','prepare-field','prepare-calendar','prepare-time-focus', 'prepare-symbolic-time','prepare-r12','prepare-r13','prepare-r14','prepare-r15', 'worker'])
    parser.add_argument('--root', type=Path)
    for name in ('output', 'catalog', 'payload', 'model', 'adapter', 'represented', 'mac-losses', 'data', 'previous',
                 'repair-parent','repair-hf-parent','previous-state','freeze'):
        parser.add_argument('--' + name, type=Path)
    args = parser.parse_args()
    if args.command in ('prepare', 'prepare-grammar','prepare-repair','prepare-integrated','prepare-swiss','prepare-polish','prepare-alignment','prepare-alignment-continuation','prepare-targeted','prepare-field','prepare-calendar','prepare-time-focus','prepare-symbolic-time','prepare-r12','prepare-r13','prepare-r14','prepare-r15'):
        prepared = prepare_r15(args) if args.command=='prepare-r15' else prepare_r14(args) if args.command=='prepare-r14' else prepare_symbolic(args,r13=True) if args.command=='prepare-r13' else prepare_symbolic(args,r12=True) if args.command=='prepare-r12' else prepare_symbolic(args) if args.command=='prepare-symbolic-time' else prepare_targeted(args,time_focus=True) if args.command=='prepare-time-focus' else prepare_targeted(args,calendar_round=True) if args.command=='prepare-calendar' else prepare_targeted(args,field=True) if args.command=='prepare-field' else prepare_targeted(args) if args.command=='prepare-targeted' else prepare_alignment_resume(args) if args.command=='prepare-alignment-continuation' else prepare_integrated(args,alignment=True) if args.command=='prepare-alignment' else prepare_integrated(args,calibrated=True,polish=True) if args.command=='prepare-polish' else prepare_integrated(args,calibrated=True) if args.command=='prepare-swiss' else prepare_integrated(args)if args.command=='prepare-integrated'else prepare_repair(args) if args.command=='prepare-repair' else prepare_grammar(args) if args.command == 'prepare-grammar' else prepare(args)
        print(json.dumps({'kind': prepared['kind'], 'counts': prepared['counts'], 'testRowsInBundle': 0}))
    else:
        try:
            worker(args.root)
        except BaseException as error:
            (args.root / 'results').mkdir(exist_ok=True)
            write(args.root / 'results/failure.json', {'type': type(error).__name__, 'message': str(error)})
            raise
