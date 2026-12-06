# Commercial Diagnostics Gap Map

## Already represented in the repository
- Tenant-scoped automotive records
- Vehicle and diagnostic case schemas
- DTC validation and safety hazard classifications
- Evidence retrieval and hypothesis generation
- Diagnostic test selection
- Technician-entered observations
- Repair and verification state transitions
- Optimistic revision conflict handling
- Case event ledger
- Authenticated automotive routes
- Operator automotive workspace
- JSON diagnostic report export
- OBD-origin case pathway
- Build, test, boundary, release-evaluation, and production-verification scripts

## Blocking gaps
### Commerce
- No verified payment-provider integration found
- No product/price catalog
- No checkout session
- No signed payment webhook processing
- No entitlement or case-limit enforcement
- No cancellation/refund state

### Customer workflow
- Existing workspace is operator-oriented
- No public customer intake
- No customer case dashboard
- No customer data-request loop
- No delivery acknowledgement

### Evidence
- Current case creation accepts complaint, DTCs, and hazard categories
- No commercial evidence-artifact model
- No private file-upload workflow
- No artifact checksum/provenance chain
- No extraction/normalization review queue

### Human approval
- Technical observations require technician confirmation in defined transitions
- No explicit customer-report approval state
- Existing report endpoint exposes the stored case rather than a curated approved commercial report

### Operations
- No commercial support queue
- No transaction email integration verified
- No billing reconciliation dashboard
- No measured turnaround or workload capacity controls
- No production golden-transaction test

## Architecture decision
Extend the existing automotive domain with a separate commercial orchestration layer. Do not add payment fields directly to `DiagnosticCase`, and do not replace the automotive technical state machine with a checkout workflow.

## Minimum release boundary
The initial release may use external hosted checkout and manual customer acquisition, but payment confirmation, entitlement, case ownership, reviewer approval, report access, and auditability must be enforced by the application before it is represented as a self-service subscription.
