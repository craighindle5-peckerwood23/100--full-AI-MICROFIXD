# Microfixd Kernel/Fabric Phase 1

The Cognitive Kernel owns meaning, policy, risk, and authorization. The Execution Fabric owns validated causation, containment, evidence, and recovery.

## Required flow

`Goal -> Intent -> Authorization -> ExecutionContract -> Fabric preflight -> Effect -> Observation -> ExecutionReceipt -> Kernel interpretation`

## Implemented

- Versioned execution-contract schema.
- Authorization scope and expiration checks.
- R2-only local sandbox write adapter.
- Atomic temporary-file replacement.
- Sandbox path-containment enforcement.
- Network-deny requirement.
- Post-write verification and SHA-256 evidence.
- In-process idempotency protection.

## Deliberate limits

- Idempotency is not durable across restarts yet.
- No shell, Git mutation, external network, deployment, or automotive actuation.
- Phase 2 adds a durable ledger, explicit rollback records, and restart recovery tests.
