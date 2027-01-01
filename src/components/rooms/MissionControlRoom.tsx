import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  Plus, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  ChevronRight, 
  Activity, 
  Layers, 
  Terminal
} from 'lucide-react';
import { Mission, MissionNode } from '../../types';
import { api } from '../../lib/serverApi';
import type { Mission as DurableMission, Task, Artifact } from '../../../server/planner/executionSpine';
import { sound } from '../../utils/audio';

export default function MissionControlRoom({ initialMissionId = '' }: { initialMissionId?: string }) {
  const [missions,setMissions]=useState<Mission[]>([]);
  const [selectedMissionId,setSelectedMissionId]=useState(initialMissionId);
  const [showNewModal,setShowNewModal]=useState(false);
  const [newTitle,setNewTitle]=useState('');
  const [newObjective,setNewObjective]=useState('');
  const [error,setError]=useState('');
  const [catalog,setCatalog]=useState<{name:string}[]>([]);
  useEffect(()=>{let stopped=false;void api<{tools:{name:string}[]}>('GET','/planner/tools').then(r=>{if(!stopped){setCatalog(r.tools);setAllowedTools(r.tools.map(t=>t.name));}}).catch(e=>{if(!stopped)setError(String(e));});return()=>{stopped=true;};},[]);
  const [allowedTools,setAllowedTools]=useState<string[]>([]);
  const [browserOrigins,setBrowserOrigins]=useState('');
  const [tokenBudget,setTokenBudget]=useState(32000);
  const [reservedTokens,setReservedTokens]=useState(0);
  const [approvals,setApprovals]=useState<any[]>([]);
  const [toolRuns,setToolRuns]=useState<any[]>([]);
  const [planningStop,setPlanningStop]=useState<{missionId:string;code:string;reasons:string[]}|null>(null);
  const [completionReview,setCompletionReview]=useState<{status:string;reason:string}|null>(null);
  const [reconciliation,setReconciliation]=useState('');
  const [submitting,setSubmitting]=useState(false);
  const [checkKeys,setCheckKeys]=useState<Record<string,string>>({});
  const [fileCheck,setFileCheck]=useState<{artifact:Artifact;uuid:string;sha256:string;sandbox:string}|null>(null);
  const [checkEvidence,setCheckEvidence]=useState<Artifact|null>(null);
  const [checkError,setCheckError]=useState('');
  const [submissionKey,setSubmissionKey]=useState<string|null>(null);
  const mapMission=(m:DurableMission):Mission=>({id:m.mission_id,codeName:m.mission_id,title:m.objective.slice(0,80),objective:m.objective,status:m.status==='succeeded'?'completed':m.status==='waiting'?'paused':m.status as Mission['status'],progress:m.status==='succeeded'?100:0,priority:'HIGH',assignedSquad:[],nodes:[],logs:[`Persisted state: ${m.status}`],createdAt:m.created_at});
  useEffect(()=>{
    let stopped=false;
    const refresh=async()=>{try{
      const result=await api<{missions:DurableMission[]}>('GET','/planner/missions');
      if(stopped)return;
      const mapped=result.missions.map(mapMission);
      if(selectedMissionId){const detail=await api<{mission:DurableMission;tasks:Task[];artifacts:Artifact[];approvals:any[];tool_runs:any[];messages:any[];budget:{reserved_tokens:number}|null}>('GET',`/planner/missions/${selectedMissionId}`);
       if(!stopped){setReservedTokens(detail.budget?.reserved_tokens??0);setApprovals(detail.approvals);setToolRuns(detail.tool_runs);
        setCheckEvidence(detail.artifacts.find(a=>a.mission_id===selectedMissionId&&a.subtask_id&&
          a.evidence.tool==='list_system_capabilities'&&typeof a.evidence.request_hash==='string'&&
          detail.tool_runs.some(run=>run.status==='succeeded'&&run.subtask_id===a.subtask_id&&run.request_hash===a.evidence.request_hash))??null);
        const source=detail.artifacts.find(a=>a.mission_id===selectedMissionId&&a.subtask_id&&
          a.evidence.tool==='run_isolated_code'&&!a.evidence.reconciled_by&&typeof a.evidence.request_hash==='string'&&
          detail.tool_runs.some(run=>run.status==='succeeded'&&run.subtask_id===a.subtask_id&&run.request_hash===a.evidence.request_hash));
        const result=(source?.content as {result?:{file_verified?:boolean;sandbox_id?:string;files?:{path:string;content:string;sha256:string;encoding:string}[]}})?.result;
        const file=result?.files?.[0];
        setFileCheck(source&&detail.mission.status==='succeeded'&&result?.file_verified===true&&result.sandbox_id&&
          file?.path==='execution-test.txt'&&file.encoding==='utf8'&&/^[0-9a-f-]{36}$/.test(file.content)&&/^[0-9a-f]{64}$/.test(file.sha256)
          ?{artifact:source,uuid:file.content,sha256:file.sha256,sandbox:result.sandbox_id}:null);
        const reviews=detail.messages.filter(m=>m.content?.kind==='completion_review');setCompletionReview(reviews.at(-1)?.content?.review??null);const stop=detail.messages.filter(m=>m.content?.kind==='planning_error').at(-1)?.content;setPlanningStop(stop&&typeof stop.code==='string'?{missionId:selectedMissionId,code:stop.code,reasons:Array.isArray(stop.reasons)?stop.reasons.filter((v:unknown)=>typeof v==='string'):[]}:null);}
       const current=mapped.find(m=>m.id===selectedMissionId);
       if(current){current.nodes=detail.tasks.map(t=>({id:t.task_id,label:String(t.input_context.objective??'Task'),type:'task',status:t.status==='succeeded'?'completed':t.status==='running'?'running':'pending',assignedAgent:t.agent_id??'Planner'}));
        current.progress=detail.tasks.length?Math.min(detail.mission.status==='succeeded'?100:99,Math.round(detail.tasks.filter(t=>t.status==='succeeded').length/detail.tasks.length*100)):0;
        current.logs=[...detail.messages.map(m=>JSON.stringify(m.content)),...detail.artifacts.filter(a=>a.subtask_id).map(a=>JSON.stringify(a.content))];}}
      if(!stopped){setMissions(mapped);setError('');if(!selectedMissionId&&mapped.length)setSelectedMissionId(mapped[0].id);}
    }catch(e){if(!stopped)setError(e instanceof Error?e.message:'Mission service unavailable');}};
    void refresh();const timer=setInterval(()=>void refresh(),5000);return()=>{stopped=true;clearInterval(timer);};
  },[selectedMissionId]);
  const currentMission=missions.find(m=>m.id===selectedMissionId)??missions[0]??{id:'',codeName:'',title:'No submitted missions',objective:'Submit a mission to begin durable execution.',status:'queued',progress:0,priority:'HIGH',assignedSquad:[],nodes:[],logs:[],createdAt:''} as Mission;
  const decide=async(a:any,decision:string)=>{try{await api('POST',`/planner/missions/${selectedMissionId}/approvals/${a.subtask_id}/decide`,{request_hash:a.request_hash,decision});setApprovals(prev=>prev.filter(p=>p.request_hash!==a.request_hash));setError('');}catch(e){setError(String(e));}};
  const reconcile=async(run:any)=>{try{const result=JSON.parse(reconciliation);await api('POST',`/planner/missions/${selectedMissionId}/reconcile/${run.subtask_id}`,{request_hash:run.request_hash,result});setReconciliation('');setError('');}catch(e){setError(String(e));}};
  const runCheck=async(tool:'list_system_capabilities'|'run_isolated_code')=>{
    if(submitting)return;
    const key=checkKeys[tool]??crypto.randomUUID();
    setCheckKeys(keys=>({...keys,[tool]:key}));setSubmitting(true);setCheckError('');
    try{
      const m=await api<DurableMission>('POST','/planner/missions',{
        objective:tool==='run_isolated_code'?'Run sandbox file check':'Run list_system_capabilities',tool_permissions:[tool]
      },{'Idempotency-Key':key});
      setCheckKeys(keys=>{const next={...keys};delete next[tool];return next;});
      setMissions(prev=>[mapMission(m),...prev.filter(v=>v.id!==m.mission_id)]);
      setSelectedMissionId(m.mission_id);
    }catch(e){setCheckError(e instanceof Error?e.message:'Check submission failed');}
    finally{setSubmitting(false);}
  };
  const handleCreateMission=async(e:React.FormEvent)=>{e.preventDefault();if(submitting||!newObjective.trim())return;setSubmitting(true);
   const key=submissionKey??crypto.randomUUID();setSubmissionKey(key);
   try{const m=await api<DurableMission>('POST','/planner/missions',{objective:newObjective,max_tokens:tokenBudget,tool_permissions:allowedTools,browser_origins:browserOrigins.split(',').map(v=>v.trim()).filter(Boolean)},{'Idempotency-Key':key});setMissions(prev=>[mapMission(m),...prev.filter(v=>v.id!==m.mission_id)]);setSelectedMissionId(m.mission_id);setShowNewModal(false);setNewObjective('');setNewTitle('');setSubmissionKey(null);setError('');}catch(e){setError(e instanceof Error?e.message:'Submission failed');}finally{setSubmitting(false);}};

  return (
    <div className="h-full flex flex-col gap-4 font-mono text-cyan-400 overflow-y-auto">
      {error && <p role="alert" className="text-red-400 text-xs">{error}</p>}
      {approvals.filter(a=>a.status==='pending'&&a.mission_id===selectedMissionId).map(a=><div key={a.request_hash} className="border border-yellow-500/40 rounded p-3 text-xs">
        {a.request?.name==='run_isolated_code'&&<p className="text-yellow-300">E2B execution may use paid credits. Review the code and network setting before approval.</p>}
        <p>Human approval required for the exact action below. Expires: {a.expires_at}</p><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(a.request,null,2)}</pre>
        {new Date(a.expires_at).getTime()<=Date.now()&&<button className="px-3 py-2" onClick={()=>void api('POST',`/planner/missions/${selectedMissionId}/approvals/${a.subtask_id}/renew`,{request_hash:a.request_hash}).catch(e=>setError(String(e)))}>Renew expired approval request</button>}
        <button className="px-3 py-2" onClick={()=>void decide(a,'approved')}>Approve action</button><button className="px-3 py-2" onClick={()=>void decide(a,'rejected')}>Reject action</button>
      </div>)}
      {currentMission.status==='paused'&&toolRuns.filter(r=>r.status!=='succeeded').map(run=><div key={run.subtask_id} className="border border-red-500/40 rounded p-3 text-xs">
        <p>Action outcome requires administrator reconciliation. Confirm the external result before resuming.</p><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(run.request,null,2)}</pre>
        <textarea aria-label="Verified tool result JSON" className="w-full bg-black border p-2" value={reconciliation} onChange={e=>setReconciliation(e.target.value)} placeholder={'{"raw":{},"normalized":{"result":{}},"evidence":{"confirmation":"What you verified"}}'} />
        <button className="px-3 py-2" onClick={()=>void reconcile(run)}>Submit verified result and resume</button>
      </div>)}
      {completionReview&&<div role="status" className="border border-cyan-500/40 rounded p-3 text-xs"><strong>Objective assessment: {completionReview.status}</strong><p>{completionReview.reason}</p></div>}
      {currentMission.status==='failed'&&planningStop?.missionId===currentMission.id&&<div role="alert" className="text-xs text-yellow-300">
        Planning failed ({planningStop.code}). {planningStop.code==='INVALID_PLAN_PORTFOLIO'&&'The planner returned an invalid set of options.'}
        {!currentMission.nodes.length&&' No tasks started.'}
      </div>}
      {currentMission.status==='paused'&&planningStop?.missionId===currentMission.id&&<div role="alert" className="border border-yellow-500/40 rounded p-3 text-xs text-yellow-300"><strong>Planning paused: {planningStop.code}</strong>{planningStop.reasons.length>0&&<p>{planningStop.reasons.join(', ')}</p>}<p>Review the blocker before retrying. Increasing the mission budget does not change provider quotas.</p></div>}
      <p className="text-xs">Mission tokens charged or reserved: {reservedTokens}</p>
      {currentMission.status==='paused'&&<div className="flex gap-2 text-xs"><input aria-label="Mission token budget" type="number" min={1} max={100000} value={tokenBudget} onChange={e=>setTokenBudget(Number(e.target.value))} className="bg-black border p-2"/><button onClick={()=>void api('POST',`/planner/missions/${selectedMissionId}/resume`,{max_tokens:tokenBudget}).then(()=>setError('')).catch(e=>setError(String(e)))}>Retry paused mission</button></div>}
      {/* Top Banner Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/20 pb-3">
        <div className="flex items-center gap-3">
          <Layers className="text-cyan-400" size={18} />
          <span className="text-sm font-semibold tracking-wider text-white">MISSION ORCHESTRATOR // CHAPTER 4</span>
          <span className="px-2 py-0.5 text-[10px] bg-cyan-950/80 border border-cyan-500/40 rounded text-cyan-300">
            DURABLE REASONING
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={submitting||!catalog.some(t=>t.name==='list_system_capabilities')}
            onClick={()=>void runCheck('list_system_capabilities')} className="rounded-lg border border-cyan-400 p-2 text-xs text-white disabled:opacity-50">
            Run capability check <span className="text-cyan-300">(read-only)</span>
          </button>
          <button type="button" disabled={submitting||!catalog.some(t=>t.name==='run_isolated_code')}
            onClick={()=>void runCheck('run_isolated_code')} className="rounded-lg border border-cyan-400 p-2 text-xs text-white disabled:opacity-50">
            Run sandbox file check
          </button>
          <button
            onClick={() => setShowNewModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-xs text-white transition-all shadow-[0_0_15px_rgba(6,182,212,0.2)]"
          >
            <Plus size={14} /> Plan Mission
          </button>
        </div>
      </div>

      {checkError&&<p role="alert" className="text-red-400 text-xs">{checkError}</p>}
      {fileCheck&&fileCheck.artifact.mission_id===selectedMissionId&&(
        <details className="shrink-0 rounded border border-cyan-500/40 p-2 text-xs break-all">
          <summary className="cursor-pointer text-white">Sandbox file verified · Download and evidence</summary>
          <a className="block py-2 underline" download="execution-test.txt" href={'data:text/plain;charset=utf-8,'+encodeURIComponent(fileCheck.uuid)}>Download execution-test.txt</a>
          <p>UUID {fileCheck.uuid}</p><p>SHA-256 {fileCheck.sha256}</p>
          <p>Mission ID {fileCheck.artifact.mission_id}</p>
          <p>Tool run (subtask ID) {fileCheck.artifact.subtask_id}</p>
          <p>Artifact ID {fileCheck.artifact.artifact_id}</p><p>E2B sandbox {fileCheck.sandbox}</p>
        </details>
      )}
      {checkEvidence&&checkEvidence.mission_id===selectedMissionId&&(
        <details className="shrink-0 rounded border border-cyan-500/40 p-2 text-xs break-all">
          <summary className="cursor-pointer text-white">Capability check results and evidence</summary>
          <p>Mission ID {checkEvidence.mission_id}</p>
          <p>Tool run (subtask ID) {checkEvidence.subtask_id}</p>
          <p>Artifact ID {checkEvidence.artifact_id}</p>
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap">{JSON.stringify({evidence:checkEvidence.evidence,output:checkEvidence.content},null,2)}</pre>
        </details>
      )}
      {/* Main Grid: Mission List (Left) & Mission DAG / Logs (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-[22rem] overflow-hidden">
        {/* Left Column: Mission Directory */}
        <div className="lg:col-span-4 flex flex-col gap-2 overflow-y-auto pr-1">
          <div className="text-[11px] uppercase tracking-widest text-cyan-500/60 mb-1 flex items-center justify-between">
            <span>Active Missions ({missions.length})</span>
            <span className="text-[10px]">Real-time DAG</span>
          </div>

          {missions.map(mission => {
            const isSelected = mission.id === selectedMissionId;
            return (
              <div
                key={mission.id}
                onClick={() => {
                  sound.playTick();
                  setSelectedMissionId(mission.id);
                }}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  isSelected 
                    ? 'bg-cyan-950/40 border-cyan-400/70 shadow-[0_0_20px_rgba(6,182,212,0.15)]' 
                    : 'bg-black/40 border-cyan-500/20 hover:border-cyan-500/40 hover:bg-black/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-white tracking-wide truncate">{mission.title}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded uppercase font-semibold ${
                    mission.status === 'running' 
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 animate-pulse' 
                      : mission.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/40'
                  }`}>
                    {mission.status}
                  </span>
                </div>
                <div className="text-[11px] text-cyan-400/60 line-clamp-2 mb-2">
                  {mission.objective}
                </div>

                {/* Progress bar */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-cyan-950 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-cyan-400 transition-all duration-500" 
                      style={{ width: `${mission.progress}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-cyan-300 font-semibold">{mission.progress}%</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column: Active Mission DAG & Interactive Graph */}
        <div className="lg:col-span-8 flex flex-col gap-4 overflow-y-auto pr-1 [&>div]:shrink-0">
          {/* Mission Details Header */}
          <div className="border border-cyan-500/30 rounded-2xl bg-black/60 p-4 relative overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
              <div>
                <div className="text-[10px] text-cyan-500/70 uppercase tracking-widest">
                  MISSION IDENTIFIER: {currentMission.codeName}
                </div>
                <h3 className="text-lg text-white font-bold tracking-wide">{currentMission.title}</h3>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                <button
                  disabled
                  title="Execution is owned by the server worker"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/40 border border-cyan-400/50 text-xs text-white"
                >
                  {currentMission.status === 'running' ? <Pause size={14} /> : <Play size={14} />}
                  {currentMission.status === 'running' ? 'Pause Mission' : 'Execute Mission'}
                </button>
                <button
                  onClick={() => {
                    sound.playTick();
                    setMissions(prev => prev.map(m => m.id === currentMission.id ? { ...m, progress: 0, status: 'queued', nodes: m.nodes.map(n => ({ ...n, status: 'pending' })) } : m));
                  }}
                  className="p-1.5 rounded-lg border border-cyan-500/20 hover:bg-cyan-500/10 text-cyan-400"
                  disabled title="Reset is unavailable for durable missions"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>

            <p className="text-xs text-cyan-200/80 mb-3">{currentMission.objective}</p>

            <div className="flex flex-wrap gap-4 text-[11px] text-cyan-500/70 border-t border-cyan-500/10 pt-2">
              <span>PRIORITY: <strong className="text-white">{currentMission.priority}</strong></span>
              <span>SQUAD: <strong className="text-cyan-300">{currentMission.assignedSquad.join(' • ')}</strong></span>
              <span>CREATED: <strong className="text-white">{currentMission.createdAt}</strong></span>
            </div>
          </div>

          {/* Interactive DAG Workflow Visualizer */}
          <div className="border border-cyan-500/30 rounded-2xl bg-black/40 p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs text-white font-semibold uppercase tracking-wider">
                <Activity size={14} className="text-cyan-400" />
                Directed Acyclic Graph (DAG) Execution Matrix
              </div>
              <span className="text-[10px] text-cyan-400/60">Persisted task status</span>
            </div>

            {/* Visual Node Chain */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 relative">
              {currentMission.nodes.map((node, idx) => {
                const isDone = node.status === 'completed';
                const isRunning = node.status === 'running';

                return (
                  <motion.div
                    key={node.id}
                    
                    whileHover={{ scale: 1.02 }}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                      isDone 
                        ? 'bg-emerald-950/30 border-emerald-500/50 text-emerald-300'
                        : isRunning 
                        ? 'bg-cyan-950/40 border-cyan-400 text-cyan-200 shadow-[0_0_15px_rgba(6,182,212,0.3)] animate-pulse'
                        : 'bg-black/50 border-cyan-500/20 text-cyan-500/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-900/40 border border-cyan-500/20 text-cyan-300 uppercase">
                        {node.type}
                      </span>
                      {isDone ? (
                        <CheckCircle2 size={14} className="text-emerald-400" />
                      ) : isRunning ? (
                        <Activity size={14} className="text-cyan-400 animate-spin" />
                      ) : (
                        <Clock size={14} className="text-cyan-500/40" />
                      )}
                    </div>
                    <div className="text-xs font-semibold text-white mb-1.5">{node.label}</div>
                    <div className="text-[10px] text-cyan-400/60 flex items-center justify-between">
                      <span>{node.assignedAgent || 'Auto-Kernel'}</span>
                      <span>{node.duration || '--'}</span>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* Mission Real-Time Log Feed */}
          <div className="border border-cyan-500/20 rounded-2xl bg-black/50 p-3 flex flex-col flex-1 min-h-[140px]">
            <div className="flex items-center gap-2 text-xs text-cyan-400 font-semibold mb-2">
              <Terminal size={14} />
              <span>MISSION TELEMETRY AUDIT TRAIL</span>
            </div>
            <div className="overflow-y-auto space-y-1 text-[11px] text-cyan-300/80 pr-1 flex-1 font-mono">
              {currentMission.logs.map((log, i) => (
                <div key={i} className="flex gap-2">
                  <span className="text-cyan-500/40">›</span>
                  <span>{log}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Modal for Planning New Mission */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-black border border-cyan-500/40 rounded-2xl p-5 shadow-[0_0_50px_rgba(6,182,212,0.3)]"
          >
            <h3 className="text-base font-bold text-white mb-1">PLAN NEW SYNTHETIC MISSION</h3>
            <p className="text-xs text-cyan-400/60 mb-4">The server plans bounded steps and saves execution progress.</p>
            <form onSubmit={handleCreateMission} className="space-y-3">
              <div>
                <label className="text-xs text-cyan-300 block mb-1">Mission Title</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  placeholder="e.g. Cluster Thermal Rebalance"
                  className="w-full bg-cyan-950/20 border border-cyan-500/30 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-400"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs text-cyan-300 block mb-1">Objective & Constraints</label>
                <textarea
                  value={newObjective}
                  onChange={e => setNewObjective(e.target.value)}
                  placeholder="Describe goal, safety parameters, and expected outcome..."
                  rows={3}
                  className="w-full bg-cyan-950/20 border border-cyan-500/30 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400 resize-none"
                />
              </div>
              <fieldset className="text-xs space-y-1"><legend>Allowed tools</legend>{catalog.map(({name})=><label key={name} className="block"><input type="checkbox" checked={allowedTools.includes(name)} onChange={e=>setAllowedTools(prev=>e.target.checked?[...prev,name]:prev.filter(v=>v!==name))}/> {name.replaceAll('_',' ')}</label>)}</fieldset>
              <label className="block text-xs">Allowed browser origins, separated by commas<input aria-label="Allowed browser origins" value={browserOrigins} onChange={e=>setBrowserOrigins(e.target.value)} className="w-full bg-black border p-2"/></label>
              <label className="block text-xs">Mission token budget<input aria-label="New mission token budget" type="number" min={1} max={100000} value={tokenBudget} onChange={e=>setTokenBudget(Number(e.target.value))} className="w-full bg-black border p-2"/></label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-3 py-1.5 rounded-lg border border-cyan-500/20 text-xs text-cyan-400 hover:bg-cyan-500/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-cyan-500 text-black font-semibold text-xs hover:bg-cyan-400 transition-all shadow-[0_0_15px_rgba(6,182,212,0.4)]"
                >
                  Dispatch to DAG
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}
