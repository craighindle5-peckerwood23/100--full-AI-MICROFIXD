import { ExecutionContract, type ExecutionContract as Contract } from "../contracts/execution-contract.js";

export class KernelContractError extends Error {}

export function authorizeContract(input: unknown, now = new Date()): Contract {
  const parsed = ExecutionContract.safeParse(input);
  if (!parsed.success) throw new KernelContractError(parsed.error.message);
  if (new Date(parsed.data.authority.expiresAt).getTime() <= now.getTime()) throw new KernelContractError("Authorization expired");
  return parsed.data;
}
