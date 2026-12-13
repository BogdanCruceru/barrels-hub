# Common permissions · AI v3.1 and Share Target · 13 December 2026

Active authenticated accounts can use free-form semantic queries within their individual permissions and Management Scopes. H1 checks authority before each read and egress. H2 limits the projection to authorized approved fields. M1 validates the selection before reuse or display. Executive authority remains required for formal reports and Analytics. Share Target uses the active account and the destination's canonical publishing permissions. [Authorization and safeguards](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/03-roles-and-permissions.md#autorizare-ai-v3-și-share-target)

## Prior common permissions

# Common permissions · AI v2.2 · 13 December 2026

Formal reports and AI Analytics remain Executive-only. Saved Conversations and preferences belong to the active account. Revalidate access and hide protected content when authorization cannot be confirmed. H1, H2, M1, provider minimization, analytics thresholds, eligible manual Copy and Rule 14 stay in force. [Canonical permission and retention policy](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/03-roles-and-permissions.md#autorizare-și-confidențialitate-ai-v22)

## Prior cumulative permissions

# Common permissions — UX v26 · 10 December 2026

**`Role != Location access != Membership != Management Scope`**. Check exact active grants and explicit location access at each backend operation. EM and LM directly assign problems where their authority and eligible assignees apply. DM can opt out of the selected-by-default direct assignment within an exact location–division grant. Without a confirmed eligible assignee the reporting path stays available. A routed report can be triaged by the relevant division manager, with destination eligibility and authority checked again after redirection.

For RESOLVE, confirm current location access of the assignee in the same transaction. Preserve current scope revocation, independent Task and approval policies and participant-based Informări. Check REPORT attachment access at URL issuance. Executive-only Admin and Reports and the backend authority summary retain operation-specific boundaries. [Canonical policies](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/03-roles-and-permissions.md) · [AI handover](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/AI-ASSISTANT-UX-V26-HANDOVER-20261210.md)

## Prior cumulative source

# Common authorization · UX v25 · 8 December 2026

PDFs use the same parent request, location, Task, state, membership and participant rules as eligible photos. The backend checks the current authorized context at staging, publication and download. A conversation draft stays private to its author. Revocation prevents new signed reads. An already-issued read URL can remain usable for its 60-second lifetime. PDF content is private and served on demand with `private, no-store`. Informări keeps its separate participant rules. The photo/PDF limit and API access contexts remain isolated. [Attachment authorization](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/UX-V25-ATTACHMENTS.md#autorizare-procesare-și-stocare)

The consolidated request query preserves creator, role, location, management scope, related-request and projected-field behavior. A same-context in-flight Web read provides no permission extension. Client Production operational probes remain read-only under rule 14. [PERF-01 authorization](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/PERF-01-LOCAL-20261208.md) · [Canonical close-out](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/UX-V25-CLOSEOUT-20261208.md)

## Prior authorization and evidence

# Release B v23 · Informări permissions · 1 December 2026

An active colleague may select active recipients on the same instance. History, media, signed downloads and participant listing require active participation. Only the active creator may add people or see individual unread status. Members manage only their own read cursor, Mute and archive preferences. Executive role, work membership, management scope and reporting access grant no implicit Informări access. Delivery rechecks eligibility. Apply Client Production rule 14, including side effects of reads. [Repository permissions](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/03-roles-and-permissions.md#informări-în-release-b) · [Informări implementation](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-B-INFORMARI-v23.md)

## Earlier Project Source preserved in full

The dated records below retain their original scope. Use the release revision above for the accepted v23 baseline.

# Permisiuni și probe în Client Production — 30 noiembrie 2026

## Regula permanentă 14 — Client Production Protection

Client Production este un mediu operațional protejat. După release se verifică prin citire deploymenturile și SHA-urile, health, liveness și readiness, schema și integritatea, accesul autorizat la datele și fotografiile existente, configurația, securitatea, logurile și workerii. Verifică efectele fiecărui endpoint înainte de utilizare. Un GET poate scrie în audit, reînnoi o sesiune sau marca un element ca citit.

În Client Production sunt interzise conturile QA, locațiile, diviziile, apartenențele și ariile de management fictive, taskurile, sesizările, aprobările, conversațiile, comentariile, fotografiile, atașamentele, notificările Inbox și Push de test și orice alte date fictive. Sunt interzise modificarea datelor reale pentru testare, experimentele tehnice și automatizările care produc scrieri operaționale. Testele cu scrieri se execută în Development/Test, în Commercial fără clienți activi sau într-un laborator izolat.

Fiecare excepție necesită aprobarea distinctă, explicită și prealabilă a Product Owner, separat de autorizarea release-ului. Dacă au fost create accidental date QA, executorul oprește imediat scrierile, raportează exact înregistrările și efectele și solicită autorizarea remedierii. Înregistrările și auditul se păstrează. Nu se șterge nimic automat.

## Istoric documentar până la 29 noiembrie 2026

# Commercial v22 photo activation — 29 November 2026

Before a QA run, map each endpoint to the actor, current location access, assignment eligibility and management scope it actually requires. For the Commercial photo run the Staff actor performed the assigned work. A Location Manager for the isolated QA location assigned the independent report. An administrator with no operational locations could not perform that workflow. Keep both profiles scoped to the QA location, exercise authorized and denied reads, then deactivate the temporary accounts. Both Commercial QA accounts were deactivated. [Task photo QA record](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/TASK-CONVERSATION-PHOTOS-V22.md)

## Earlier Project Source preserved in full

# Common current permissions — endpoint-specific

Based on accepted repository policies/service implementation, not historical broad role matrices. The inspected Task-read, Task-management scope and workflow service blobs match across all three accepted application refs. Always reverify the endpoint when changing behavior.

## Separate authorization inputs

Role != Location access != Membership != Management Scope.

- EXECUTIVE_MANAGER is the code role behind Executive/Administrator labels; there is no separate Administrator bypass.
- users.location_ids is explicit access. Empty means no global operational/reporting access.
- Active exact Location + Division membership is assignment eligibility, with active identity/catalog/mapping and assignable-role checks. It grants neither management authority nor blanket reads.
- LOCATION_MANAGER scope is active exact Location, division_id NULL (whole Location).
- DIVISION_MANAGER authority uses active exact Location + responsible Division where the endpoint requires it; active Location/Division/mapping and current role/access are checked. A whole-Location scope cannot substitute.
- DEPARTMENT_MANAGER is an existing review role, not a Division identity or universal Request/Task grant.
- Mixed roles are evaluated explicitly; unrelated roles cannot unlock denied paths.

## Read/write matrix and distinct review contract

| Operation | Current authority / limits |
|---|---|
| Task read | Executive with access; LM active whole-Location scope; DM active exact canonical Task Division scope; current assignee; own independent source-Request Task under its specific policy. Active identity/Location access required. Membership alone grants no read. |
| Independent Request read | Reporter with access, Executive with access or LM active whole-Location scope. DM alone has personal reporter access, not broad management read. |
| Independent Request management / Problem Report assignment | Executive with access or LM active whole-Location scope through canonical Request policy. Do not substitute an older role-only helper. |
| Scoped Task reassignment/admin-close/resume-plan/blockage-review | Executive with access or DM active exact Task Location + Division scope. LM read does not grant these writes; unclassified DM Task denied. |
| BLOCKED clarification | Executive with applicable Location access or DM active exact Task Location + responsible Division scope, currently BLOCKED. LM/Department Manager/executor status alone denied. Same assignee CONTINUE or eligible reassignment does not broaden permissions. |
| RESOLVED CONFIRM_CLOSE / REOPEN | Existing operational review roles Executive, Division Manager, Location Manager, Department Manager with applicable Location access and lifecycle/concurrency checks. This legacy review contract is NOT replaced by the narrower Slice B exact Task-write-scope contract. It does not grant broader Task/Request reads or writes. |
| Follow-up | Executive with applicable Location access or DM active exact scope on BOTH predecessor and child responsible Divisions. LM/Department Manager/executor alone denied. Independent current unaccepted RESOLVED Problem Report only. |
| Assignee lifecycle | Current assignee + access + allowed state/explicit takeover conditions. Manager role alone does not execute assignee actions. |
| Task/Request reports/XLSX | Executive-only, allowed Locations; no all-Location access from empty scope. |
| Users/catalog/memberships/scopes administration | Executive-only; editing catalog does not automatically grant operational access. |

Self-review: assignee cannot REOPEN their own resolution. Existing Executive-only self CONFIRM_CLOSE exception remains; non-Executive reviewers cannot self-review. Follow-up preserves the corresponding Executive self-acceptance exception; a DM cannot review their own predecessor. Do not remove or extend exceptions by generalizing “manager”.

History reads follow existing Task-read policy independently of narrower clarification-write permission. Inbox notification/review authority does not imply a new Task read grant.

## Capability and assignment

Read-only follow-up-options first checks Task access, then current authority/lifecycle/supported scope. Returns only canCreateFollowUp and authorized responsibleDivisions { divisionId, code, name }; inaccessible Tasks retain existing not-found behavior. No Request payload or internal scope disclosure. Web derives visibility from capability; POST rechecks canonical actor/access/scope, child Division, assignee membership, due date and expected version. Options are not a permanent grant.

Assignee must be eligible for active exact Location↔Division and have current Location access/assignable role. Same or different eligible executor may receive follow-up. UI options cannot substitute for server validation.

## Linked approvals, files and selectors

New Task-linked approval authority uses server-owned Executive-first routing; legacy stored DIVISION decisions retain exact approval-Division scope. Executive alone is not a universal bypass of a Division approval policy. Fulfillment dispatch needs its own decision/eligible-assignee/Division checks; fulfillment is excluded from follow-up.

Attachment list/download enforce parent Request/Task access. Upload further requires appropriate owner/assignee, role/purpose and lifecycle. Knowing an ID or holding a hidden UI control is not authorization. Current assignee source-report access is not broad Request management.

Location selectors intersect active persisted Locations with stored actor Location access, including Executive. Division options follow active selected Location↔Division mappings. Inactive/unmapped options stay excluded. A user seeing fewer Locations/Divisions is not automatically a bug: compare catalog, explicit access and mappings first. Creating Locations/memberships/scopes is distinct from assigning access.

Backend validation is authoritative, including deadline rules. Memory mode has no canonical scope store and fails closed for scope-dependent grants; do not use memory behavior to broaden production authority.

---

## 2026-10-22 addendum — notification/workload authorization boundary

Development/Test tests for recent Inbox and assignment reminders included assignee-only visibility, different-recipient reassignment, and revocation of prior access; synthetic Task/Inbox backend lists excluded revoked access. These are reported tests of existing backend safeguards, **not** permission-widening grants or proof for every endpoint.

Inbox/managerial-workload entries must be filtered by current backend Task/Request authorization (including Location/Division scope) at read/navigation time. A stale persistent event, an old recipient, an acknowledged item or a UI visibility flag is **never** an independent grant. Keep assignment-cycle idempotency and per-recipient routing; revalidate access before external Push delivery where supported. Clarification write rights remain narrower than generic visibility; UI hiding is not a security boundary. No role/permission migrations are authorized by the UX work.


## Development/Test v22 close-out — 26 November 2026

The Development/Test v22 timeline preserves existing endpoint-specific authority. Users with history-only rights retain the History entry. Conversation participants require current Task access. Photos and thumbnails require current authorization and only published, accessible items count in the archive. Private drafts remain scoped to their author. Reusing an earlier correction instruction requires eligibility. Confirming a correction uses the backend transition and its concurrency and idempotency protections. [Workflow acceptance](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/PROJECT-CURRENT-STATE.md) · [Photo access](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/TASK-CONVERSATION-PHOTOS-V22.md)

The original migrator rejected an existing LEGACY ACL on public.attachments. The fixed migrator recognizes only the exact eight direct, non-grantable service_role privileges from the verified owner and removes them in the migration transaction. Unexpected grants stop the operation. CLEAN retains its restrictive contract. RLS and backend authorization remain enforced. Before future maintenance, check the real target and its effective privileges under verified TLS. A successful read-only preflight does not authorize execution on another instance. [Incident and target boundary](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/DEVTEST-CONSOLIDATED-V22.md)

Canonical merge [f4bcf5efcef2fb9b3cee216b54d500d7170da85d](https://github.com/BogdanCruceru/barrels-hub/commit/f4bcf5efcef2fb9b3cee216b54d500d7170da85d).


## Release B in Development/Test on 30 November 2026

On Development/Test v23 the backend checks conversation participation for messages and attachments. A creator alone may request named recipient unread status. The application measures unread messages from other people using the participant sequence cursor. Opening a photograph or downloading a PDF has no content acknowledgement meaning. Private drafts stay with their owner, and downloads require attached, published media.
