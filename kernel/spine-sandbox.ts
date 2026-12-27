import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ExecutionContract } from '../contracts/execution-contract';
import { EXECUTION_POLICY_VERSION, contentHash, type ExecutionContext, type JSONObject } from '../server/planner/executionSpine';
import { SANDBOX_WRITE } from '../server/tools/toolRegistry';

export function sandboxRequest(request: JSONObject, context: ExecutionContext) {
  const {tenant_id, mission_id, task_id, subtask_id, idempotency_key, constraints} = context;
  const args = request.arguments;
  if (!tenant_id || !mission_id || !task_id || !subtask_id || idempotency_key !== tenant_id + ':' + subtask_id
    || !context.tool_permissions.includes(SANDBOX_WRITE) || !Array.isArray(constraints.tool_permissions)
    || !constraints.tool_permissions.includes(SANDBOX_WRITE)) throw new Error('SANDBOX_SCOPE_REQUIRED');
  if (request.name !== SANDBOX_WRITE || !args || typeof args !== 'object' || Array.isArray(args)
    || Object.keys(args).some(key => !['filename','content','format'].includes(key))
    || typeof args.filename !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(args.filename)
    || typeof args.content !== 'string' || Buffer.byteLength(args.content) > 65536
    || Buffer.from(args.content).toString() !== args.content || args.content.includes('\0')
    || (args.format !== 'text' && args.format !== 'json')) throw new Error('INVALID_SANDBOX_INPUT');
  const json = args.format === 'json';
  if (json) {
    try { JSON.parse(args.content); } catch { throw new Error('INVALID_SANDBOX_JSON'); }
  }
  const scope = {tenant_id, mission_id, task_id, subtask_id};
  const request_hash = contentHash(request);
  const target = contentHash(scope) + '-' + args.filename;
  const digest = createHash('sha256').update(args.content).digest('hex');
  const evidence = ['sha256:' + digest, ...(json ? ['json_parse:valid'] : [])];
  return {scope, request_hash, target, content:args.content, json, evidence, idempotency_key,
    grantId:contentHash({scope, request_hash})};
}
export type SandboxRequest = ReturnType<typeof sandboxRequest>;

export async function sandboxRoot() {
  const root = process.env.MICROFIXD_FABRIC_ROOT;
  if (process.platform !== 'linux' || !root || !path.isAbsolute(root) || root === '/' || root === process.cwd()
    || root.startsWith(process.cwd() + path.sep) || await realpath(root) !== root) {
    throw new Error('PRIVATE_SANDBOX_ROOT_REQUIRED');
  }
  const stat = await lstat(root);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) {
    throw new Error('PRIVATE_SANDBOX_ROOT_REQUIRED');
  }
  return root;
}

// Authority comes from the exact decision consumed by spine_start_tool. The caller cannot supply a contract.
export async function approvedSandboxContract(db: SupabaseClient, input: SandboxRequest, context: ExecutionContext) {
  const {tenant_id, mission_id, subtask_id} = input.scope;
  const {data, error} = await db.from('spine_approvals')
    .select('status,decided_by,decided_at,consumed_at,expires_at,request')
    .eq('tenant_id',tenant_id).eq('mission_id',mission_id).eq('subtask_id',subtask_id)
    .eq('request_hash',input.request_hash).single();
  const {data:row, error:rowError} = await db.from('spine_rows').select('data').eq('tenant_id',tenant_id)
    .eq('mission_id',mission_id).eq('kind','subtasks').eq('id',subtask_id).single();
  if (rowError || row?.data?.task_id !== input.scope.task_id || contentHash(row.data.tool_request) !== input.request_hash) {
    throw new Error('SANDBOX_TASK_MISMATCH');
  }
  const expiry = Date.parse(data?.expires_at);
  const consumed = Date.parse(data?.consumed_at);
  if (error || data?.status !== 'approved' || typeof data.decided_by !== 'string' || !data.decided_by.trim()
    || !(Date.parse(data.decided_at) <= consumed && consumed < expiry) || contentHash(data.request) !== input.request_hash) {
    throw new Error('SANDBOX_APPROVAL_REQUIRED');
  }
  const deadline = context.constraints.deadline_at;
  const expiresAt = new Date(deadline === undefined ? expiry : Math.min(expiry, Date.parse(String(deadline)))).toISOString();
  const action = 'sandbox.write_file';
  const contract: ExecutionContract = {
    protocolVersion:'0.1',
    identity:{systemId:'microfixd', kernelInstanceId:tenant_id, constitutionVersion:EXECUTION_POLICY_VERSION,
      cognitiveStateVersion:input.request_hash},
    intent:{intentId:subtask_id, originatingGoalId:mission_id, requestedTransition:action,
      target:input.target, justification:'Create the approved private mission output'},
    authority:{authorizationId:input.grantId, principal:data.decided_by, authoritySource:'spine_approvals',
      allowedActions:[action], prohibitedActions:[], allowedTargets:[input.target], expiresAt, executionLimit:1},
    policy:{riskTier:'R2', humanApprovalRequired:true, humanApprovalId:input.grantId,
      dataClassification:'restricted', networkPolicy:'deny'},
    effects:{expectedEffects:['file written'], prohibitedEffects:[], maximumBlastRadius:'one file', reversibility:'compensatable'},
    execution:{requiredCapabilities:[action], retryLimit:0, idempotencyKey:input.idempotency_key,
      resourceBudget:{maxDurationMs:5000, maxMemoryMb:1, maxStorageMb:1, maxCostUsd:0}},
    validation:{preconditions:[], successCriteria:input.json ? ['file_content_matches','valid_json'] : ['file_content_matches'],
      failureCriteria:input.json ? ['content_mismatch','invalid_json'] : ['content_mismatch'],
      evidenceRequired:input.json ? ['sha256','json_parse'] : ['sha256']},
  };
  return {contract, consumed};
}
