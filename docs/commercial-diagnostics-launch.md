# Microfixd Commercial Diagnostics Launch Contract

## Objective
Ship the smallest safe, payable, end-to-end remote diagnostic service by extending the existing automotive case workflow rather than creating a parallel product.

## Launch product
**Microfixd Assisted Diagnostic Review**

The initial product is a human-reviewed diagnostic evidence analysis. It is not autonomous repair authorization, remote vehicle control, ECU programming, calibration, key service, or a guaranteed diagnosis.

## Initial offers
- Single Case: $79, one submitted vehicle case, one written reviewed assessment.
- Technician: $99/month, maximum 3 active cases and 5 completed case reviews per billing period.
- Shop: $249/month, maximum 10 completed case reviews per billing period.
- Additional and specialist-level work requires a separately approved case.

Limits are commercial policy defaults and must remain configuration-driven. Do not expose unlimited plans while human review is required.

## Existing spine to preserve
- `server/automotive/schemas.ts`
- `server/automotive/workflows/diagnosticWorkflow.ts`
- `server/automotive/torquelogic/stateMachine.ts`
- `server/automotive/database/repository.ts`
- `server/automotive/blackbox/eventStore.ts`
- `server/automotive/automotiveRouter.ts`
- `src/automotive/AutomotiveWorkspace.tsx`

## Required commercial state machine
`draft -> payment_pending -> paid -> intake_submitted -> safety_review -> evidence_review -> analysis_ready -> technician_review -> needs_customer_data | approved -> delivered -> outcome_pending -> closed`

An automotive technical state such as `needs_evidence`, `testing`, `repair_recorded`, or `verified` remains separate from the commercial state. Payment status must never imply diagnostic validity.

## Required records
### Customer
- id
- tenantId
- name
- email
- phone optional
- consentVersion
- createdAt

### Commercial case
- id
- tenantId
- customerId
- diagnosticCaseId
- offerCode
- commercialState
- paymentProvider
- paymentReference
- amountAuthorized
- currency
- assignedReviewer
- submittedAt
- deliveredAt optional

### Intake
- customer complaint in original words
- onset and operating conditions
- driveability and safety responses
- prior diagnoses and repairs
- battery, collision, programming, and modification history
- DTCs
- customer declarations

### Evidence artifact
- id
- caseId
- storage key
- original filename
- media type
- byte size
- checksum
- uploadedBy
- createdAt
- classification

Never overwrite an original artifact. Derived text, normalized values, and AI analysis must reference source artifact IDs.

### Review decision
- reviewer
- decision: approve | modify | request_more_data | reject | escalate
- diagnostic scope
- facts
- reported claims
- hypotheses
- contradictions
- unknowns
- next tests
- safety notices
- approvedAt

## Blocking safety rules
- No customer report is deliverable without explicit reviewer approval.
- Safety hazards route to review and block ordinary test recommendations.
- Missing evidence may produce a data request, not a forced diagnosis.
- Reports distinguish verified measurements, customer reports, third-party claims, inference, and unknowns.
- No repair candidate is represented as confirmed without recorded tests and reviewer approval.
- No vehicle write, programming, coding, key, immobilizer, or calibration action exists in this launch path.

## API closure surface
- `POST /commercial/checkout/session`
- `POST /commercial/webhooks/payment`
- `POST /commercial/cases`
- `POST /commercial/cases/:id/intake`
- `POST /commercial/cases/:id/artifacts`
- `POST /commercial/cases/:id/submit`
- `GET /commercial/cases/:id`
- `POST /commercial/cases/:id/review`
- `POST /commercial/cases/:id/data-request`
- `POST /commercial/cases/:id/approve`
- `GET /commercial/cases/:id/report`
- `POST /commercial/cases/:id/deliver`
- `POST /commercial/cases/:id/outcome`

All mutating routes require authenticated tenant context, idempotency keys, authorization checks, immutable audit events, and optimistic concurrency or equivalent replay protection.

## Launch UI
### Public
- Product scope and exclusions
- Single-case purchase
- Account creation/sign-in
- Guided intake
- Evidence upload
- Case status
- Data request response
- Report access

### Operator
- Paid/unsubmitted queue
- Submitted queue
- Safety review queue
- Evidence completeness panel
- Diagnostic case workspace
- Reviewer decision panel
- Report preview
- Delivery action
- Outcome capture

## Deployment dependencies
- Production database and authentication
- Private object storage with signed access
- Payment provider checkout and verified webhooks
- Transactional email provider
- Hosted application/API with health checks and TLS
- Error monitoring and structured audit logs
- Terms, privacy notice, consent, refund/cancellation policy, and service-scope disclaimer reviewed for the operating jurisdiction

## Definition of commercially available
A release is commercially available only when an automated acceptance test proves:
1. A new customer can pay.
2. A verified payment creates exactly one entitlement.
3. The customer can submit one isolated case and upload evidence.
4. Original evidence remains retrievable and checksum-stable.
5. A safety flag blocks ordinary progression.
6. Insufficient evidence creates a targeted data request.
7. A reviewer can approve or reject the analysis.
8. No report is available before approval.
9. The delivered report belongs only to the correct customer and tenant.
10. Duplicate webhooks and requests do not create duplicate cases, charges, or delivery.
11. Restart recovery preserves state.
12. Every state transition and reviewer decision is auditable.

## Fast-path implementation order
1. Add commercial schemas, migrations, and repository.
2. Add private artifact storage and provenance.
3. Add checkout, webhook verification, entitlements, and idempotency.
4. Add customer intake and case submission.
5. Connect submitted commercial cases to the existing `DiagnosticCase` workflow.
6. Add reviewer approval and data-request gates.
7. Generate a customer-facing HTML/PDF report from approved structured content.
8. Add delivery and outcome capture.
9. Add end-to-end acceptance tests and production verification probes.
10. Deploy one production instance and run one paid golden-case transaction.

## Explicit non-goals for first revenue
- Autonomous unattended diagnosis
- Unlimited case plans
- OEM repair-information redistribution
- Direct OBD customer connectivity
- Remote control or programming
- Multi-location enterprise administration
- Model fine-tuning from unverified cases

## First failure point
The first likely commercial failure is an incomplete payment-to-entitlement-to-case chain. This must be solved before adding more cognitive organs or control capabilities.
