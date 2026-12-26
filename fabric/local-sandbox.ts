import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ExecutionContract, ExecutionReceipt } from "../contracts/execution-contract.js";

const completed = new Map<string, ExecutionReceipt>();
function containedPath(root: string, requested: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(resolvedRoot, requested);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error("Target escapes sandbox boundary");
  return resolvedTarget;
}

export async function executeSandboxWrite(contract: ExecutionContract, sandboxRoot: string, payload: { relativePath: string; content: string }): Promise<ExecutionReceipt> {
  const prior = completed.get(contract.execution.idempotencyKey);
  if (prior) return prior;
  if (contract.intent.requestedTransition !== "sandbox.write_file") throw new Error("Unsupported action");
  if (contract.policy.networkPolicy !== "deny") throw new Error("Phase 1 requires network deny");
  if (contract.policy.riskTier !== "R2") throw new Error("Sandbox write requires R2");
  await mkdir(sandboxRoot, { recursive: true });
  const target = containedPath(sandboxRoot, payload.relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, payload.content, { encoding: "utf8", flag: "wx" });
    await rename(temporary, target);
    const observed = await readFile(target, "utf8");
    const verified = observed === payload.content;
    const receipt: ExecutionReceipt = { receiptSchemaVersion: "0.1", executionId: randomUUID(), intentId: contract.intent.intentId, authorizationId: contract.authority.authorizationId, idempotencyKey: contract.execution.idempotencyKey, state: verified ? "VERIFIED" : "FAILED", observedEffects: verified ? [`created:${payload.relativePath}`] : [], evidenceRefs: [`sha256:${createHash("sha256").update(observed).digest("hex")}`], successCriteriaMet: verified, prohibitedEffectsDetected: [], residualUncertainty: verified ? [] : ["Written content mismatch"], completedAt: new Date().toISOString() };
    if (verified) completed.set(contract.execution.idempotencyKey, receipt);
    return receipt;
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
