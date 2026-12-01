"""CPU-only restoration tests. Never accesses launchd or a real model."""
import importlib.util
import io
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
import urllib.error

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('mac_test', HERE / 'nuknuk-temporal-mac-test.py')
mac = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mac)
http_spec=importlib.util.spec_from_file_location('native_http',HERE/'nuknuk-temporal-http-evaluate.py')
http=importlib.util.module_from_spec(http_spec);http_spec.loader.exec_module(http)


class NativeIdentityTests(unittest.TestCase):
    def test_request_alias_and_adapter_mismatch_fail_before_any_inference(self):
        with TemporaryDirectory()as folder:
            root=Path(folder);alias='nuknuk-9b-compare100-r13'
            (root/'r13-requests.json').write_text(json.dumps([{'id':'one','body':{'model':'wrong'}}]))
            with patch.object(http.urllib.request,'urlopen',return_value=io.BytesIO(json.dumps({'model':alias,'adapterSha256':'expected'}).encode()))as call:
                with self.assertRaisesRegex(ValueError,'request_alias_changed'):http.evaluate(root,'r13',model_alias=alias,expected_adapter='expected')
                self.assertEqual(call.call_count,1)
            (root/'r13-requests.json').write_text(json.dumps([{'id':'one','body':{'model':alias}}]))
            with patch.object(http.urllib.request,'urlopen',return_value=io.BytesIO(json.dumps({'model':alias,'adapterSha256':'wrong'}).encode()))as call:
                with self.assertRaisesRegex(ValueError,'wrong_adapter'):http.evaluate(root,'r13',model_alias=alias,expected_adapter='expected')
                self.assertEqual(call.call_count,1)
            self.assertFalse((root/'r13-responses.jsonl').exists())


class RestorationTests(unittest.TestCase):
    def test_fresh100_requires_its_exact_new_window_and_blocks(self):
        plan={'kind':'R13_AUTHORIZED_FRESH100_COMPARISON','maxOutageSeconds':3300,'evaluationBudgetSeconds':3000,'independentRestoreAtSeconds':3060,'blocks':[{'kind':'r10','count':100,'modelAlias':'nuknuk-9b-compare100-r10'},{'kind':'r13','count':100,'modelAlias':'nuknuk-9b-compare100-r13'}],'boundFiles':{'frozen':'same'},'devPrerequisiteWaivedForComparisonOnly':True,'productionActivation':False}
        with patch.object(mac,'sha',return_value='same'):
            mac.validate_pause_budget(plan)
            for key,value in [('maxOutageSeconds',3301),('evaluationBudgetSeconds',3061),('independentRestoreAtSeconds',3200),('productionActivation',True),('devPrerequisiteWaivedForComparisonOnly',False),('blocks',list(reversed(plan['blocks'])))]:
                with self.assertRaisesRegex(ValueError,'unapproved_fresh100'):mac.validate_pause_budget({**plan,key:value})
            changed=json.loads(json.dumps(plan));changed['blocks'][0]['count']=101
            with self.assertRaisesRegex(ValueError,'unapproved_fresh100'):mac.validate_pause_budget(changed)
        with patch.object(mac,'sha',return_value='changed'):
            with self.assertRaisesRegex(ValueError,'frozen_input_changed'):mac.validate_pause_budget(plan)

    def test_prior_r13_approval_does_not_authorize_fresh100(self):
        with TemporaryDirectory()as folder:
            root=Path(folder);authority=root/'authorization.json';mac.write(authority,{'macTestWindows':{'count':1,'maximumSecondsEach':3900,'maximumRequestsEach':292,'allowedKinds':['r13']}})
            with patch.object(mac,'health')as health:
                with self.assertRaisesRegex(ValueError,'fresh100_explicit_authorization'):mac.prepare_fresh_comparison(root/'new',root,authority,root,root)
                health.assert_not_called()

    def test_fresh100_foreign_supervisor_is_not_signalled(self):
        with TemporaryDirectory()as folder:
            root=Path(folder);(root/'candidate.pid').write_text('123');mac.write(root/'plan.json',{'kind':'R13_AUTHORIZED_FRESH100_COMPARISON'})
            with patch.object(mac.subprocess,'run',return_value=Mock(stdout='unrelated process')),patch.object(mac.os,'kill')as kill:
                mac.stop_candidate(root);kill.assert_not_called()

    def test_fresh100_changed_runtime_path_fails_before_service_pause(self):
        with TemporaryDirectory()as folder:
            root=Path(folder)
            with patch.object(mac.subprocess,'run')as launch:
                with self.assertRaisesRegex(ValueError,'fresh100_runtime_path'):mac.run_fresh_comparison(root,{'blocks':[{'kind':'r10','runtimeRoot':'/unrelated'}]})
                launch.assert_not_called()

    def test_fresh100_baseline_failure_restores_without_loading_r13(self):
        with TemporaryDirectory()as folder:
            root=Path(folder);(root/'r10').mkdir();block={'kind':'r10','runtimeRoot':str(root/'r10'),'root':str(root),'modelAlias':'nuknuk-9b-compare100-r10','adapterSha256':mac.R10}
            plan={'blocks':[block,{'kind':'r13','runtimeRoot':str(root/'r13')}],'independentRestoreAtSeconds':3060,'maxOutageSeconds':3300,'evaluationBudgetSeconds':3000}
            process=Mock(pid=123,poll=Mock(return_value=None))
            failure=subprocess.CalledProcessError(1,'benchmark')
            with patch.object(mac,'health',side_effect=[{'model':'nuknuk-9b-r10','adapterSha256':mac.R10},{'model':block['modelAlias'],'adapterSha256':mac.R10}]),patch.object(mac,'original_released',return_value=True),patch.object(mac.subprocess,'Popen',return_value=process)as popen,patch.object(mac.subprocess,'run',side_effect=[Mock(returncode=0),failure]),patch.object(mac.signal,'signal'),patch.object(mac,'restore')as restore:
                with self.assertRaises(subprocess.CalledProcessError):mac.run_fresh_comparison(root,plan)
                restore.assert_called_once_with(root)
                self.assertEqual(popen.call_count,3)
                self.assertFalse(any(str(root/'r13')in str(call)for call in popen.call_args_list))

    def test_dead_http_endpoint_does_not_mean_original_guard_released(self):
        commands = str(mac.LIVE / 'runtime/nuknuk-resource-guard.py')
        with patch.object(mac, 'health', return_value=None), patch.object(mac.subprocess, 'run', return_value=Mock(stdout=commands)):
            self.assertFalse(mac.original_released())
        with patch.object(mac, 'health', return_value=None), patch.object(mac.subprocess, 'run', return_value=Mock(stdout='unrelated application')):
            self.assertTrue(mac.original_released())

    def test_foreign_pid_is_never_signalled(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'candidate.pid').write_text('123')
            with patch.object(mac.subprocess, 'run', return_value=Mock(stdout='unrelated application')), patch.object(mac.os, 'kill') as kill:
                mac.stop_candidate(root)
                kill.assert_not_called()

    def test_dead_parent_triggers_independent_restoration(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            mac.write(root / 'timing.json', {'parentPid': 123, 'watchdogRestoreAt': 200})
            with patch.object(mac.time, 'time', return_value=100), patch.object(mac.subprocess, 'run', return_value=Mock(stdout='')), patch.object(mac, 'restore') as restore:
                mac.watch(root)
                restore.assert_called_once_with(root)

    def test_expired_deadline_triggers_independent_restoration(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            mac.write(root / 'timing.json', {'parentPid': 123, 'watchdogRestoreAt': 99})
            with patch.object(mac.time, 'time', return_value=100), patch.object(mac, 'restore') as restore:
                mac.watch(root)
                restore.assert_called_once_with(root)

    def test_wrong_model_cannot_be_reported_as_restored(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            plist = root / 'original.plist'
            plist.write_text('original')
            mac.write(root / 'plan.json', {'originalPlistSha256': mac.sha(plist)})
            denied = urllib.error.HTTPError('local', 401, 'unauthorized', {}, None)
            with patch.object(mac, 'PLIST', plist), patch.object(mac, 'stop_candidate'), patch.object(mac, 'health', return_value={'model': 'nuknuk-9b-r11', 'adapterSha256': 'candidate'}), patch.object(mac.subprocess, 'run', return_value=Mock(returncode=0)), patch.object(mac.urllib.request, 'urlopen', side_effect=denied), patch.object(mac.time, 'sleep'), patch.object(mac.time, 'monotonic', side_effect=[0, 0, 161]):
                with self.assertRaisesRegex(RuntimeError, 'restoration_not_confirmed'):
                    mac.restore(root)
            self.assertFalse((root / 'restored.json').exists())

    def test_only_healthy_original_with_authenticated_gateway_is_restored(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            plist = root / 'original.plist'
            plist.write_text('original')
            mac.write(root / 'plan.json', {'originalPlistSha256': mac.sha(plist)})
            denied = urllib.error.HTTPError('local', 401, 'unauthorized', {}, None)
            with patch.object(mac, 'PLIST', plist), patch.object(mac, 'stop_candidate'), patch.object(mac, 'health', return_value={'model': 'nuknuk-9b-r10', 'adapterSha256': mac.R10}), patch.object(mac.subprocess, 'run', return_value=Mock(returncode=0)), patch.object(mac.urllib.request, 'urlopen', side_effect=denied):
                mac.restore(root)
            self.assertEqual(mac.read(root / 'restored.json')['status'], 'HEALTHY_R10_RESTORED')

    def test_bootout_failure_still_runs_restoration(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            plan = {key: 'same' for key in ['originalPlistSha256', 'configSha256', 'requestsSha256', 'casesSha256', 'runtimeHttpSha256', 'sourceGuardSha256']}
            plan.update(evaluation=folder, maxOutageSeconds=2400, evaluationBudgetSeconds=2100, independentRestoreAtSeconds=2160)
            mac.write(root / 'plan.json', plan)
            failure = subprocess.CalledProcessError(1, 'bootout')
            with patch.object(mac, 'sha', return_value='same'), patch.object(mac, 'health', return_value={'adapterSha256': mac.R10}), patch.object(mac.subprocess, 'Popen', return_value=Mock(pid=456)), patch.object(mac.subprocess, 'run', side_effect=failure), patch.object(mac.signal, 'signal'), patch.object(mac, 'restore') as restore:
                with self.assertRaises(subprocess.CalledProcessError):
                    mac.run(root)
                restore.assert_called_once_with(root)

    def test_extended_budget_is_rejected_before_stopping_live_service(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            mac.write(root / 'plan.json', {'evaluation': folder, 'maxOutageSeconds': 3000, 'evaluationBudgetSeconds': 2100, 'independentRestoreAtSeconds': 2160})
            with patch.object(mac.subprocess, 'run') as launch:
                with self.assertRaisesRegex(ValueError, 'unapproved_mac_outage_budget'):
                    mac.run(root)
                launch.assert_not_called()

    def test_r12_window_requires_exact_bounds_and_unchanged_inputs(self):
        plan={'kind':'R12_AUTHORIZED_MATCHED_MAC_TEST','testKind':'r10','maxOutageSeconds':3600,'evaluationBudgetSeconds':3300,'independentRestoreAtSeconds':3360,'blocks':[{'count':128},{'count':164}],'boundFiles':{'frozen':'same'}}
        with patch.object(mac,'sha',return_value='same'):
            mac.validate_pause_budget(plan)
            for key,value in [('maxOutageSeconds',3601),('evaluationBudgetSeconds',3361),('independentRestoreAtSeconds',3500),('blocks',[{'count':293}])]:
                with self.assertRaisesRegex(ValueError,'unapproved_mac_outage_budget'):mac.validate_pause_budget({**plan,key:value})
        with patch.object(mac,'sha',return_value='changed'):
            with self.assertRaisesRegex(ValueError,'frozen_input_changed'):mac.validate_pause_budget(plan)

    def test_r13_needs_a_new_window_instead_of_reusing_r12_approval(self):
        with TemporaryDirectory() as folder:
            base=Path(folder);authority=base/'authorization.json';common={'maximumSecondsEach':3900,'maximumRequestsEach':292}
            mac.write(authority,{'macTestWindows':{**common,'count':2}})
            with patch.object(mac,'health')as health:
                with self.assertRaisesRegex(ValueError,'fresh_repair_window'):mac.prepare_repair(base/'new',base,base,'r13',authority)
                health.assert_not_called()
            mac.write(authority,{'macTestWindows':{**common,'count':1,'allowedKinds':['r13']}})
            with patch.object(mac,'health',return_value=None):
                with self.assertRaisesRegex(ValueError,'original_r10_not_ready'):mac.prepare_repair(base/'new',base,base,'r13',authority)
        plan={'kind':'R12_AUTHORIZED_MATCHED_MAC_TEST','testKind':'r13','maxOutageSeconds':3900,'evaluationBudgetSeconds':3600,'independentRestoreAtSeconds':3660,'blocks':[{'count':128},{'count':164}],'boundFiles':{'frozen':'same'}}
        with patch.object(mac,'sha',return_value='same'):
            mac.validate_pause_budget(plan)
            with self.assertRaisesRegex(ValueError,'unapproved_mac_outage_budget'):mac.validate_pause_budget({**plan,'maxOutageSeconds':3901})

    def test_changed_original_plist_prevents_silent_bootstrap(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            plist = root / 'original.plist'
            plist.write_text('changed')
            mac.write(root / 'plan.json', {'originalPlistSha256': 'different'})
            with patch.object(mac, 'PLIST', plist), patch.object(mac, 'stop_candidate'), patch.object(mac.subprocess, 'run') as launch:
                with self.assertRaisesRegex(ValueError, 'launchagent_changed'):
                    mac.restore(root)
                launch.assert_not_called()


if __name__ == '__main__':
    unittest.main()
