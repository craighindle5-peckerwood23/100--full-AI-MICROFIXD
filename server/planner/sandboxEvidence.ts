import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { verifyPublishedFile } from '../../fabric/local-sandbox';
import { approvedSandboxContract, sandboxRequest, sandboxRoot } from '../../kernel/spine-sandbox';
import { SANDBOX_WRITE } from '../tools/toolRegistry';
import { contentHash, type ExecutionContext, type ExecutionResult, type JSONObject } from './executionSpine';

// Check the independent readback and the exact receipt on initial completion, recovery and operator reconciliation.
export async function verifySandboxResult(db: SupabaseClient, request: JSONObject, context: ExecutionContext, result: ExecutionResult) {
  const input = sandboxRequest(request,context);
  const {contract,consumed} = await approvedSandboxContract(db,input,context);
  const {executionId, completedAt} = z.object({executionId:z.string().uuid(), completedAt:z.string().datetime()}).parse(result.raw);
  const expected = {
    receiptSchemaVersion:'0.1', executionId, completedAt, state:'VERIFIED', successCriteriaMet:true,
    scope:input.scope, approved_by:contract.authority.principal, request_hash:input.request_hash, authorizationId:input.grantId,
    intentId:input.scope.subtask_id, idempotencyKey:input.idempotency_key,
    observedEffects:['wrote:' + input.target], evidenceRefs:input.evidence,
    prohibitedEffectsDetected:[], residualUncertainty:[],
  };
  if (Date.parse(completedAt) < consumed || Date.parse(completedAt) >= Date.parse(contract.authority.expiresAt)
    || Date.parse(completedAt) > Date.now()
    || contentHash(result.raw) !== contentHash(expected) || contentHash(result.normalized) !== contentHash({result:expected})
    || result.evidence.tool !== SANDBOX_WRITE || result.evidence.request_hash !== input.request_hash
    || result.evidence.idempotency_key !== input.idempotency_key) throw new Error('INVALID_SANDBOX_RECEIPT');
  await verifyPublishedFile(await sandboxRoot(), input.target, input.content);
}
