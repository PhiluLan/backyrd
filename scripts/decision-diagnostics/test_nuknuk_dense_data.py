"""No model or network: regress partial grammar admission and stale token IDs."""
import copy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('dense_data', Path(__file__).with_name('nuknuk-dense-data.py'))
data = importlib.util.module_from_spec(spec); spec.loader.exec_module(data)


class Tokenizer:
    eos_token_id = 99
    def apply_chat_template(self, *args, **kwargs): return [1, 2]
    def encode(self, text, **kwargs): return list(text.encode())


class NativeSurfaceBoundaries(unittest.TestCase):
    def row(self):
        target = {'meaning': {'facts': []}}
        return {'id':'one','query':'Kaffee','scenarioGroup':'group-one',
            'messages':[{'role':'system','content':'contract'},
                        {'role':'user','content':'{"request":"Kaffee"}'}],
            'target':target,'prefixIds':[1,2],
            'targetIds':Tokenizer().encode(data.target_text(target))+[99]}

    def test_partial_grammar_admission_is_failure_even_with_valid_json(self):
        row = self.row()
        with self.assertRaisesRegex(ValueError,'rejected_by_decoder'):
            data.validate_rows([row],Tokenizer(),lambda ids:2)
        self.assertEqual(data.validate_rows([row],Tokenizer(),len)['rows'],1)

    def test_stale_prefix_compact_target_and_missing_eos_are_rejected(self):
        for field,value in [('prefixIds',[1]),('targetIds',[3,4]),
                            ('targetIds',self.row()['targetIds'][:-1])]:
            row = self.row();row[field]=value
            with self.assertRaisesRegex(ValueError,'native_token_mismatch'):
                data.validate_rows([row],Tokenizer(),len)

    def test_input_substitution_and_test_leakage_are_rejected(self):
        row = self.row();row['messages'][1]['content']='{"request":"Bier"}'
        with self.assertRaisesRegex(ValueError,'request_changed'):
            data.validate_rows([row],Tokenizer(),len)
        row=self.row();row['split']='TEST'
        with self.assertRaisesRegex(ValueError,'test_in_training'):
            data.validate_rows([row],Tokenizer(),len)

    def test_duplicate_query_with_other_id_is_rejected(self):
        row=self.row();other=copy.deepcopy(row);other['id']='two'
        with self.assertRaisesRegex(ValueError,'duplicate_training'):
            data.validate_rows([row,other],Tokenizer(),len)


class RepairDataBoundaries(unittest.TestCase):
    def catalog(self):
        path=Path(__file__).with_name('nuknuk-dense-repair-cases.py')
        spec=importlib.util.spec_from_file_location('repair_cases',path)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        return module.repair_catalog()

    def previous(self):
        row=NativeSurfaceBoundaries().row()
        row['messages'][0]['content']='prefix\nNORMALIZATION_REFERENCE (nur Rechenhilfe, niemals Nutzerwunsch):\n{}\nsuffix'
        dev=copy.deepcopy(row);dev.update(id='dev',query='Tee',scenarioGroup='dev-group')
        dev['messages'][1]['content']='{"request":"Tee"}'
        return {'TRAIN':[row],'DEV':[dev]}

    def test_every_contrast_scenario_stays_in_one_split(self):
        rows=self.catalog();groups={}
        for row in rows:
            self.assertEqual(groups.setdefault(row['scenarioGroup'],row['split']),row['split'])
            data.validate_references(row['expected'])
        self.assertEqual(len(rows),336)
        self.assertEqual(len(groups),84)
        self.assertEqual(sum(r['split']=='TRAIN' for r in rows),224)

    def test_human_corrected_drinks_keep_scopes_and_do_not_invent_budget(self):
        rows=[r for r in self.catalog()if r['family']=='scoped-drinks']
        self.assertEqual(len(rows),12)
        for row in rows:
            facts=row['expected']['meaning']['facts']
            drinks=[f for f in facts if f['key']=='food.drink']
            self.assertEqual(len(drinks),2)
            for f in drinks:
                self.assertEqual(f['subjectIds'],['gb']if f['value']['text']=='beer'else['gn'])
            self.assertFalse(any(f['key'].startswith('budget.')for f in facts))

    def test_dessert_does_not_require_meal_unless_explicit(self):
        rows=[r for r in self.catalog()if r['family']=='dessert-meal']
        for row in rows:
            required=[f for f in row['expected']['meaning']['facts']
                      if f['key']=='food.meal'and f['modality']=='REQUIRED']
            self.assertEqual(bool(required),row['id'].endswith(('-1','-3')))

    def test_weather_and_comparison_negative_controls(self):
        rows=self.catalog()
        weather=next(r for r in rows if r['family']=='weather-branches')
        graph=weather['expected']['meaning']
        self.assertEqual(graph['logic']['children'][2]['conditionFactId'],graph['weatherConditions'][0]['id'])
        money=[r for r in rows if r['family']=='money-boundaries'and '-0-'in r['id']]
        self.assertEqual([r['expected']['meaning']['facts'][2]['value']['operator']for r in money],
                         ['LT','LTE','GT','GTE'])
        corrupted=copy.deepcopy(weather['expected']);corrupted['meaning']['weatherConditions']=[]
        with self.assertRaisesRegex(ValueError,'invalid_logic_reference'):
            data.validate_references(corrupted)

    def test_stale_errata_test_leakage_and_cross_split_groups_fail_closed(self):
        previous=self.previous();row=previous['TRAIN'][0]
        correction={'id':row['id'],'query':row['query'],'before':{'meaning':{'facts':[{}]}},
                    'correctedTarget':row['target']}
        with self.assertRaisesRegex(ValueError,'stale_correction'):
            data.repair_rows(previous,[],[correction],Tokenizer(),set())
        catalog=self.catalog()
        with self.assertRaisesRegex(ValueError,'retired_test_query'):
            data.repair_rows(previous,catalog,[],Tokenizer(),{catalog[0]['query'].casefold()})
        catalog[0]['split']='TEST'
        with self.assertRaisesRegex(ValueError,'test_leakage'):
            data.repair_rows(previous,catalog,[],Tokenizer(),set())
        previous['DEV'][0]['scenarioGroup']=row['scenarioGroup']
        with self.assertRaisesRegex(ValueError,'train_dev_overlap'):
            data.repair_rows(previous,[],[],Tokenizer(),set())

    def test_calendar_replacement_preserves_prompt_and_handles_local_date(self):
        template=self.previous()['TRAIN'][0]['messages'][0]['content']
        result=data.system_reference(template,{'now':'2026-12-31T23:30:00Z','timezone':'Europe/Zurich'})
        self.assertTrue(result.startswith('prefix\nNORMALIZATION_REFERENCE'))
        self.assertTrue(result.endswith('\nsuffix'))
        self.assertIn('"today":"2027-01-01"',result)
        self.assertIn('"tomorrow":"2027-01-02"',result)

    def test_corrected_rows_are_copied_and_retokenized(self):
        previous=self.previous();row=previous['TRAIN'][0]
        correction={'id':row['id'],'query':row['query'],'before':copy.deepcopy(row['target']),
                    'correctedTarget':{'meaning':{'entities':[],'facts':[]}}}
        result=data.repair_rows(previous,[],[correction],Tokenizer(),set())
        self.assertEqual(result['TRAIN'][0]['target'],correction['correctedTarget'])
        self.assertNotEqual(previous['TRAIN'][0]['target'],correction['correctedTarget'])
        self.assertEqual(result['TRAIN'][0]['targetIds'][-1],Tokenizer.eos_token_id)


class IntegratedRepairSemantics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path=Path(__file__).with_name('nuknuk-dense-repair-cases.py')
        spec=importlib.util.spec_from_file_location('integrated_cases',path)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        cls.catalog=module.integrated_repair_catalog()

    def case(self,family,variant=0):
        return copy.deepcopy(next(r for r in self.catalog if r['family']==family and r['id'].endswith(f'-0-{variant}')))

    def reject(self,row):
        with self.assertRaisesRegex(ValueError,'dense9b_semantic_'):
            data.validate_semantic_checks(row['expected'],row['semanticChecks'])

    def test_all_authored_contrasts_pass_and_scenarios_never_cross_splits(self):
        groups={}
        for row in self.catalog:
            self.assertEqual(groups.setdefault(row['scenarioGroup'],row['split']),row['split'])
            data.validate_semantic_checks(row['expected'],row['semanticChecks'])
        self.assertEqual(len(self.catalog),216);self.assertEqual(len(groups),54)
        self.assertEqual(sum(r['split']=='TRAIN'for r in self.catalog),144)

    def test_observed_lost_child_age_wrong_person_and_group_type_are_rejected(self):
        for corruption in ['missing','wrong_person','group']:
            row=self.case('composition-age');m=row['expected']['meaning']
            if corruption=='missing':m['facts']=[f for f in m['facts']if f['key']!='people.age']
            elif corruption=='wrong_person':next(f for f in m['facts']if f['key']=='people.age')['subjectIds']=['ga']
            else:next(e for e in m['entities']if e['id']=='p1')['kind']='GROUP'
            self.reject(row)

    def test_correct_subset_plus_extra_global_diet_is_still_rejected(self):
        row=self.case('counted-diet');m=row['expected']['meaning'];extra=copy.deepcopy(m['facts'][-1]);extra.update(id='f99',subjectIds=['g1']);m['facts'].append(extra);self.reject(row)

    def test_conflicting_count_and_missing_membership_are_rejected(self):
        row=self.case('counted-diet');m=row['expected']['meaning'];extra=copy.deepcopy(m['facts'][2]);extra['id']='f99';extra['value']['amount']=3;m['facts'].append(extra);self.reject(row)
        row=self.case('counted-diet');row['expected']['meaning']['entities'][1]['members']=[];self.reject(row)

    def test_after_to_at_or_before_and_wrong_tomorrow_are_rejected(self):
        for corruption in ['operator','direction','date']:
            row=self.case('calendar-clock');fs=row['expected']['meaning']['facts']
            if corruption=='operator':fs[-1]['value']['operator']='GTE'
            elif corruption=='direction':fs[-1]['key']='time.clock_end'
            else:fs[-2]['value']['date']='2027-02-04'
            self.reject(row)

    def test_booking_optional_and_takeaway_as_own_food_regressions_rejected(self):
        row=self.case('booking-ability');row['expected']['meaning']['facts'][-1]['modality']='NOT_REQUIRED';self.reject(row)
        row=self.case('format-own-food');f=row['expected']['meaning']['facts'][-1];f['key']='participation.permission';f['value']={'text':'own_food'};self.reject(row)

    def test_allowed_noise_and_own_food_cannot_gain_extra_requirements(self):
        row=self.case('noise-modality');m=row['expected']['meaning'];extra=copy.deepcopy(m['facts'][-1]);extra.update(id='f99',modality='PREFERRED',value={'text':'quiet'});m['facts'].append(extra);self.reject(row)
        row=self.case('format-own-food',2);m=row['expected']['meaning'];m['facts'].append({'id':'f99','key':'food.dish','value':{'text':'bread'},'modality':'REQUIRED','basis':'EXPLICIT','subjectIds':['a1']});self.reject(row)

    def test_weather_cannot_require_both_areas_or_drop_common_coffee(self):
        row=self.case('weather-area');m=row['expected']['meaning'];m['logic']={'kind':'ALL','children':[{'kind':'FACT','factId':f['id']}for f in m['facts']]};self.reject(row)
        row=self.case('weather-area');row['expected']['meaning']['logic']['children'].pop(0);self.reject(row)

    def test_existing_input_not_mutated_and_semantic_checks_cannot_disappear(self):
        previous=RepairDataBoundaries().previous();snapshot=copy.deepcopy(previous)
        result=data.repair_rows(previous,self.catalog,[],Tokenizer(),set())
        self.assertEqual(previous,snapshot);self.assertEqual(result['TRAIN'][0]['target'],snapshot['TRAIN'][0]['target'])
        self.assertTrue(result['TRAIN'][1]['semanticChecks'])
        broken=copy.deepcopy(self.catalog);del broken[0]['semanticChecks']
        with self.assertRaisesRegex(ValueError,'missing_integrated_semantic_checks'):
            data.repair_rows(previous,broken,[],Tokenizer(),set())


if __name__=='__main__': unittest.main()
