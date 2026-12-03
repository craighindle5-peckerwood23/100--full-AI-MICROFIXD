# Microfixd build contract

Canonical repository: craighindle5-peckerwood23/100--full-AI-MICROFIXD.
The production workflow in docs/production-build-contract.md governs implementation and verification.
Read it before changing code. Preserve the UI scene graph, tenant isolation, durable Supabase state, and HITL controls.
Do not equate source files, wiring, or passing unit tests with verified live capability.

## Execution authority and planning
Read PLANS.md for the current authorized migration, phase order and acceptance gates. AGENTS.md governs how work is done; PLANS.md records what is being built and the evidence of its state. Neither authorizes protected-branch merges, deployments, test bypasses or changes to protected topology/wiring. Follow inspect → modify → test → repair → validate → human review. Work in isolated branches, preserve existing controls, and distinguish observed results from pending gates. Failed or unavailable validation blocks readiness. For dependency changes, preserve independent lockfiles, classify resolved direct and transitive changes, and require dedicated reviewed migrations for major upgrades. Security fixes receive expedited checks, never bypasses.
