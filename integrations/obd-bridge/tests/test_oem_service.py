import sys, unittest
from pathlib import Path
from dataclasses import replace
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from oem_service import Bench, BenchSession, MODULES, route

class TestService(unittest.TestCase):
    def setUp(self):
        self.b=Bench('ECM')
        self.s=BenchSession(self.b)
        self.job=self.s.propose()
        self.answer='APPROVE '+self.job.request_id

    def test_all_modules_and_no_replay(self):
        for m in MODULES:
            b=Bench(m)
            s=BenchSession(b)
            j=s.propose()
            receipt=s.approve(j,'APPROVE '+j.request_id)
            self.assertEqual(receipt.after.calibration,'SIM-B')
            self.assertFalse(receipt.hardware_verified)
            self.assertEqual(receipt.outcome,'simulated_readback_matched')
            with self.assertRaises(PermissionError): s.approve(j,'APPROVE '+j.request_id)
            self.assertEqual(b.writes,1)

    def test_target_and_approval(self):
        with self.assertRaises(PermissionError): self.s.approve(replace(self.job,target='other'),self.answer)
        with self.assertRaises(PermissionError): self.s.approve(self.s.propose(),'yes')
        self.assertEqual(self.b.writes,0)

    def test_expiry(self):
        with patch('oem_service.time.monotonic',return_value=self.job.deadline):
            with self.assertRaises(PermissionError): self.s.approve(self.job,self.answer)

    def test_preconditions(self):
        for flag in ['stationary','power_ready','recovery_ready','link_ready']:
            b=Bench('PCM')
            s=BenchSession(b)
            j=s.propose()
            setattr(b,flag,False)
            with self.assertRaises((PermissionError,ConnectionError)):s.approve(j,'APPROVE '+j.request_id)
            self.assertEqual(b.writes,0)

    def test_identification_changed(self):
        self.b.identity=replace(self.job.before,adapter='other')
        with self.assertRaises(PermissionError): self.s.approve(self.job,self.answer)
        self.assertEqual(self.b.writes,0)

    def test_interrupted_no_retry(self):
        with patch.object(self.b,'apply_oem_update',side_effect=ConnectionError):
            with self.assertRaisesRegex(RuntimeError,'Recovery'): self.s.approve(self.job,self.answer)
        with self.assertRaises(PermissionError): self.s.propose()

    def test_mismatch(self):
        with patch.object(self.b,'apply_oem_update',return_value=None):
            self.assertEqual(self.s.approve(self.job,self.answer).outcome,'recovery_required')
        self.assertTrue(self.s.locked)

    def test_live_transport_denied(self):
        with self.assertRaises(PermissionError): BenchSession(object())
        self.assertIn('Excluded',route(2006,'BCM'))
        self.assertIn('Check',route(2006,'TCM'))

    def test_calibration_identity_read(self):
        from oem_service import read_calibrations
        from elm327 import require_read
        from unittest.mock import Mock
        b=Mock()
        def replies(q):
            require_read(q)
            data='490401'+b'ABC123'.ljust(16,b'\0').hex() if q=='0904' else '49060112345678'
            return [dict(ecu='7E8',payload=data)]
        b.query.side_effect=replies
        self.assertEqual(read_calibrations(b),[dict(address='7E8',cal_ids=['ABC123'],cvns=['12345678'])])
        self.assertEqual([c.args for c in b.query.call_args_list],[('0904',),('0906',)])

    def test_distinct_controllers_never_correlated(self):
        from oem_service import read_calibrations
        from unittest.mock import Mock
        b=Mock()
        b.query.side_effect=[[dict(ecu='7E8',payload='490401'+'41'*16)],[dict(ecu='7E9',payload='49060100000000')]]
        rows=read_calibrations(b)
        self.assertIsNone(rows[0]['cvns'])
        self.assertIsNone(rows[1]['cal_ids'])
        b.query.side_effect=[[dict(ecu='7E8',payload='490402'+'41'*16)]]
        with self.assertRaises(ValueError):read_calibrations(b)
