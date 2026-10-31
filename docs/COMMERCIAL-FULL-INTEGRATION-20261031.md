# Commercial full integration — local candidate, 2026-10-31

This document describes a local review candidate only. It does not authorize a push, deployment, live migration, configuration change, or access to another instance.

The candidate combines Commercial source `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2` and accepted Development/Test source `ef323e859a961782b859a0b871447852e2a8b648`. Report & Track uses its own existing per-instance branding selectors, database, credentials, origins and infrastructure. Do not copy Development/Test values to Commercial. No existing Commercial account or credentials are modified by this local work.

The Organization screen follows Development/Test and shows inactive Locations with authorized reactivation. This differs from Commercial's previously accepted active-only screen. The transparent Report & Track header and brand-scoped styling remain.

A synthetic, isolated PostgreSQL test exercised LEGACY v18 → v19 → v20 and retained the v18 migration ledger and one synthetic audit record. This does not certify the actual Commercial schema, account, data, provider settings, Storage, notification delivery or rollback. No live migration was executed.

Before any separately authorized promotion, verify the actual Commercial target identity, schema and data including the administrator and login; obtain a current independent backup and verify an isolated restore; assess Storage, workers, Push and all feature flags; validate staged configuration and target-specific migrations on an isolated clone; and review access, health, rollback and deployment steps. The existing `migrate-devtest-v19`/`v20` commands are deliberately bound to Development/Test and must never be used against Commercial. Current API startup defaults to schema verification and rejects an older schema; deployment before the appropriate independently authorized migration would be unsafe. Restoring application code does not roll back a database migration.

The v16 Commercial recovery checkpoint in older documents is historical and is not a current backup. No readiness for deployment is asserted by this document.

## Local validation

Web: 1,287 tests passed, including the two local Chromium suites covering desktop/mobile workflows, decision comments, own-approval visibility and reassignment recovery. API: 2,134 tests passed in the broad run; 1,149 PostgreSQL-dependent cases were skipped there. A separate local PostgreSQL run passed six focused files for sessions, Task read authorization, approval decisions, assignment cycles, attention and v20 schema (240 cases), and the complete 57-case justification suite passed after its expectations were aligned with the already-accepted Push enqueue behavior. These do not establish external Push or Storage readiness.

The API authentication and session implementations and approval authorization are identical to accepted Development/Test; the Commercial operator-only v16 provisioning command remains guarded and is not a v20 account repair method. Administrator identity and login on the actual Commercial instance remain unverified until the separately authorized pre-deployment gate.
