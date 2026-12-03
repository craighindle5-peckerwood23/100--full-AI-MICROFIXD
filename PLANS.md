# Active plan — dependency resilience migration

Authorized scope: GitHub MCP validation boundary and repository dependency governance. Base: main 5bb3ed35cb452708c860891094c1bb8ca9ed91a6. No main merge, production deployment, or protected boundary alteration is authorized.

| Phase | Target | Evidence/status |
|---|---|---|
| P0 | Hono security patch isolation, keep Zod 3 | Branch fix/dependency-resilience-hono-security, commit 81bf2f2c8b067cd5e015fb7c5a6c0b2961e97976; MCP and production/spine workflows passed (47151162102, 47151162092) |
| P1 | Canonical contracts for existing 22 MCP tools | Candidate in this branch; verify behavioral parity |
| P2 | Validation interface + concrete Zod implementation | Candidate; verify defaults, validation, error translation, serialization |
| P3 | MCP protocol adapter | Candidate; verify HTTP, stdio, auth, tool discovery and session behavior |
| P4 | Dependency classification + migration gate | Candidate policy, negative tests and workflow; full CI evidence pending |
| P5 | Separate Zod 4 MCP migration | Blocked until boundary validation; dedicated migration branch |
| P6 | Negative governance/contract tests | Negative contract, import-boundary, governance and MCP session tests added; full evidence pending |

Acceptance: 100% contract and critical spine tests; zero forbidden imports in migrated modules, protected boundary violations, unauthorized major merges, unresolved critical failures; no observed affected-capability regression. Do not claim completion based on compilation. Record exact CI commit/results and blockers before human review.

Standalone integration uses its own rootDir, NodeNext rootDir=src and lockfile. Keep new canonical contracts inside that package until shared packaging can be independently justified; no repo-wide workspace conversion. Existing root application validation consumers are not migrated by this bounded change.
