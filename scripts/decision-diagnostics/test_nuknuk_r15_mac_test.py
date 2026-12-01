"""R15 requires a new bounded pause and restores the actual live R13, not R10."""
import importlib.util,json,unittest,io
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock,patch
import urllib.error
s=importlib.util.spec_from_file_location('r15_mac',Path(__file__).with_name('nuknuk-temporal-mac-test.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
def plan():return{'kind':'R15_AUTHORIZED_SWISS_COMPARISON','originalModelAlias':'nuknuk-9b-r13','originalAdapterSha256':m.R13_ADAPTER,'originalPlistSha256':'same','maxOutageSeconds':3000,'evaluationBudgetSeconds':2700,'independentRestoreAtSeconds':2760,'executionAuthorized':True,'productionActivation':False,'blocks':[{'kind':k,'count':116,'modelAlias':'nuknuk-9b-swiss-compare-'+k}for k in('r14','r15')],'boundFiles':{'fixture':'same'}}
class SwissMacGuards(unittest.TestCase):
 def test_scope_and_identity_are_exact(self):
  p=plan()
  with patch.object(m,'sha',return_value='same'):
   m.validate_pause_budget(p)
   for k,v in [('executionAuthorized',False),('productionActivation',True),('maxOutageSeconds',3001),('evaluationBudgetSeconds',2900),('independentRestoreAtSeconds',2990),('originalModelAlias','nuknuk-9b-r10'),('originalAdapterSha256',m.R10),('blocks',list(reversed(p['blocks'])))]:
    with self.assertRaisesRegex(ValueError,'unapproved_swiss'):m.validate_pause_budget({**p,k:v})
  with patch.object(m,'sha',return_value='changed'):
   with self.assertRaisesRegex(ValueError,'frozen_input_changed'):m.validate_pause_budget(p)
 def test_old_or_unapproved_windows_do_not_authorize_service_pause(self):
  with TemporaryDirectory()as folder:
   r=Path(folder);a=r/'authorization.json'
   for authority in [{'purpose':'FRESH100_PRODUCT_COMPARISON','executionAuthorized':True},{'purpose':'R14_SWISS_MATCHED_COMPARISON','executionAuthorized':True,'macTestWindows':{'count':1,'maximumSecondsEach':3000,'maximumRequestsEach':234,'allowedKinds':['r13','r14']}}]:
    m.write(a,authority)
    with patch.object(m,'health')as health:
     with self.assertRaisesRegex(ValueError,'explicit_new_window'):m.prepare_swiss_comparison(r/'new',r,a,r,r,r,parent_checkpoint=r/'parent')
     health.assert_not_called()
 def test_restoration_accepts_actual_original_r13_and_rejects_r10(self):
  with TemporaryDirectory()as folder:
   r=Path(folder);m.write(r/'plan.json',plan())
   denied=urllib.error.HTTPError('synthetic',401,'denied',{},None)
   with patch.object(m,'stop_candidate'),patch.object(m,'sha',return_value='same'),patch.object(m.subprocess,'run',return_value=Mock(returncode=0)),patch.object(m.urllib.request,'urlopen',side_effect=denied),patch.object(m,'health',return_value={'model':'nuknuk-9b-r13','adapterSha256':m.R13_ADAPTER}):m.restore(r)
   self.assertEqual(m.read(r/'restored.json')['status'],'HEALTHY_R13_RESTORED')
   with patch.object(m,'stop_candidate'),patch.object(m,'sha',return_value='same'),patch.object(m.subprocess,'run',return_value=Mock(returncode=0)),patch.object(m.urllib.request,'urlopen',side_effect=denied),patch.object(m,'health',return_value={'model':'nuknuk-9b-r10','adapterSha256':m.R10}),patch.object(m.time,'monotonic',side_effect=[0,0,200]),patch.object(m.time,'sleep'):
    with self.assertRaisesRegex(RuntimeError,'r13_restoration_not_confirmed'):m.restore(r)
 def test_foreign_process_is_never_killed(self):
  with TemporaryDirectory()as folder:
   r=Path(folder);m.write(r/'plan.json',plan());(r/'candidate.pid').write_text('123')
   with patch.object(m.subprocess,'run',return_value=Mock(stdout='unrelated application')),patch.object(m.os,'kill')as kill:m.stop_candidate(r);kill.assert_not_called()
if __name__=='__main__':unittest.main()
