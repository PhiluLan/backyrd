"""CPU-only restoration tests. Never accesses launchd or a real model."""
import importlib.util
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


class RestorationTests(unittest.TestCase):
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
