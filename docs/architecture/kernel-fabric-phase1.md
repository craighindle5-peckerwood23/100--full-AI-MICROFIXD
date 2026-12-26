# Microfixd Kernel/Fabric Phase 1

The Cognitive Kernel owns policy, risk, and authorization. The Execution Fabric checks the requested effect and returns a receipt.

## Sandbox file writes

The adapter accepts an R2 file-write contract from trusted internal code and checks authorization and expiry before committing the exact authorized path. The Linux worker must provision a canonical, service-owned root and parent directories. Keep the root and its ancestor path under trusted host control. Directory traversal uses open descriptors with symlink following disabled. A single temporary file is written and atomically replaces the requested file.

Supported success criteria are `file_content_matches` and `valid_json`. Supported failure criteria are `content_mismatch` and `invalid_json`. Evidence names are `sha256` and `json_parse`. The executor rejects custom preconditions and unknown validation requirements. The storage budget covers the UTF-8 payload for one write. The duration budget is checked before replacement. The host supplies any process-wide resource isolation.

Identical concurrent requests share one receipt. The authorization's execution limit applies across idempotency keys. A conflicting key is rejected. After an effect whose readback cannot be verified, the receipt records an unknown outcome and a replay returns that receipt.

## Scope

This adapter is an internal Phase 1 component. The ledger lasts for one process. Durable approval and replay protection for the production execution spine continue through their existing paths. Phase 2 adds durable sandbox receipts and restart recovery.
