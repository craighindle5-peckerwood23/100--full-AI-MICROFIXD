export type PlannerWorkerPhase = 'not_started'|'idle'|'busy'|'stopped';

interface WorkerState {
  phase: PlannerWorkerPhase;
  startedAt: string | null;
  lastTickStartedAt: string | null;
  lastTickCompletedAt: string | null;
  lastMissionCompletedAt: string | null;
  lastErrorAt: string | null;
  lastErrorCode: string | null;
  activeMissionId: string | null;
  ticks: number;
  missionsProcessed: number;
  consecutiveErrors: number;
}

const state: WorkerState = {
  phase:'not_started',startedAt:null,lastTickStartedAt:null,lastTickCompletedAt:null,
  lastMissionCompletedAt:null,lastErrorAt:null,lastErrorCode:null,activeMissionId:null,
  ticks:0,missionsProcessed:0,consecutiveErrors:0,
};

let tickHadError=false;

const now=()=>new Date().toISOString();
const errorCode=(error:unknown)=>String((error as any)?.code ?? (error instanceof Error?error.message:'WORKER_ERROR'))
  .replace(/[^A-Za-z0-9_:-]/g,'_').slice(0,120) || 'WORKER_ERROR';

export function plannerWorkerStarted(){state.phase='idle';state.startedAt??=now();tickHadError=false;}
export function plannerWorkerTickStarted(){
  if(state.phase!=='idle')return;
  tickHadError=false;state.phase='busy';state.lastTickStartedAt=now();state.ticks++;
}
export function plannerWorkerMissionStarted(missionId:string){if(state.phase==='busy')state.activeMissionId=missionId;}
export function plannerWorkerMissionCompleted(){
  if(state.phase!=='busy')return;
  state.missionsProcessed++;state.lastMissionCompletedAt=now();state.activeMissionId=null;
}
export function plannerWorkerTickCompleted(){
  if(state.phase!=='busy')return;
  state.phase='idle';state.lastTickCompletedAt=now();state.activeMissionId=null;
  if(!tickHadError)state.consecutiveErrors=0;
}
export function plannerWorkerError(error:unknown){
  if(state.phase==='stopped')return;
  tickHadError=true;state.lastErrorAt=now();state.lastErrorCode=errorCode(error);state.consecutiveErrors++;
}
export function plannerWorkerStopped(){state.phase='stopped';state.activeMissionId=null;}

export function getPlannerWorkerStatus(at=Date.now()){
  const tickStarted=state.lastTickStartedAt?Date.parse(state.lastTickStartedAt):0;
  const busyForMs=state.phase==='busy'&&state.lastTickStartedAt!==null?Math.max(0,at-tickStarted):0;
  // A normal mission can legitimately run for tens of seconds. Five minutes indicates a stuck worker.
  const stale=state.phase==='busy'&&busyForMs>300_000;
  return {...state,busyForMs,stale,healthy:(state.phase==='idle'||state.phase==='busy')&&!stale&&state.consecutiveErrors<5};
}
