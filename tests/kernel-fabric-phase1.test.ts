import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ExecutionContract } from "../contracts/execution-contract.js";
import { executeSandboxWrite } from "../fabric/local-sandbox.js";

function contract(target = "result.json"): ExecutionContract {
  return {
    protocolVersion: "0.1",
    identity: { systemId: "microfixd", kernelInstanceId: randomUUID(), constitutionVersion: "1", cognitiveStateVersion: "1" },
    intent: { intentId: randomUUID(), originatingGoalId: "test", requestedTransition: "sandbox.write_file", target, justification: "fixture" },
    authority: { authorizationId: randomUUID(), principal: "test", authoritySource: "fixture",
      allowedActions: ["sandbox.write_file"], allowedTargets: [target], prohibitedActions: [],
      expiresAt: new Date(Date.now() + 60_000).toISOString(), executionLimit: 1 },
    policy: { riskTier: "R2", humanApprovalRequired: false, dataClassification: "internal", networkPolicy: "deny" },
    effects: { expectedEffects: ["file written"], prohibitedEffects: [], maximumBlastRadius: "one file", reversibility: "compensatable" },
    execution: { requiredCapabilities: ["sandbox.write_file"], retryLimit: 0, idempotencyKey: randomUUID(),
      resourceBudget: { maxDurationMs: 5000, maxMemoryMb: 64, maxStorageMb: 1, maxCostUsd: 0 } },
    validation: { preconditions: [], successCriteria: ["file_content_matches", "valid_json"],
      failureCriteria: ["content_mismatch"], evidenceRequired: ["sha256", "json_parse"] },
  };
}

async function withSandbox(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), "microfixd-fabric-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test("the sandbox verifies nested writes and shares one receipt for concurrent retries", { skip: process.platform !== "linux" }, async () => {
  await withSandbox(async root => {
    await mkdir(path.join(root, "reports"));
    const c = contract("reports/result.json");
    const payload = { relativePath: c.intent.target, content: '{"ok":true}' };
    const [first, second] = await Promise.all([executeSandboxWrite(c, root, payload), executeSandboxWrite(c, root, payload)]);
    assert.deepEqual(first, second);
    assert.equal(first.state, "VERIFIED");
    assert.ok(first.evidenceRefs.includes("json_parse:valid"));
    assert.equal(await readFile(path.join(root, c.intent.target), "utf8"), payload.content);
    await assert.rejects(executeSandboxWrite(c, root, { ...payload, content: "{}" }), /Idempotency key reused/);
    await assert.rejects(executeSandboxWrite({ ...c, execution: { ...c.execution, idempotencyKey: randomUUID() } },
      root, payload), /execution limit/);
  });
});

test("the sandbox rejects expired, mismatched or unverifiable writes before an effect", { skip: process.platform !== "linux" }, async () => {
  await withSandbox(async root => {
    const c = contract();
    const payload = { relativePath: c.intent.target, content: "{}" };
    await assert.rejects(executeSandboxWrite({ ...c, authority: { ...c.authority, expiresAt: new Date(0).toISOString() } },
      root, payload), /expired/);
    await assert.rejects(executeSandboxWrite(c, root, { ...payload, relativePath: "other.json" }), /authorized target/);
    await assert.rejects(executeSandboxWrite({ ...c, validation: { ...c.validation, evidenceRequired: ["unknown"] } },
      root, payload), /Unsupported/);
    await assert.rejects(executeSandboxWrite({ ...c, execution: { ...c.execution,
      resourceBudget: { ...c.execution.resourceBudget, maxStorageMb: 0 } } }, root, payload), /storage budget/);
    await assert.rejects(executeSandboxWrite(c, root, { ...payload, content: "invalid JSON" }), SyntaxError);
    assert.deepEqual(await readdir(root), []);
  });
});

test("the sandbox preserves destinations accessible only through symlinks", { skip: process.platform !== "linux" }, async () => {
  await withSandbox(async root => {
    const destination = path.join(root, "reference");
    await mkdir(destination);
    const original = path.join(destination, "result.json");
    await writeFile(original, '{"original":true}');
    await symlink(destination, path.join(root, "directory-link"));
    await symlink(original, path.join(root, "file-link.json"));
    for (const relativePath of ["directory-link/result.json", "file-link.json"]) {
      await assert.rejects(executeSandboxWrite(contract(relativePath), root, { relativePath, content: "{}" }));
    }
    assert.equal(await readFile(original, "utf8"), '{"original":true}');
  });
});

test("an isolated write cannot present a human approval ID or unsupported capability as authority", {skip: process.platform !== "linux"}, async () => {
  await withSandbox(async root => {
    const c = contract();
    const payload = {relativePath: c.intent.target, content: "{}"};
    await assert.rejects(executeSandboxWrite({...c, policy:{...c.policy, humanApprovalRequired:true, humanApprovalId:"caller"}},root,payload), /durable execution spine/);
    await assert.rejects(executeSandboxWrite({...c, execution:{...c.execution, requiredCapabilities:["other"]}},root,payload), /Unsupported/);
    assert.deepEqual(await readdir(root),[]);
  });
});
