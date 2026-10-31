# EAUTHPROTOCOL recovery — verified DevTest API release, 2026-10-27

## Source and target

Approved source: work/database-pre-sql-recovery at 18818b663c69b187ca6bb013e3864070c2f9423a, including implementation f410af7e2bf0e4c77ab3280687c626223bd2e3eb. Existing Web source beb521e6b9daaae8a7960b523ff35f02e6d0d484 is an ancestor and has no Web/contracts change in this correction. Experimental 825d823 is not an ancestor. The four pre-existing dirty documents were preserved byte-for-byte and excluded.

Railway talented-wisdom / a7e9f609-19e0-43c6-bb00-0f2b0f3e6941 / production (logical Development/Test), environment d1e67287-4880-47c7-aae5-f98f48141298. API service c1bb2912-88df-49d1-9d47-d8de2338050c; Supabase ogjorcenpvkrknjvarve, verified schema v20.

## Publication and running-image evidence

A normal push created only the dedicated source branch. Other services follow owners-release, commercial/simple-supabase or the separate Web source pin; none follows the new branch.

No Railway work was pending. Source connection was staged for this exact environment, then reviewed: patch 60b5879e-2dd4-4fd7-9ab1-95f099bd1419 contained exactly two API changes (branch and pinned SHA), no variable/command/permission/region/Edge/network/Web change. It was committed once. No retry deployment or restart was executed.

Deployment a98b263b-e808-4cfc-9494-cfa118e37630 created 09:47:27 UTC, SUCCESS 09:50:12 UTC, source commit 18818b663c69b187ca6bb013e3864070c2f9423a. Build logs show contracts/API compilation and OCI image digest sha256:5aa9ac5bed16482ce217b1647b67952eefa81d5b0b9e48f0ccad7ab86957a34f. Railway settled LIVE status reports this deployment as the sole active API deployment, 1/1 running, zero crashed replicas/warnings/criticals/pending work. This is running-deployment/build identity evidence, not merely the configured source pin. No separate in-process binary SHA endpoint exists.

Web is unchanged: deployment 80d71670-4d68-4191-8689-42ee8215364a, SHA beb521e6b9daaae8a7960b523ff35f02e6d0d484. Public HTTP 200 still serves /assets/index-C7vI8RE2.js.

## Validation

Reused 204 prior passing local tests, API typecheck/build and eight distinct real PostgreSQL 17.11 cases, including actual refused TCP connections, no duplicate insert, lost acknowledgement after a real COMMIT, and real POSIX SIGTERM. See [implementation and integration evidence](DATABASE-PRE-SQL-RECOVERY-20261027.md). No broad test suite was repeated for release.

Before and after publication: live/ready/health HTTP 200; PostgreSQL/schema v20. Read-only snapshots: zero PENDING reassignment operations, zero PROCESSING Push deliveries, zero open tagged API transactions. These are bounded snapshots and do not certify every historical browser operation.

Existing authenticated managerial session survives reload against the new API. Inbox loads (0 actions, 1 unread informational message), Taskuri loads 43 tasks with existing default sort, Workload loads its valid empty intervention result. No task/request/read-status mutation was performed for validation. Browser console inspected: no warnings/errors. Runtime error-filter log searches for old and new API deployments returned zero entries in the checked windows; new API logs confirm successful application startup.

Push source/configuration/secrets are unchanged. Worker execution is positively observed: pg_stat_statements calls for its delivery-claim query increased 188624 -> 188626 from 09:53:26 to 09:54:27 UTC. No notification was sent as a test. External-delivery uncertainty, COMMIT/ROLLBACK and attachment protections remain unchanged. No attachment worker was enabled; existing settings remain in force. No hosted fault injection, SQL mutation, migration or secret read/export/rotation was performed.

## Isolation and rollback

Client Production remains API 16108e58-187c-4cad-816e-dccf7af71953 / Web 13dbe738-54c6-4b19-9083-647d3ca64da7, owners-release. Commercial remains API 5244ab84-6f7c-4f06-9a70-31794d048d66 / Web 4b01df3d-fcb1-49d7-89e5-7b02b785f487, commercial/simple-supabase. Identities were checked read-only before and after; no pending changes and no writes to either instance.

Previous API deployment b8529da6-7cb7-4ef8-9a14-0fb74e6c2ad4 / SHA 05c305d5ea5c66b57b27bd591219e06cf270eb8c still reports canRollback/canRedeploy=true after replacement. Use the official existing-build rollback only under the applicable authorization. No DB rollback is required; the prior code may again latch after an acquisition failure. No rollback executed. Never clear unresolved or replay uncertain operations to recover availability.

## Project Sources and documentation

UPDATED and read back after reload: CURRENT-STATE-2026-10-27.md and HISTORY-AND-MIGRATION-2026-10-27.md, replaced in their two existing logical slots. Inventory remains 16 sources / 9 free, the same nine structural and five historical sources retained. No new WORK source was added.

Originals downloaded from the actual Sources UI match previous consolidation copies. Backup directory outside Git: C:/Users/barte/.codex/visualizations/2026/10/22/01a162b2-ac48-7da1-a546-0b0265f19169/eauth-api-release-20261027/backup, with SHA256SUMS.txt. Original CURRENT-STATE SHA256 5702b0550373a57e0d35860eec23b236b853e54a85c572568b5b73b5008eba8e; HISTORY 4d1b1299888ea6e65405a592bc26c2582db8aebb7ef44e4beb3647c192529027. New sources were opened and new SHA/deployment/PENDING acceptance read back. Screenshot project-sources-verified.jpg records the saved CURRENT-STATE.

DOCUMENTATION UPDATE COMPLETED. Local mirror sources/ was not edited. The documentation-only commit recording this release is not the deployed application SHA.

## Limits and acceptance

ANDROID ACCEPTANCE: PENDING for this API release. Prior Android UX/PWA acceptance remains historical and valid for that Web version. Original Supavisor SCRAM root cause remains unconfirmed. Conservative protection after SQL submission can still close the release intentionally; automatic recovery is limited to proven pre-SQL acquisition errors. No production fault was injected to demonstrate recovery; evidence is local integration plus hosted health/smoke checks.
