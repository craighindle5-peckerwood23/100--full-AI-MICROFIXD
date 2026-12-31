"""Powerband OEM service contract. Real vehicle transports are deliberately unregistered."""
from dataclasses import dataclass, asdict
from typing import Protocol, Literal
import argparse
import json
import secrets
import time

Module = Literal['ECM', 'PCM', 'TCM', 'BCM']
MODULES = ('ECM','PCM','TCM','BCM')

@dataclass(frozen=True)
class Identity:
    vin: str
    module: Module
    part: str
    calibration: str
    adapter: str
    protocol: str
    session: str

@dataclass(frozen=True)
class Job:
    before: Identity
    target: str
    procedure: str
    request_id: str
    deadline: float

@dataclass(frozen=True)
class Receipt:
    job: Job
    after: Identity
    outcome: Literal['simulated_readback_matched','recovery_required']
    hardware_verified: bool = False

class ServiceProvider(Protocol):
    def read_identity(self) -> Identity: ...
    def apply_oem_update(self, job: Job) -> None: ...

class Bench:
    """One virtual controller, no network, serial, CAN, DLL or firmware input."""
    def __init__(self, module: Module):
        if module not in MODULES:
            raise ValueError('Unsupported module')
        self.identity = Identity('SIMULATOR',module,'SIM-'+module,'SIM-A','SIM-VCI','virtual',secrets.token_hex(12))
        self.power_ready = self.stationary = self.recovery_ready = self.link_ready = True
        self.writes = 0

    def read_identity(self):
        if not self.link_ready:
            raise ConnectionError('Link lost')
        return self.identity

    def apply_oem_update(self, job: Job):
        if job.before != self.identity or job.target != 'SIM-B' or job.procedure != 'SIM-ONLY':
            raise PermissionError('No matching simulation')
        self.writes += 1
        self.identity = Identity(**{**asdict(self.identity),'calibration':job.target})

class BenchSession:
    def __init__(self, bench: Bench):
        if type(bench) is not Bench:
            raise PermissionError('No live provider registered')
        self.provider = bench
        self.pending = None
        self.locked = False

    def propose(self):
        before=self.provider.read_identity()
        if self.locked or before.vin!='SIMULATOR' or before.calibration!='SIM-A':
            raise PermissionError('No eligible update')
        self.pending=Job(before,'SIM-B','SIM-ONLY',secrets.token_hex(12),time.monotonic()+60)
        return self.pending

    def approve(self, job: Job, confirmation: str):
        expected,self.pending=self.pending,None
        if not expected or job!=expected or self.locked or time.monotonic()>=expected.deadline:
            raise PermissionError('Invalid, expired or reused request')
        p=self.provider
        if confirmation!='APPROVE '+job.request_id or p.read_identity()!=job.before:
            raise PermissionError('Approval or module identity mismatch')
        if not all(x is True for x in (p.stationary,p.power_ready,p.recovery_ready,p.link_ready)):
            raise PermissionError('Preflight incomplete')
        self.locked=True
        try:
            p.apply_oem_update(job)
            after=p.read_identity()
        except Exception as exc:
            raise RuntimeError('Outcome unknown. Recovery required. Do not retry.') from exc
        matched=asdict(after)=={**asdict(job.before),'calibration':job.target}
        return Receipt(job,after,'simulated_readback_matched' if matched else 'recovery_required')

def route(year: int, module: Module):
    # Only the Chrysler legacy J2534 planning path is classified. This is not a coverage claim.
    if module not in MODULES or not 1995<=year<=2009:
        return 'No matching profile'
    if module=='BCM':
        return 'Excluded from the legacy Chrysler emissions flash path'
    return 'Check Chrysler flash availability by year, model, engine and current module part number'

def read_calibrations(adapter):
    """Accept one complete ISO15765 response per address and PID. Never infer module type."""
    rows = {}
    for query, width, field in [('0904',16,'cal_ids'),('0906',4,'cvns')]:
        for item in adapter.query(query):
            ecu = item['ecu']
            address = int(ecu,16)
            if not (0x7E8 <= address <= 0x7EF or address >> 8 == 0x18DAF1):
                continue
            row = rows.setdefault(ecu,{'address':ecu,'cal_ids':None,'cvns':None})
            payload = bytes.fromhex(item['payload'])
            if row[field] is not None or len(payload)<3 or payload[:2]!=bytes.fromhex('49'+query[2:]):
                raise ValueError('Ambiguous calibration response')
            count = payload[2]
            if not 1<=count<=32 or len(payload)!=3+count*width:
                raise ValueError('Incomplete calibration response')
            values=[payload[i:i+width] for i in range(3,len(payload),width)]
            if field=='cal_ids':
                ids=[x.strip(b'\x00 ').decode('ascii') for x in values]
                if not all(v and v.isprintable() for v in ids):
                    raise ValueError('Invalid calibration ID')
                row[field]=ids
            else:
                row[field]=[v.hex().upper() for v in values]
    for row in rows.values():
        if row['cal_ids'] and row['cvns'] and len(row['cal_ids'])!=len(row['cvns']):
            raise ValueError('Calibration counts differ')
    return list(rows.values())

def main():
    parser=argparse.ArgumentParser(description='Powerband local OEM service lab')
    sub=parser.add_mutually_exclusive_group(required=True)
    sub.add_argument('--read-calibrations',metavar='INSTALLED_DLL',help='J2534 CAN read of calibration identifiers only')
    sub.add_argument('--simulate',choices=MODULES)
    sub.add_argument('--chrysler-check',choices=MODULES)
    parser.add_argument('--year',type=int,default=2006)
    args=parser.parse_args()
    if args.read_calibrations:
        from j2534 import installed_devices, J2534
        from pathlib import Path
        path=Path(args.read_calibrations).resolve(strict=True)
        if path not in [Path(d['dll']).resolve() for d in installed_devices()]:
            parser.error('Choose an installed manufacturer J2534 driver')
        adapter=J2534(str(path))
        try:
            adapter.open()
            rows=read_calibrations(adapter)
            print(json.dumps(dict(protocol=adapter.protocol,responders=rows,live_write=False),indent=2))
            return 0 if rows else 2
        finally:
            adapter.close()
    if args.chrysler_check:
        from j2534 import installed_devices
        print(json.dumps(dict(route=route(args.year,args.chrysler_check),driver_count=len(installed_devices()),
                              hardware_verified=False,live_write=False),indent=2))
        return
    session=BenchSession(Bench(args.simulate))
    job=session.propose()
    print(json.dumps(asdict(job),indent=2))
    answer=input('Virtual module only. Type APPROVE '+job.request_id+' to simulate: ')
    print(json.dumps(asdict(session.approve(job,answer)),indent=2))

if __name__=='__main__':
    raise SystemExit(main())
