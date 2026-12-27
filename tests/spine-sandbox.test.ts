import assert from 'node:assert/strict';
import {test, before, after} from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {ExecutionContext, Subtask} from '../server/planner/executionSpine';

let root:string;
let tools: typeof import('../server/planner/governedTools');
const original = process.env.MICROFIXD_FABRIC_ROOT;
const name = 'sandbox_write_file';
const linux = {skip:process.platform!=='linux'};
before(async()=>{
  root=await mkdtemp(join(tmpdir(),'spine-fabric-'));
  process.env.MICROFIXD_FABRIC_ROOT=root;
  tools=await import('../server/planner/governedTools');
});
after(async()=>{
  if(original===undefined)delete process.env.MICROFIXD_FABRIC_ROOT;
  else process.env.MICROFIXD_FABRIC_ROOT=original;
  await rm(root,{recursive:true,force:true});
});

// Each fixture models one durable row per scope. New workers share only the backing rows.
function fixture() {
  const tenant_id=randomUUID(), mission_id=randomUUID(), task_id=randomUUID(), subtask_id=randomUUID(), owner=randomUUID();
  const context:ExecutionContext={tenant_id,mission_id,task_id,subtask_id,idempotency_key:tenant_id+':'+subtask_id,
    constraints:{tool_permissions:[name],tool_approval_mode:'preauthorized',approval_actor:'owner'},tool_permissions:[name]};
  const request={name, arguments:{filename:'report.json',format:'json',content:'{"verified":true}'}};
  const sub:Subtask={tenant_id,task_id,subtask_id,tool_request:request,agent_id:null,input:{},status:'running',
    attempts:1,raw_output:null,normalized_output:null};
  const rows:Record<string,any>={
    spine_rows:{tenant_id,mission_id,kind:'subtasks',id:subtask_id,data:structuredClone(sub)},
    spine_leases:{tenant_id,mission_id,owner,expires_at:new Date(Date.now()+60000).toISOString()},
  };
  const state={starts:0, finishes:0, failFinish:false, halted:false};
  const db:any={
    from(table:string){
      const where:Record<string,unknown>={};
      const match=()=>Object.entries(where).every(([k,v])=>rows[table]?.[k]===v);
      const q={
        select(){return q;},eq(k:string,v:unknown){where[k]=v;return q;},
        async insert(){assert.equal(table,'metacognitive_events');return {};},
        async upsert(row:any){assert.equal(table,'spine_approvals');rows[table]??={...structuredClone(row),status:'pending'};return {};},
        async maybeSingle(){
          if(table==='metacognitive_controls')return {data:{halted:state.halted}};
          return {data:match()?structuredClone(rows[table]):null};
        },
        async single(){return q.maybeSingle();},
      };return q;
    },
    async rpc(op:string,p:any){
      assert.deepEqual([p.p_tenant,p.p_mission,p.p_subtask,p.p_owner],[tenant_id,mission_id,subtask_id,owner]);
      if(op==='spine_start_tool'){
        assert.equal(p.p_protected,true);
        const approval=rows.spine_approvals;
        if(approval.status!=='approved'||approval.consumed_at||approval.request_hash!==p.p_hash)return {data:false};
        approval.consumed_at=new Date().toISOString();
        rows.spine_tool_runs={tenant_id,mission_id,subtask_id,request_hash:p.p_hash,status:'running'};
        state.starts++;
        return {data:true};
      }
      if(op==='spine_park_sandbox'){
        if(rows.spine_leases.owner!==owner || rows.spine_tool_runs.status!=='running')return {error:{code:'CLAIM_LOST'}};
        Object.assign(rows.spine_tool_runs,{status:'uncertain',result:structuredClone(p.p_candidate)});
        return {data:null};
      }
      assert.equal(op,'spine_finish_tool');
      if(state.failFinish)return {error:{code:'OFFLINE'}};
      state.finishes++;
      Object.assign(rows.spine_tool_runs,{status:'succeeded',result:structuredClone(p.p_result)});
      return {data:true};
    },
  };
  const worker=()=>tools.createGovernedTools(db,tenant_id,mission_id,owner);
  const run=()=>worker().executeTool(request,context);
  async function approve(){
    await assert.rejects(run(),/WAITING_APPROVAL/);
    assert.equal(rows.spine_approvals.status,'pending');
    assert.equal(state.starts,0);
    Object.assign(rows.spine_approvals,{status:'approved',decided_by:'operator',decided_at:new Date().toISOString(),
      expires_at:new Date(Date.now()+60000).toISOString()});
  }
  return {worker,run,approve,request,context,sub,rows,state};
}

test('sandbox requires explicit permission and an exact decision even for a preauthorized mission',linux,async()=>{
  assert.ok(tools.ENABLED_TOOLS.includes(name));
  assert.ok(!tools.DEFAULT_TOOLS.includes(name));
  assert.ok(!tools.READ_TOOLS.has(name));
  const f=fixture();
  await f.approve();
  f.rows.spine_approvals.status='rejected';
  await assert.rejects(f.run(),/WAITING_APPROVAL/);
  assert.equal(f.rows.spine_approvals.status,'rejected');
  assert.equal(f.state.starts,0);
  assert.deepEqual(await readdir(root),[]);
});

test('malformed JSON, oversized content, target paths and caller-supplied authority fail before the claim',linux,async()=>{
  for(const change of [{content:'invalid'},{content:'é'.repeat(33000),format:'text'},{filename:'../file'},{approvalId:'caller'}]){
    const f=fixture();Object.assign(f.request.arguments,change);
    await assert.rejects(f.run(),/INVALID_/);
    assert.equal(f.rows.spine_approvals,undefined);
  }
  const f=fixture();
  f.context.constraints.tool_permissions=[];
  await assert.rejects(f.run(),/SANDBOX_SCOPE_REQUIRED/);
  await assert.rejects(f.worker().executeTool(f.request,{...f.context,tenant_id:'different'}),/TENANT_MISMATCH/);
  assert.equal(f.state.starts,0);
});

test('scoped receipt survives worker replacement and rejects changed evidence, bytes or request',linux,async()=>{
  const f=fixture();await f.approve();
  const first=await f.run();
  const receipt=first.raw as any;
  assert.equal(receipt.state,'VERIFIED');
  assert.equal(receipt.approved_by,'operator');
  assert.equal(receipt.scope.task_id,f.context.task_id);
  assert.equal(receipt.scope.tenant_id,f.context.tenant_id);
  assert.ok(receipt.evidenceRefs.includes('json_parse:valid'));
  const file=join(root,receipt.observedEffects[0].slice('wrote:'.length));
  assert.equal(await readFile(file,'utf8'),f.request.arguments.content);
  assert.deepEqual(await f.worker().recoverTool(f.sub,f.context),first);
  assert.deepEqual(await f.run(),first);
  await assert.rejects(f.worker().executeTool({...f.request,arguments:{...f.request.arguments,content:'{}'}},f.context),/REQUEST_CHANGED/);
  const saved=f.rows.spine_tool_runs.result;
  saved.raw.scope.tenant_id='different';
  await assert.rejects(f.worker().recoverTool(f.sub,f.context),/RECONCILIATION_REQUIRED/);
  f.rows.spine_tool_runs.result=structuredClone(first);
  await writeFile(file,'{}');
  await assert.rejects(f.run(),/RECONCILIATION_REQUIRED/);
  assert.equal(await readFile(file,'utf8'),'{}');
  await rm(file);
  await assert.rejects(f.worker().recoverTool(f.sub,f.context),/RECONCILIATION_REQUIRED/);
  assert.deepEqual([f.state.starts,f.state.finishes],[1,1]);
});

test('a lost lease, mismatched approval or task fences publication and clears staging',linux,async()=>{
  for(const table of ['spine_leases','spine_approvals','spine_rows']){
    const f=fixture();await f.approve();
    if(table==='spine_leases')f.rows[table].owner='new-worker';
    if(table==='spine_approvals')f.rows[table].request.arguments.content='{}';
    if(table==='spine_rows')f.rows[table].data.task_id='different';
    await assert.rejects(f.run(),/RECONCILIATION_REQUIRED/);
    assert.equal(f.rows.spine_tool_runs.status,table==='spine_leases'?'running':'uncertain');
    assert.equal(f.state.finishes,0);
    assert.deepEqual(await readdir(root),[]);
  }
});

test('emergency halt precedes any start and interrupted completion retains the candidate without replay',linux,async()=>{
  const f=fixture();await f.approve();f.state.halted=true;
  await assert.rejects(f.run(),/METACOGNITIVE_HALT/);
  assert.equal(f.state.starts,0);
  f.state.halted=false;f.state.failFinish=true;
  await assert.rejects(f.run(),/RECONCILIATION_REQUIRED/);
  assert.equal(f.rows.spine_tool_runs.status,'uncertain');
  assert.equal(f.rows.spine_tool_runs.result.raw.state,'VERIFIED');
  f.state.failFinish=false;
  await assert.rejects(f.worker().recoverTool(f.sub,f.context),/RECONCILIATION_REQUIRED/);
  await assert.rejects(f.run(),/RECONCILIATION_REQUIRED/);
  assert.equal(f.state.starts,1);
  const files=await readdir(root);
  assert.equal(files.length,1);
  await rm(join(root,files[0]));
});

test('200 simultaneous attempts produce a single durable claim and one private file',linux,async()=>{
  const f=fixture();await f.approve();
  const results=await Promise.allSettled(Array.from({length:200},()=>f.run()));
  const receipts=new Set<string>();
  for(const result of results){
    if(result.status==='fulfilled')receipts.add((result.value.raw as any).executionId);
    else assert.match(result.reason.message,/WAITING_APPROVAL|RECONCILIATION_REQUIRED/);
  }
  assert.equal(receipts.size,1);
  assert.deepEqual([f.state.starts,f.state.finishes],[1,1]);
  const files=await readdir(root);
  assert.equal(files.length,1);await rm(join(root,files[0]));
});

test('an occupied destination is preserved and cannot become a successful tool result',linux,async()=>{
  const f=fixture();await f.approve();
  const {sandboxRequest}=await import('../kernel/spine-sandbox');
  const file=join(root,sandboxRequest(f.request,f.context).target);
  await writeFile(file,'prior');
  await assert.rejects(f.run(),/RECONCILIATION_REQUIRED/);
  assert.equal(await readFile(file,'utf8'),'prior');
  assert.equal(f.state.finishes,0);await rm(file);
});
