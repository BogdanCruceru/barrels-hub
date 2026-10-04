# Project orientation: Barrel Hub and Report & Track

- Context status: MAINTAINED
- Last context review: 2026-10-04 (Commercial close-out only)
- Repository source of truth: YES
- ChatGPT Project Sources require refresh after relevant repository changes.

The real repository and infrastructure state override historical values recorded in documentation.

This is the master orientation for humans, Codex and ChatGPT. Permanent engineering rules live in [AGENTS.md](../AGENTS.md). Approved future architecture below is a product decision, not a claim that its implementation or infrastructure already exists.

## Product and workflow

Barrel Hub is an existing operational workflow application for organizations with physical locations and operational teams. Extend the working application; do not rebuild it from scratch. The Product Owner is not a programmer: explain outcomes, risks and decisions in plain language.

Core workflow: problem/request → assignment → responsible person and deadline → explicit takeover → execution → blockage and follow-up when necessary → evidence → completion → management verification → closure.

Requests include problem reports, approval requests and suggestions. Tasks carry execution, deadlines, responsibility, blockage and evidence. Linked approvals can require fulfillment Tasks and affect completion gates. Resolution, management verification and administrative closure are distinct; administrative closure does not prove successful fulfillment. Inbox/notifications and scoped reports/exports support follow-up.

## Roles and authorization

- Executive/Administrator: the existing code role is `EXECUTIVE_MANAGER`, not a separate Administrator role. It administers users and organization catalogs and has operational/reporting authority only where the applicable backend policy grants it.
- Location Manager: management authority uses an active location-wide Management Scope.
- Division Manager: management authority uses an active exact Location + Division scope where the endpoint permits it.
- Staff/executors and functional roles: work eligibility and actions depend on current identity, location access, assignment, memberships and endpoint rules. Functional roles are not Division identities.
- Membership = work/assignment eligibility. Management Scope = management authority. Neither replaces roles or `users.location_ids`; empty location access never means global access.

Backend authorization is mandatory. Task read, Task writes, Request management, approvals, assignment and reporting have separate policies. New Task approvals use server-owned Executive-first routing; stored legacy Division-authority approvals keep their explicit rules. See [permissions](PERMISSIONS.md) and the current [Task](../apps/api/src/authorization/task-read.policy.ts), [Request](../apps/api/src/authorization/independent-request.policy.ts) and [approval](../apps/api/src/work-requests/linked-approvals.service.ts) implementations.

## Codebase and instances

The monorepo contains [React/TypeScript Web](../apps/web/package.json), [NestJS/TypeScript API](../apps/api/package.json) and [shared contracts](../packages/contracts/src/index.ts). Deployment uses Railway; application persistence uses PostgreSQL and attachments use separate Object Storage. PGlite/memory development modes are not proof of hosted PostgreSQL behavior.

The approved commercial evolution is **Report & Track**, using one codebase with separate deployments, databases, Object Storage, secrets, domains and brand profiles. Existing Client Production keeps its legacy presentation until a reviewed, explicitly promoted change. Development/Test is separate; a provider environment named `production` does not establish its business classification. Report & Track Commercial has the dated checkpoint evidence below; future customer Production instances remain separate intended targets, not existing resources certified by these documents.

The Commercial Clean presentation target starts with one Executive/Administrator, zero active operational Locations, three inactive legacy technical Location rows, and no Divisions/mappings/memberships/scopes or operational data. The inactive seeds remain after normal v1-v16 initialization and a separate Administration deactivation step. Configure the customer's real organization together, then create the first scenario. Never populate it from a Client Production backup or enable demo users. See the [exact baseline and implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md).

Administration → Organization → Locations shows only active Locations, with no inactive cards, counts or reveal/reactivation controls. If none are active, it shows “Nu există locații active.” and allows Location creation; active Locations remain editable. This is generic presentation behavior for all brands; it does not remove records, alter backend capabilities/access or change the Home empty-catalog prerequisite.

Commercial Clean v1 presentations are Product Owner/operator-controlled. Prospect self-service accounts, unattended trials and unrestricted public prospect access are not approved; they require a separate Product Owner decision and authentication/security review. This rule does not redesign authentication or claim implemented access controls.

## Accepted current Commercial release — 2026-10-04

Commercial `commercial/simple-supabase` is deployed and Product Owner manually accepted at API/Web SHA `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`, schema v18 after normal v16 → v17 → v18 migration. Manual Supabase verification **43/43 PASS**, including LEGACY provenance, historical timestamps, constraints/indexes/security and zero checked orphans. API/Web SUCCESS, health/root/current JS HTTP 200, persistent PostgreSQL. Report & Track branding, renewable auth and public API routing preserved; attachments, S3 and demo users remain disabled.

The approved pre-upgrade boundary is `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405`: v16, isolated restore PASS, 7/7 checksums PASS, encrypted archive/local–Drive hash match preserved, explicit NO-STORAGE scope. Session-only variance (refresh tokens 18 versus 21) was accepted, not business-data drift. Restore needs separate explicit authorization and can lose newer writes; schema downgrade is not normal rollback. Old-code startup/read passed, not exhaustive write certification. See [accepted release](COMMERCIAL-V18-RELEASE-PREPARATION.md) and [recovery](BACKUP-RESTORE.md).

Earlier records below remain dated history, not current Commercial SHAs. This documentation work uses supplied acceptance evidence without live access; Project Sources refresh remains pending.

## Historical Commercial recovery checkpoint — 2026-09-17

The following “current/preferred” wording describes that date only; the approved recovery boundary is now the 2026-09-22 checkpoint, while the accepted application is v18 as recorded above.

The Commercial branch is `commercial/simple-supabase`. Its verified application/recovery source baseline for this checkpoint is `c098b3f10d7c5d95ce6ac2c6b4d50d8d9750295f`, schema v16. Its deployed Web SHA is `f8095d5ad816008c62d2e51b3de2b483452a12df`; its deployed API SHA is `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

The current preferred Report & Track Commercial recovery checkpoint is `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260917-104436`, **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED**. Source archive, Git bundle and PostgreSQL dump verification; isolated restore; application-aware verification; and zero unexplained aggregate differences all passed. Storage was empty, so no binary Object Storage backup was required for this checkpoint. Checksum and checksum-sidecar verification, ACL/security evidence and preservation of earlier Commercial checkpoints all passed.

The associated local encrypted archive is `report-track-commercial-recovery-20260917-104436.7z`, using 7zAES; its local 7-Zip test passed with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not claim independent Drive hash verification, Drive restore testing, or provider backup/PITR certification.

### Historical Commercial recovery checkpoint — 2026-09-16

At that date, `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260916-192903` at `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` was the preferred **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED** record. Its source archive, Git bundle, v16 PostgreSQL dump, empty Storage result, isolated restore, zero aggregate differences, application-aware verification and 18-artifact checksum evidence remain preserved as historical/fallback evidence. The 2026-09-12 checkpoint remains the earlier historical, not-restore-tested fallback.

**Production visual acceptance after `254b286`: PASS**, reported by the Product Owner for the [Organization and Inbox controls](REPORT-TRACK-COMMERCIAL-CLEAN.md#commercial-checkpoint-and-visual-acceptance--2026-09-12). Earlier dated candidate/Slice source-only and acceptance-pending records remain historical; this later evidence supersedes them only for the checks explicitly recorded.

### Historical Commercial recovery checkpoint — 2026-09-12

On `commercial/simple-supabase`, local source and remote both matched `254b2862d45aa186f91c8bc67d4c22b20eab27f0` at that checkpoint. Status: **VERIFIED LOCAL RECOVERY CHECKPOINT — NOT RESTORE-TESTED**. The [historical backup record](BACKUP-RESTORE.md#report--track-commercial-checkpoint--2026-09-12) preserves its local path, verified tracked-source archive, full branch-history bundle, PostgreSQL custom dump, migrations 1–16, 17 application tables and checksum PASS. No object backup was required at that checkpoint; credentials/secrets remain separately held. The Product Owner-reported encrypted 7z copy remains historical custody evidence and is not a database restore test.

## Simple commercial candidate

**Product Owner decision, 2026-09-11:** `commercial/simple-supabase` is a local development candidate based on `789fabf59f9effbd819123a09e398779e5d4e51f` (accepted Slice 1, schema v16). It retains the approved independent Web guidance/access-refresh and branding product updates. Original feature test/deployment records are historical evidence, not proof of this recombined candidate or a new deployed SHA.

Commercial provisioning will use a new isolated Supabase project and the ordinary PostgreSQL application path. CLEAN initialization/provenance, `DATABASE_PROVIDER_PROFILE`, `supabase-clean-v1`, managed provider fingerprinting/certification, dedicated managed application-role verification and CLEAN-only First Administrator bootstrap are abandoned for this candidate. The previous work remains preserved on `feature/supabase-real-fingerprint-complete` at `ed82d21843ac7083c2cda5ad73401748a27dc057`; it is not merged here. This is a development branch, not a permanent customer-specific code fork.

The existing v1-v16 startup/migrations remain unchanged. Three legacy Location seeds and their startup checks remain; inactive seed rows pass subsequent startup verification. The [first-Executive operator command](FIRST-EXECUTIVE-OPERATOR.md) now creates the single initial account through existing identity/audit services on an already initialized empty v16 database, without migrations, seed changes or a public endpoint. At the 2026-09-11 source checkpoint, it was locally validated and awaiting review/hosted execution; the later commercial checkpoint above records the observed installation state. After provisioning, the operator logs in and deactivates BP/RN/CP using existing Administration. No cloud resources, live SQL, push or deployment are authorized by this source work. Existing instance isolation, backend authorization, operator-controlled presentation and separate customer Production rules remain in force.

## Slice 1: operational Location catalog

**Implemented in Slice 1:** PostgreSQL/PGlite operational Location existence and listing use persisted organization data through the existing repository. New active Locations created in Administration can participate in Request creation, assignment/assignee lookup and scoped filters/reports when the actor has explicit legitimate location access and satisfies the applicable backend policy. Creating a Location grants no access automatically; empty access returns zero operational Locations. Inactive/nonexistent Locations are rejected for new work where required, while historical read/replay policies remain unchanged. See the [runtime architecture](ARCHITECTURE.md#organization-and-work).

**Historical pre-provisioning follow-up:** review and separately authorized target execution of the first-Executive command, manual seed deactivation, and hosted acceptance of the integrated product were pending at the 2026-09-11 source checkpoint. The 2026-09-12 commercial record above supplies later installation and scoped visual evidence. Slice 1 leaves database initialization unchanged; the later operator command preserves that behavior. See the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps).

Slice 1 source and tests were verified on **2026-09-09** on `feature/report-track-location-catalog`, based on `3ad6fc168acde1015954ec8829cc8aac94d097ad`. Development/Test promotion to `e84673bbacf6998c1be4251917e6925ff59a46ac`, successful API deployment and Product Owner manual acceptance are now recorded in the [dated Slice 1 close-out](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Web deployment was skipped for that promotion; the existing Web remains successful. This is not Client Production or Commercial Clean deployment evidence.

## Slice 4: Commercial Clean Start UX

**2026-09-10 — IMPLEMENTED / LOCAL TESTS PASS; NOT PROMOTED.** The isolated `feature/report-track-clean-start-ux` branch starts at approved shared source `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`. [Slice 4](SLICE-4-CLEAN-START-UX.md) adds one Executive Home card after a confirmed empty Administration Location catalog, contextual organization/user guidance and a compact Create Request view after confirmed empty authorized Location options. Failed reads are unknown, never empty. Guidance derives from persisted responses, without a wizard, new route, progress flags or CLEAN/LEGACY frontend flag.

The [R1–R3 corrections](SLICE-4-CLEAN-START-UX.md#r1r3-freshness-corrections) reject superseded catalog/editor responses and derive empty guidance only from the latest successful current-context load. Create Request retains the same user's draft Location through transient revalidation failure while submission remains blocked; retry preserves an authorized choice or requires explicit reselection if access was removed. A different principal cannot inherit that Location draft. The original reviewed implementation commit remains preserved; these are local corrections, not runtime acceptance.

The subsequent [Organization recovery correction](SLICE-4-CLEAN-START-UX.md#organization-conflict-recovery-correction) checks a mutation's captured session/read-generation eligibility before starting conflict recovery. Obsolete callbacks cannot supersede newer pending or successful reads, apply loading/error state or finalize newer work. Current recovery still reloads, with an actionable retry on failure. This fix is local to Organization; shared guard, Users and Create Request production code are unchanged.

After an explicit own-Location access save, the Administrator can choose **Reîncarcă accesul**. The existing authentication restoration verifies the principal with the server; no local access grant is inferred. A transient reload failure preserves the confirmed save and last verified session view with retry. Invalid sessions use existing authentication handling. Membership and Management Scope remain separate, backend authorization is unchanged, and server-authorized personal/history records remain visible under existing policies.

After the Organization recovery correction, Web typecheck/build and two full Web runs passed (61 files, 1006 tests each), including nine new recovery cases and retained R1–R3/failed-Division-create coverage. No API, contracts, migration, environment or dependency changes were needed. The repository has no configured real-browser acceptance tooling; mounted tests and responsive CSS review do not prove browser geometry. Desktop and 320/360/390px manual acceptance remain pending after separately authorized promotion. No live database, Client Production, Storage or hosted configuration was accessed or changed; this source work is not Development/Test runtime PASS or Commercial provisioning evidence.

## Slice 5: product branding profiles

**2026-09-10 — IMPLEMENTED LOCALLY / PRODUCT OWNER REVIEW PENDING.** From shared base `88552330359abff6e9785b836dc1538d8d35461f`, [Slice 5](SLICE-5-BRANDING-PROFILES.md) adds `barrel-hub` and `report-track` presentation profiles. Web build-time `VITE_BRAND_PROFILE` and API startup `BRAND_PROFILE` are non-secret exact selectors. Missing preserves Barrel Hub; explicitly invalid values fail. API consumption is limited to XLSX filename prefixes and rejects invalid configuration before normal database/worker startup hooks.

Barrel Hub retains its naming variants, artwork, warm palette and layout. Report & Track has the approved logo, separately generated icons, limited navy/blue/green tokens, a compact authenticated header using a transparent PNG derived locally from the supplied original beside the signed-in user's name, and unchanged light Login/recovery artwork. HTML, PWA and Web-worker push use the same selected Web profile. Existing Home/workflows/navigation, auth, authorization, contracts, technical identifiers and database/Storage behavior remain unchanged; no migration or new dependency.

Development/Test remains the Barrel Hub baseline by default. During the original Slice 5 source work, no live variables, Railway, Client Production, database or Storage were accessed or changed; no push/deployment occurred, and Commercial Report & Track was not yet deployed. The later commercial checkpoint above records scoped hosted acceptance. Local tests and source are distinct from hosted/manual acceptance, especially installed-PWA updates and exact mobile geometry. The [instance registry](INSTANCE-REGISTRY.md) retains separately verified deployed SHAs.

## Verified source observation and historical differences

Repository inspection on **2026-09-09**, after fetching origin, verified the Development/Test source `origin/feature/task-deadline` at **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`**. This is the original documentation source observation, not an evergreen latest SHA or a live deployed SHA. No live infrastructure was inspected during that original documentation task; later verified Development/Test source and deployment evidence is recorded separately in the [instance registry](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Other instances remain UNVERIFIED.

The earlier Client release audit used `codex/client-v16-20260908` at `17037fa9161b728ee3050a0c23a81d00cb7e1459`. Its file tree matched the Development/Test source, but its commit history was different. It was not selected as this documentation base.

Historical records remain intact:

- [PROJECT-CURRENT-STATE.md](PROJECT-CURRENT-STATE.md) records an earlier technical gate with manual sign-off and a real Development/Test backup pending. Its branch/phase labels and test counts are dated evidence.
- A later closeout on `origin/docs/manual-testing-stabilization-closeout`, commit `c139cf9f3f94a8280bbf80198b9637190ba056f4`, records manual stabilization closed and a completed Development/Test database backup for the application checkpoint above. That documentation commit is not an application release. Its file is not present on this source line; inspect it without switching branches with `git show c139cf9f3f94a8280bbf80198b9637190ba056f4:docs/manual-testing-stabilization-closeout-2026-09-07.md`.
- That later backup evidence does not establish a binary Storage backup, a restore test of the real archive, or current backup coverage. Do not erase earlier dated evidence or treat any of it as current Production verification.
- [ARCHITECTURE.md](ARCHITECTURE.md) describes the database-backed operational catalog alongside unchanged legacy v12 seed/startup requirements. The simple commercial candidate uses the bounded first-Executive operator command followed by manual seed deactivation; it excludes CLEAN initialization and provider fingerprinting.
- The older [permission matrix](PERMISSIONS.md) and numbered planning documents need current endpoint code and the later executive-first rules alongside them. They do not authorize broad manager access or new functionality.

## Safe development and deployment

Verify the approved source, branch, SHA, tracking state and working tree before implementation. Verify the logical target, actual deployed service SHAs, schema, configuration and isolation before any separately authorized deployment. Never infer Client Production state from a source branch, historical record or another instance. Important infrastructure-dependent actions require safely verified current evidence; documentation-only work does not require a live connection.

### Development/Test first

All new features, bug fixes, stabilization work and behavioral changes must be implemented and validated in Development/Test first, even when the issue was discovered in Client Production or another customer instance.

Client Production and customer instances must not be used as experimentation or first-validation environments. Investigation of a production incident may use read-only evidence from that production instance, but the fix itself must be developed and tested in Development/Test first.

After Development/Test acceptance, the exact approved change may be promoted separately to Commercial and/or Client Production only through an explicitly authorized, verified and rollback-capable promotion.

An emergency production hotfix may bypass the normal sequence only when explicitly authorized because waiting for the normal Development/Test cycle creates a greater operational or data-safety risk. The hotfix must still be reproduced, tested and reconciled back into Development/Test immediately afterward.

Follow analysis → plan → isolated branch → implementation → focused tests → full relevant tests → review → commit → later controlled deployment. Review automatic deployment triggers before pushing. Keep Client Production promotion separate from Commercial infrastructure work. API startup runs migrations; running it against a live database is not a read-only inspection. Destructive work requires impact inspection, backup and rollback/recovery planning. Never expose secrets.

## Proven path first

Before designing a workflow, script, provisioning method, deployment procedure, recovery process, database operation or operational workaround, determine whether the same or a substantially similar task has already succeeded in this project. **Reuse the proven working path by default.** Use this priority order:

1. Known working project path.
2. Smallest safe adaptation of that path.
3. New procedure.
4. New architecture.

Do not replace a proven workflow because another method is technically possible, appears more elegant or is easier to invent from scratch. Before deviating, explicitly state the concrete blocker, why deviation is necessary, additional risk, additional complexity, expected additional time and rollback/fallback. **Without a concrete blocker, do not deviate.**

If a supposedly simple operation encounters more than 1–2 unexpected tooling, environment or mechanical problems, **STOP** trying variants and reassess. Re-check previous project runbooks, repository history, existing deployment configuration, actual infrastructure and the prior successful operating procedure within the authorized scope. Reuse the established path unless a demonstrated blocker requires deviation.

Debug through **SYMPTOM → EVIDENCE → ROOT CAUSE → SMALLEST FIX → VERIFY**. A failed first attempt alone does not justify changing the workflow or architecture.

Before important operations, verify the actual repository, branch, HEAD, working tree, deployment state, database state and relevant configuration for the authorized target. Real code and infrastructure override stale documentation or old AI conversation context. Confirm a proven path against current real project state before reuse; never copy stale procedures blindly. Documentation-only work does not require live infrastructure access.

### Manual-operation simplicity

Do not ask the Product Owner to manually reproduce infrastructure behavior when an existing project tool, deployment platform, script or proven workflow already performs the operation safely. Prefer existing project automation over long manual terminal procedures. If a proposed manual procedure is more complicated than the previously successful project procedure, **STOP and justify the deviation before continuing**.

When an operation has already succeeded through the project's deployment/infrastructure workflow, reuse it; do not invent a parallel local/manual workflow without a concrete blocker.

## Time / cost control gate

Apply this gate together with **Proven path first**. **For every technical operation or user action requested from the Product Owner, communicate an estimated duration before the step starts**, even when the operation is small. Use a simple range such as **1–2 minutes**, **5–10 minutes** or **15–30 minutes**. When several steps form one workflow, also give an estimated total duration when useful. If the estimate changes materially while working, state the revised estimate and why.

Apply this gate together with **Proven path first**. Before recommending or starting work likely to exceed approximately 20–30 minutes, establish and communicate to the Product Owner:

1. The exact problem.
2. Why it needs to be solved now.
3. The expected benefit.
4. The risk if deferred.
5. The estimated duration.
6. The maximum time budget.
7. Concrete success criteria.
8. The stopping condition.
9. A simpler fallback.

Explain whether the expected benefit justifies the time/cost before starting. At the time budget or stopping condition, or after approximately 1–2 meaningful unsuccessful analysis/fix/review cycles, **STOP and reassess**. Do not continue open-ended investigation loops or move from mechanism to mechanism without resolving the concrete blocker and reconsidering the proven path or simpler fallback.

Engineering priorities remain data protection → security → correctness → rollback → stability → simplicity. Security work must remain proportional to actual product risk and commercial value. **Time and cost are explicit engineering constraints; a technically possible investigation is not automatically justified.** These operating rules do not waive safety requirements, unresolved blocking findings or separate target-specific authorization for database, infrastructure, push or deployment actions.

For short steps, the minimum required time communication is the **estimated duration**. For longer, risky or multi-stage work, include the full control gate above. Do not hide uncertainty: estimates are planning ranges, not guarantees.

## Context maintenance and freshness

1. Repository documentation is a maintained snapshot, not a substitute for real-state verification. Keep verified implemented behavior distinct from approved future behavior.
2. When a verified material change affects product rules, architecture, authorization, database/schema, infrastructure, environments, deployment strategy, branding, Commercial Clean, backup/recovery or instance topology, update the relevant repository documentation as part of the same controlled workflow.
3. Before an important task is considered complete, explicitly report either **DOCUMENTATION UPDATE REQUIRED** or **DOCUMENTATION IMPACT: NONE**, with a short justification. Do not knowingly leave permanent repository documentation stale.
4. If implementation removes a documented limitation, update or remove the obsolete current-state statement after verification. Preserve dated historical records as history.
5. ChatGPT Project Sources are snapshots/copies of repository documents. Repository documentation remains the source of truth for those copies; real verified repository/infrastructure state remains authoritative.
6. After a committed material change to a document mirrored in ChatGPT Project Sources, remind the Product Owner to refresh that Project Source.

## ChatGPT Project Source Sync

Currently mirrored documents:

- [docs/AI-PROJECT-CONTEXT.md](AI-PROJECT-CONTEXT.md)
- [docs/INSTANCE-AND-BRANDING-ARCHITECTURE.md](INSTANCE-AND-BRANDING-ARCHITECTURE.md)
- [docs/REPORT-TRACK-COMMERCIAL-CLEAN.md](REPORT-TRACK-COMMERCIAL-CLEAN.md)

When any of these documents changes materially and the change is committed or promoted to the shared Development/Test source, remind the Product Owner to refresh the corresponding ChatGPT Project Source from the repository version. Refreshing the Project Source is a separate manual action; do not assume automatic synchronization.

## Detailed documentation

| Topic | Reference |
|---|---|
| Approved isolation and instance strategy | [Instance and branding architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md) |
| Commercial baseline and onboarding | [Report & Track Commercial Clean](REPORT-TRACK-COMMERCIAL-CLEAN.md) |
| Product profiles and approved visual integration | [Branding](BRANDING.md) |
| Deployment evidence and unknowns | [Instance registry](INSTANCE-REGISTRY.md) |
| Environment terminology | [Environments](ENVIRONMENTS.md) |
| Existing implementation and permissions | [Architecture](ARCHITECTURE.md), [permissions](PERMISSIONS.md) |
| Configuration names and operational checks | [Environment variables](ENVIRONMENT-VARIABLES.md), [troubleshooting](TROUBLESHOOTING.md) |
| Release, recovery and validation | [Release/rollback](RELEASE-ROLLBACK.md), [backup/restore](BACKUP-RESTORE.md), [test gate](MVP-TEST-GATE.md) |

## Commercial Ant Design close-out — 2026-09-22

Ant Design `6.5.0` with aligned `dayjs` `1.11.23` is the preferred Report & Track Web standard for new controls. The shared `TaskDeadlinePicker` is the standard for compatible editable date-time controls. Standard flows use `minuteStep=5`; blocked-task review scheduling explicitly uses `minuteStep=1`. Existing exact minute values, local-to-UTC conversion, validation, authorization, API payloads, confirmation/cancellation, clear/reset behavior, branding and PWA behavior remain preserved. Real-browser desktop/mobile acceptance remains required for popup geometry and focus.

Accepted Commercial release: branch `commercial/simple-supabase`, Web SHA `ba567824a6209d6a3791e93757717e3c44c7d514`, API SHA `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`, schema v16. The current checkpoint and explicit no-Storage scope are recorded in [BACKUP-RESTORE.md](BACKUP-RESTORE.md). The Commercial record does not certify provider-side Storage objects beyond the documented evidence.
