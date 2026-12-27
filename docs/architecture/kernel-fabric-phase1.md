# Kernel and execution fabric

## Private mission outputs

The durable tool `sandbox_write_file` accepts a filename, UTF-8 content and a format of `text` or `json`. It creates one private file of at most 64 KiB. The tool has no shell, network, Git, deployment or vehicle operation. Its scope is limited to the local file effect. The server continues to use Supabase for governance.

### Provisioning

1. Apply the [execution spine migrations](../execution-spine.md) followed by `supabase/execution_spine_sandbox.sql`. The extra RPC can only mark a running sandbox write uncertain under its current lease. The schema and grants of existing tables stay unchanged.
2. Provision a dedicated persistent Linux directory outside the application and public web roots, owned by the service user with mode 0700. Use a canonical absolute path with trusted ancestors. Workers need the same volume, service identity, synchronized clocks, hard links, directory fsync and /proc/self/fd. Set host storage quotas and retention, keep files private and disable execution on the volume.
3. Set `MICROFIXD_FABRIC_ROOT` before service startup. Leave it unset to keep the tool unregistered. Drain outstanding work before disabling. There is no temporary storage fallback.
4. Explicitly include `sandbox_write_file` in the mission and task permissions. It is excluded from default grants. The normal tool endpoint can submit the following request using authenticated execution access and a fresh Idempotency-Key.

```json
{
  "tool_name": "sandbox_write_file",
  "arguments": {
    "filename": "summary.json",
    "format": "json",
    "content": "{\"checked\":true}"
  }
}
```

Use a single ASCII filename of up to 96 characters, starting with a letter or digit. Further characters may include dots, hyphens and underscores. Content appears in the durable request and approval record. Keep credentials and secrets out of it.

### Approval and verification

A separate administrator decision is required even on an otherwise preauthorized mission. Review the exact content, filename and format in the mission detail before deciding on the request hash. The normal supervisor, peer review policy, mission lease and single-use `spine_start_tool` claim apply. The kernel checks the consumed decision and original subtask and derives the contract on the server.

The physical filename is a hash of tenant, mission, task and subtask followed by the approved name. The worker stages the bytes, checks oversight, lease, run, expiration and the five-second publication deadline, then creates the destination without replacing any existing entry. Staging failure removes the temporary file during normal unwinding. The readback checks the bytes and SHA-256 digest. JSON requests require a parse. The memory limit covers write and comparison buffers. The host enforces process-wide resource isolation.

The candidate carries the approval actor, scope, request hash, execution ID and evidence references. A separate read of the published file must agree before supervisor review and `spine_finish_tool`. The standard artifact, evaluation and learning pipeline determines mission completion. A file receipt only establishes the specified file effect.

### Recovery

A replacement worker checks the persisted request, approval, scope, receipt and file before reusing a successful tool run. Missing, changed or uncertain evidence stops the subtask for review. Filesystem and database commits are separate. A crash can leave a running claim or an orphaned staging file. If an outcome cannot be certified, the worker attempts to park the claim with its candidate for review. A lost lease or unavailable database leaves the original start in place. Neither path automatically repeats the effect.

Inspect the tool run, exact approval, event journal and disk contents before using the administrator reconciliation endpoint. A candidate retained under an uncertain run is evidence for review only. Reconciliation checks the receipt and current bytes again. If evidence cannot establish what happened, leave the claim unresolved. Never invent an execution ID or completion time. There is no automatic deletion of published files. Preserve evidence and handle any compensating removal through the storage operator.

## Isolated adapter

The existing internal `executeSandboxWrite` primitive retains process-local deduplication for trusted, non-mission fixtures. It rejects human approval IDs as a substitute for a durable decision. It accepts canonical relative paths in pre-provisioned service-owned directories, including nested targets. Its replacement semantics do not apply to mission outputs. The mission path uses the database ledger and create-only publication.

## Checks

Run `node --import tsx --test tests/kernel-fabric-phase1.test.ts tests/spine-sandbox.test.ts`, then `bash scripts/verify-production.sh`. Run `supabase/tests/execution_spine.sql` and `supabase/tests/spine_sandbox.sql` against a disposable migrated PostgreSQL database with Supabase roles. Browser, database and worker tests do not establish live deployment.
