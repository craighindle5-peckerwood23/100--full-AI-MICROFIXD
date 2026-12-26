import { z } from "zod";

export const RiskTier = z.enum(["R0", "R1", "R2", "R3", "R4", "R5"]);

export const ExecutionContract = z.object({
  protocolVersion: z.literal("0.1"),
  identity: z.object({ systemId: z.literal("microfixd"), kernelInstanceId: z.string().min(1), constitutionVersion: z.string().min(1), cognitiveStateVersion: z.string().min(1) }),
  intent: z.object({ intentId: z.string().min(1), originatingGoalId: z.string().min(1), requestedTransition: z.string().min(1), target: z.string().min(1), justification: z.string().min(1) }),
  authority: z.object({ authorizationId: z.string().min(1), principal: z.string().min(1), authoritySource: z.string().min(1), allowedActions: z.array(z.string().min(1)).min(1), prohibitedActions: z.array(z.string().min(1)).default([]), allowedTargets: z.array(z.string().min(1)).min(1), expiresAt: z.string().datetime(), executionLimit: z.number().int().positive().default(1) }),
  policy: z.object({ riskTier: RiskTier, humanApprovalRequired: z.boolean(), humanApprovalId: z.string().min(1).optional(), dataClassification: z.enum(["public", "internal", "confidential", "restricted"]), networkPolicy: z.enum(["deny", "allowlisted", "unrestricted"]) }),
  effects: z.object({ expectedEffects: z.array(z.string()).min(1), prohibitedEffects: z.array(z.string()), maximumBlastRadius: z.string().min(1), reversibility: z.enum(["reversible", "compensatable", "irreversible"]) }),
  execution: z.object({ requiredCapabilities: z.array(z.string().min(1)).min(1), resourceBudget: z.object({ maxDurationMs: z.number().int().positive(), maxMemoryMb: z.number().int().positive(), maxStorageMb: z.number().int().nonnegative(), maxCostUsd: z.number().nonnegative() }), retryLimit: z.number().int().min(0).max(5), idempotencyKey: z.string().min(16) }),
  validation: z.object({ preconditions: z.array(z.string()), successCriteria: z.array(z.string()).min(1), failureCriteria: z.array(z.string()).min(1), evidenceRequired: z.array(z.string()).min(1) }),
}).superRefine((contract, ctx) => {
  const action = contract.intent.requestedTransition;
  const target = contract.intent.target;
  if (!contract.authority.allowedActions.includes(action)) ctx.addIssue({ code: "custom", path: ["authority", "allowedActions"], message: "Action not authorized" });
  if (!contract.authority.allowedTargets.includes(target)) ctx.addIssue({ code: "custom", path: ["authority", "allowedTargets"], message: "Target not authorized" });
  if (contract.authority.prohibitedActions.includes(action)) ctx.addIssue({ code: "custom", path: ["authority", "prohibitedActions"], message: "Action prohibited" });
  if (["R4", "R5"].includes(contract.policy.riskTier) && !contract.policy.humanApprovalRequired) ctx.addIssue({ code: "custom", path: ["policy", "humanApprovalRequired"], message: "R4/R5 requires approval" });
  if (contract.policy.humanApprovalRequired && !contract.policy.humanApprovalId) ctx.addIssue({ code: "custom", path: ["policy", "humanApprovalId"], message: "Approval ID required" });
});

export type ExecutionContract = z.infer<typeof ExecutionContract>;
export type ExecutionReceipt = { receiptSchemaVersion: "0.1"; executionId: string; intentId: string; authorizationId: string; idempotencyKey: string; state: "VERIFIED" | "FAILED" | "ROLLED_BACK" | "PARTIALLY_RECOVERED" | "UNKNOWN"; observedEffects: string[]; evidenceRefs: string[]; successCriteriaMet: boolean; prohibitedEffectsDetected: string[]; residualUncertainty: string[]; completedAt: string };
