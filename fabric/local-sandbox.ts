import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, rename, rm, type FileHandle } from "node:fs/promises";
import path from "node:path";
import type { ExecutionContract, ExecutionReceipt } from "../contracts/execution-contract.js";
import { authorizeContract } from "../kernel/contract-gateway.js";

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const authorizations = new Map<string, { grant: string; used: number }>();
const requests = new Map<string, { fingerprint: string; result: Promise<ExecutionReceipt> }>();
const activeTargets = new Set<string>();
const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

function targetParts(requested: string): string[] {
  const parts = requested.split("/");
  if (parts.some(part => !part || part === "." || part === ".." || /[\\\0]/.test(part))) {
    throw new Error("Expected a canonical sandbox-relative file path");
  }
  return parts;
}

function verifyRequirements(contract: ExecutionContract, content: Buffer) {
  const { preconditions, successCriteria, failureCriteria, evidenceRequired } = contract.validation;
  if (preconditions.length || successCriteria.some(value => !["file_content_matches", "valid_json"].includes(value))
    || failureCriteria.some(value => !["content_mismatch", "invalid_json"].includes(value))
    || evidenceRequired.some(value => !["sha256", "json_parse"].includes(value))) {
    throw new Error("Unsupported Phase 1 validation requirement");
  }
  const requiresJson = successCriteria.includes("valid_json") || failureCriteria.includes("invalid_json")
    || evidenceRequired.includes("json_parse");
  if (requiresJson) JSON.parse(content.toString("utf8"));
  return requiresJson;
}

async function assertPrivateDirectory(handle: FileHandle) {
  const stat = await handle.stat();
  if (stat.uid !== process.getuid?.() || (stat.mode & 0o022) !== 0) {
    throw new Error("Sandbox directories must be service-owned and protected from other writers");
  }
}

async function writeAuthorizedFile(contract: ExecutionContract, root: string, parts: string[], content: Buffer,
  requiresJson: boolean, deadline: number, markCommitted: () => void): Promise<ExecutionReceipt> {
  const handles: FileHandle[] = [];
  let tempPath: string | undefined;
  let committed = false;
  const receipt = {
    receiptSchemaVersion: "0.1" as const,
    executionId: randomUUID(),
    intentId: contract.intent.intentId,
    authorizationId: contract.authority.authorizationId,
    idempotencyKey: contract.execution.idempotencyKey,
    prohibitedEffectsDetected: [],
  };

  try {
    if (await realpath(root) !== root) throw new Error("Sandbox root must be canonical");
    let parent = await open(root, directoryFlags);
    handles.push(parent);
    await assertPrivateDirectory(parent);
    for (const directory of parts.slice(0, -1)) {
      parent = await open(path.join("/proc/self/fd", String(parent.fd), directory), directoryFlags);
      handles.push(parent);
      await assertPrivateDirectory(parent);
    }

    // Every operation uses the opened parent directory, with no following of the final entry.
    const dir = path.join("/proc/self/fd", String(parent.fd));
    const target = path.join(dir, parts.at(-1)!);
    const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (existing && !existing.isFile()) throw new Error("Sandbox target must be a regular file");

    const temp = path.join(dir, ".microfixd-" + randomUUID() + ".tmp");
    const file = await open(temp, constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    handles.push(file);
    tempPath = temp;
    await file.writeFile(content);
    await file.sync();
    authorizeContract(contract);
    if (performance.now() >= deadline) throw new Error("Execution deadline exceeded");

    await rename(tempPath, target);
    tempPath = undefined;
    committed = true;
    markCommitted();

    const written = await file.stat();
    const observed = await lstat(target);
    const observedBytes = Buffer.alloc(content.length);
    const { bytesRead } = await file.read(observedBytes, 0, observedBytes.length, 0);
    if (written.dev !== observed.dev || written.ino !== observed.ino || observed.size !== content.length
      || bytesRead !== content.length || !observedBytes.equals(content)) {
      throw new Error("Written file does not match the requested effect");
    }
    return { ...receipt, state: "VERIFIED", observedEffects: ["wrote:" + contract.intent.target],
      evidenceRefs: ["sha256:" + sha256(observedBytes), ...(requiresJson ? ["json_parse:valid"] : [])],
      successCriteriaMet: true, residualUncertainty: [], completedAt: new Date().toISOString() };
  } catch (error) {
    if (!committed) throw error;
    return { ...receipt, state: "UNKNOWN", observedEffects: [], evidenceRefs: [], successCriteriaMet: false,
      residualUncertainty: ["File was replaced but readback could not verify the outcome."], completedAt: new Date().toISOString() };
  } finally {
    try {
      if (tempPath) await rm(tempPath, { force: true });
    } finally {
      await Promise.allSettled(handles.reverse().map(handle => handle.close()));
    }
  }
}

export async function executeSandboxWrite(input: ExecutionContract, sandboxRoot: string,
  payload: { relativePath: string; content: string }): Promise<ExecutionReceipt> {
  const contract = authorizeContract(input);
  if (process.platform !== "linux") throw new Error("Phase 1 requires a Linux sandbox");
  if (contract.intent.requestedTransition !== "sandbox.write_file" || contract.policy.networkPolicy !== "deny"
    || contract.policy.riskTier !== "R2") throw new Error("Unsupported Phase 1 action or policy");
  const parts = targetParts(payload.relativePath);
  if (contract.intent.target !== payload.relativePath) throw new Error("Payload does not match the authorized target");

  const { resourceBudget, idempotencyKey } = contract.execution;
  if (resourceBudget.maxCostUsd !== 0) throw new Error("Phase 1 supports zero external cost");
  if (Buffer.byteLength(payload.content) > resourceBudget.maxStorageMb * 1024 * 1024) {
    throw new Error("Write exceeds the storage budget");
  }
  const content = Buffer.from(payload.content);
  const requiresJson = verifyRequirements(contract, content);
  const root = path.resolve(sandboxRoot);
  const target = path.join(root, ...parts);
  const { authorizationId, principal, authoritySource, executionLimit } = contract.authority;
  const scope = JSON.stringify([contract.identity.kernelInstanceId, authoritySource, principal, authorizationId]);
  const requestKey = JSON.stringify([scope, idempotencyKey]);
  const fingerprint = sha256(JSON.stringify([root, contract, sha256(content)]));
  const prior = requests.get(requestKey);
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw new Error("Idempotency key reused for a different request");
    return structuredClone(await prior.result);
  }

  const grant = JSON.stringify(contract.authority);
  const authorization = authorizations.get(scope) ?? { grant, used: 0 };
  if (authorization.grant !== grant) throw new Error("Authorization changed");
  if (authorization.used >= executionLimit) throw new Error("Authorization execution limit reached");
  if (activeTargets.has(target)) throw new Error("Another operation is writing the sandbox target");
  authorizations.set(scope, authorization);
  authorization.used++;
  activeTargets.add(target);

  let committed = false;
  const result = writeAuthorizedFile(contract, root, parts, content, requiresJson,
    performance.now() + resourceBudget.maxDurationMs, () => { committed = true; })
    .catch(error => {
      if (!committed) {
        authorization.used--;
        requests.delete(requestKey);
      }
      throw error;
    })
    .finally(() => activeTargets.delete(target));
  requests.set(requestKey, { fingerprint, result });
  return structuredClone(await result);
}
