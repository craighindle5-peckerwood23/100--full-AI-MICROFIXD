import test from 'node:test';
import assert from 'node:assert/strict';
let serial=0;
const fresh=()=>import(`../server/planner/workerRuntime.ts?case=${++serial}`);
test('worker not started is not healthy',async()=>{
 const w=await fresh();assert.equal(w.getPlannerWorkerStatus().healthy,false);
});
test('failed ticks do not erase repeated errors',async()=>{
 const w=await fresh();w.plannerWorkerStarted();
 for(let i=0;i<5;i++){w.plannerWorkerTickStarted();w.plannerWorkerError({code:'STORAGE_UNAVAILABLE'});w.plannerWorkerTickCompleted();}
 assert.equal(w.getPlannerWorkerStatus().consecutiveErrors,5);assert.equal(w.getPlannerWorkerStatus().healthy,false);
});
test('success later in a failed tick does not erase error history',async()=>{
 const w=await fresh();w.plannerWorkerStarted();w.plannerWorkerTickStarted();w.plannerWorkerError({code:'REPAIR_UNAVAILABLE'});w.plannerWorkerMissionStarted('fixture');w.plannerWorkerMissionCompleted();w.plannerWorkerTickCompleted();
 assert.equal(w.getPlannerWorkerStatus().consecutiveErrors,1);
 w.plannerWorkerTickStarted();w.plannerWorkerTickCompleted();assert.equal(w.getPlannerWorkerStatus().consecutiveErrors,0);
});
test('stopped worker cannot be resurrected by in-flight completion',async()=>{
 const w=await fresh();w.plannerWorkerStarted();w.plannerWorkerTickStarted();w.plannerWorkerStopped();w.plannerWorkerTickCompleted();assert.equal(w.getPlannerWorkerStatus().phase,'stopped');assert.equal(w.getPlannerWorkerStatus().healthy,false);
});
test('busy timestamp survives same-millisecond tick rollover',async(t)=>{
 t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,10,30)});
 const w=await fresh();w.plannerWorkerStarted();w.plannerWorkerTickStarted();w.plannerWorkerTickCompleted();w.plannerWorkerTickStarted();const s=w.getPlannerWorkerStatus(Date.now()+301000);assert.equal(s.stale,true);
});
