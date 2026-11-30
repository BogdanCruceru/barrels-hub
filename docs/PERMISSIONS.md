# Current permissions — read and write are separate

## Informări · local v23

Any active colleague can select other active colleagues. Reading a general thread or signing a media URL requires active participation. Only the active creator can add participants or request individual unread status and its recipient summary. Other participants can request the ordinary list of names. [Authorization and data model](RELEASE-B-INFORMARI-v23.md#date-și-autorizare).

## Private conversation photos · local v22

Each photo reservation belongs to an author and a Task. Draft listing and finalization require current participation and ownership. Chat photo listing, archive inclusion and both read signatures require current conversation access. A history-only reader can see the official textual reason. Operational images keep their existing authorization paths. [Data model and access rules](TASK-CONVERSATION-PHOTOS-V22.md).

## Task timeline and correction — local Slice B

Each read evaluates current database identity, location and Task access. History uses the Task read predicate. Private messages, personal read receipts and unread counts require the existing conversation predicate. Membership alone grants no management authority. Follow-up links require a separate grant on the child. The history-only response contains the official reason and omits message provenance. The legacy verification route preserves its historical reviewer policy, including Department Manager.

The combined correction requires both conversation participation and existing review authority. It locks the Task and rechecks the actor, assignment, source request, resolution cycle and expected version. Self-reopening is forbidden. Reuse requires a stored message authored by this reviewer in this Task strictly after its current resolution. The same transaction writes the message when needed, official reason, Task, source request, operational event, scoped audit and notification effects. A retry revalidates access and compares the stored command fingerprint. Previous verification keys retain their original comparison. The assignee receives the existing official Push. Other eligible recipients get their normal conversation Push. Personal Inbox receipts and delivery-time checks keep their existing semantics.

## Conversation-based resolution correction — local Web candidate, 2026-11-19

The existing RESOLVED review authority and self-review restriction remain unchanged. In the new Web flow, correction also needs the existing authorized conversation read: the dialog refreshes the authorized Task version and loads only eligible persisted messages authored by the reviewing user strictly after the current `resolvedAt`. A fresh conversation read is required before submitting the explicitly selected reason. A denied read, changed review/assignee/viewer or stale resolution does not authorize a correction. The existing API revalidates review authority, state and the paired expected-version/idempotency inputs for `REOPEN`.

Conversation access and legacy review authority are not identical (for example, a manager with Location access but without applicable Management Scope may lack conversation access). The new Web flow fails closed in that case; it does not widen conversation access, add a fallback free-text correction or change close/follow-up authority. Message selection is a Web UX constraint, not a new mandatory server-side provenance rule: the unchanged, authorized legacy API still accepts an ordinary `reason`; the fresh conversation check is not an atomic conversation-scope check inside the review transaction. See [scope and release conditions](TASK-RESOLUTION-CORRECTION-CHAT-20261119.md).

## Task Push Android — Development/Test, verified 2026-11-19

The takeover Push inherits the personal acknowledgement notice. Its recipient must be the legitimate assigning actor recorded by the existing acknowledgement producer, with an unended matching assignment cycle and current Task read access. The start Push inherits the authorized manager recipients of the actual START transition. A user with multiple managerial roles receives one intent, and an executor who also has qualifying managerial authority retains the existing start notice.

Conversation Push uses the same current participant predicate as conversation reads, writes and Inbox. Its recipient owns an actual notice whose message belongs to the Task and whose author is a different user. The worker verifies that the conversation is enabled and that the recipient still has current participant access. Reassignment transfers access without delivery of prior messages to the new assignee. Source reporting and Membership confer no chat access.

Before the provider call, the existing guarded delivery path rechecks notice ownership, active identity, explicit Location access, current Task read, matching subscription owner and expiry. Task, recipient, relevant catalog rows and subscription locks serialize the send with reassignment, Management Scope and identity changes. The lock-screen payload contains the generic event type, IDs and permitted route. Messages, actor names and Task details stay inside the authorized application. PostgreSQL v21 and the existing Inbox read receipts are retained. [Hosted and physical acceptance](TASK-PUSH-ANDROID-DEVTEST-20261119.md) verified actual recipient intents, no duplicate deliveries, the sender exclusion and no later message intent or chat access for a former STAFF executor.

## Task start notices — v21.3 in Development/Test

An executor's `ACKNOWLEDGED → IN_PROGRESS` transition locks the Task and checks the current assignment, explicit Location access and canonical Task read before writing. The same transaction records one personal `TASK_STARTED` notice in `manager_notifications` for each active user with explicit Location access and existing managerial read authority over the Task. Multiple qualifying roles still produce one notice. An assignee with managerial authority qualifies for the same notice. Taking over a Task and resuming from blockage retain their existing events.

Reading the notice or marking it as read requires being its recipient and still having current managerial read authority. A Task read grant from reporting or assignment alone grants no access to this notice. Web v21.3 opts in through `includeTaskStarted=1` on the existing Inbox endpoints. The notice uses the existing assignment-notification switch and read receipt. The historical v21.3 snapshot had Inbox delivery; the current Development/Test Android Push release adds personal Web Push delivery as described above.

## Task conversation — v21 candidate

All reads, writes, Inbox projections and read receipts require a current active user with explicit access to the Task location. The user must be its current assignee, or qualify through the active location-wide Location Manager scope, exact active location and responsible-division Division Manager scope, or scoped Executive role. Organization membership, source reporting and pending suggestions grant no conversation access. Reassignment changes participants while retaining the Task's history. Each notice has one recipient at send time, and every later lookup revalidates current authority. A chat grant confers no Task-management authority. The v21 table uses owner-only privileges and PostgreSQL row-level security. Conversation responses use `Cache-Control: no-store`.

## Workload and assignment notifications — local candidate

`GET /api/v1/managerial-workload` and `GET /api/v1/task-assignment-notifications` require the existing JWT guard and return no-store responses. Workload uses current active identity, explicit canonical Location access, the existing management READ predicate (Executive, scoped Location Manager or exact scoped Division Manager), and existing Task-read projection. Staff/assignee/reporter visibility alone grants no managerial workload. Empty Location access returns no data. There are no new Task write permissions, decisions or organization changes.

Assignment and reminder entries are personal to the current assignee in the current unended cycle. The v21.2 candidate suppresses immediate self-assignment notices and retains the takeover action and existing delayed reminder. Inbox reads require an active identity, explicit Location access and current Task read. Reassignment hides original assignment/reminder entries and revocation hides personal entries.

In v21.2, an explicit takeover writes one personal acknowledgement to the verified assigning actor in the current cycle when that actor still has access. Self-takeover creates no personal notice. The existing Inbox contains the read receipt and rechecks authorization for the recipient. The general managerial feed excludes these personal types. Legacy clients can continue to use both attention endpoints without the optional `includeAcknowledgements=1` parameter.

The optional division suggestion on the independent assignment options route requires the existing management authority for the Location and, when a request is passed, management authority for that exact request. It comes from a single active mapped membership for the authorized actor, the pending proposed executor or the reporter according to the workflow. Membership and the suggestion grant no access, management authority or assignment permission. The save endpoint still enforces the existing eligibility rules.

Reminder generation locks Task and current recipient; dispatch additionally locks the subscription and revalidates current cycle, active user, Location access, ACK/BLOCK and subscription ownership. Mutations racing these locks serialize; already submitted provider messages cannot be recalled. Existing RLS/ACL and roles are unchanged. Logical event deduplication uses existing outbox uniqueness, and uncertain sends are not automatically replayed. No new Push delivery is enabled by this local change; hosted activation requires separate authorization.

## Slice 5 — local managerial justification review v20

`POST /requests/tasks/:taskId/unacknowledged-justifications/:requestId/review-events` rechecks canonical backend authorization. Manager ANALYZED/CLARIFICATION_REQUESTED requires existing Task **write** authority, not merely managerial read. Clarification requires a nonblank message. The original recipient/current assignee may submit CLARIFICATION_RESPONDED only after a pending clarification. ANALYZED is analysis only; no acceptance/rejection, sanctions, automatic deadlines, round limits or escalation.

Task, active identity/Location, scopes/catalogs and request lock in canonical order. Writes and retries require a COMPLETED original request in the current unended cycle. Revocation/reassignment blocks unauthorized replay without deleting history. UUID/fingerprint binds actor, request, payload and predecessor; changed reuse or a stale predecessor conflicts. Event/audit/Inbox writes are atomic. Existing authorized managers can read history; ordinary executors see only their own requests under current Task access. No location or role grants widen.

Manager actions notify the authorized recipient; clarification replies notify that round's manager, subject to current managerial read and Location access. Inbox reads/read marking reauthorize every event type; general feeds exclude personal events. Browser roles/service_role cannot directly access the new table/function. No external delivery is introduced. Local v20 only; hosted Development/Test remains v19.

As-built at the [recorded base](PROJECT-CURRENT-STATE.md). All grants remain subject to current active identity, appropriate location access, resource state and endpoint-specific validation. UI visibility is not security.

Local candidate (not deployed): no requester may approve or reject their own independent or task-linked approval, including Executive Managers. Backend checks the canonical requester under the decision transaction; missing identity fails closed. Decision-request Push excludes the requester both at recipient selection and before delivery, including queued events; personal notifications of the final decision remain available. Existing historical decisions and the separate task-resolution review policy are unchanged.

**Membership != Management Scope != role authority.**

- Role identifies an eligible capability class; a role alone does not grant broad task/request management.
- `users.location_ids`: current location access, required by the relevant policies even for Executive.
- Membership (`user_location_divisions`): active exact Location + Division assignment eligibility, together with existing assignable-role rules and active parent/mapping checks. It is not management authority or automatic Task visibility.
- LM Management Scope: `LOCATION_MANAGER`, exact location with `division_id IS NULL` (“whole location”).
- DM Management Scope: `DIVISION_MANAGER`, exact Location + Division; active location/division/mapping required. A location-wide scope cannot satisfy a DM Task-write grant.
- Executive: role-based authority where the specific policy grants it, without a Management Scope requirement. **Not a blanket bypass of every linked Division decision.**

## Operational matrix

### Report & Track Slice 4 — recipient-scoped justification Inbox

Local source only; no hosted release or Push activation. `GET /requests/justification-notifications` returns only the authenticated recipient's currently authorized events; `POST /requests/justification-notifications/:id/read` reauthorizes and persists read state before Task navigation. Both are authenticated and `Cache-Control: no-store`. The existing `manager_notifications` table stores the two separate types `JUSTIFICATION_REQUESTED` and `JUSTIFICATION_RESPONDED`, recipient/requesting-manager/cycle/request identifiers and read receipts in JSON. No schema, RLS/ACL, dependency or environment changes. The generic manager list/summary/read paths explicitly exclude these types, so another manager cannot gain access via the old endpoints.

New manual creation records exactly one request notification for the assignee and binds the first requesting manager. A deduplicated retry by another manager cannot change that identity. Response, audit and exactly one reply notification for that original manager commit or roll back together. Stable primary keys (request ID and response audit ID) and existing Task/request locking prevent duplicate events. No outbox event, Push/email or historical job is generated. Requests created before this slice have no reliable requesting-manager identity: they remain answerable but receive no retroactive notifications or invented recipients, including on retry.

The SQL read joins canonical Task, cycle, request, active identity, current Location access and response audit in one statement. Request notifications require the current assignee and current non-invalidated cycle. Reassignment hides them from the former executor and never transfers them to the new executor. Response notifications additionally require current managerial Task-read authority and original requester identity; a still-authorized manager may retain an earlier-cycle response, explicitly labelled as an earlier assignment. Role/scope/Location/inactive revocation hides content. The mark-read transaction takes the existing Task/identity/scope/catalog locks, serializing with access changes before writing a receipt. Reason text remains in the original audit row and is projected only after authorization, not copied to notification payloads or browser storage. Task title/code are current authorized projections, not stale notification snapshots.

Web shows a dedicated Justifications section in Inbox, distinct from the existing operational category filters and counters. It refreshes on focus/access hints and polling; failed revalidation clears cached content. Read state survives refresh/login. Opening always calls the authorized read endpoint before navigating to the returned Task. Late responses cannot navigate a different account. Long titles/reasons wrap on mobile. No read receipt is considered a managerial decision or acceptance.

### Report & Track Slice 3 — manual justification, local candidate

The authenticated routes under `/requests/tasks/:taskId/unacknowledged-justifications` provide GET context/history, POST manual creation with the expected `assignmentCycleId` (nullable for an unobserved legacy assignment), and POST `/:requestId/response` with a trimmed 1–2000-character reason. No automatic threshold, historical job, escalation or manager decision is introduced. Slice 4 adds the recipient-scoped in-app notifications above. Memory mode fails closed; persistent v19 storage is required.

Creation reuses existing Task-write authority: current active Executive with current Location access, or current active Division Manager with exact active Task Location/Division Management Scope and active catalogs/mapping. Location Manager read authority, reporter status and Membership do not grant creation. Only the current ASSIGNED cycle without `acknowledgedAt` is eligible. A legacy cycle is observed only for that explicitly requested Task using the existing v19 trigger; reads never backfill. An expected-cycle mismatch is rejected.

Reading requires current active identity and canonical Location access plus current Task assignee identity or existing managerial Task-read authority. Reporter-only readers cannot read reasons. Managers may read history; an assignee sees only requests addressed to that identity. Response requires the original recipient to remain the current canonical assignee on the same current cycle and the request not to be INVALIDATED. An existing request can be answered after acknowledgement without changing Task lifecycle; acknowledgement is not a way to erase a requested explanation. Reassignment invalidation remains authoritative; deadlines retain existing v19 kind-specific behavior.

Transactions lock Task, sorted canonical users, management scopes/catalogs and the request, serializing with reassignment and access/scope revocation. Audit metadata stores the reason under resource type `TASK_JUSTIFICATION`; `response_reference` binds the completion to that audit row, recipient and cycle. Completion and audit are atomic. Identical response retries return the existing result after current authorization; changed reasons conflict. There is no edit/delete endpoint, outbox or Push side effect. Reasons are returned only through the authorized justification and recipient-scoped Inbox endpoints, not the generic Task operational history. Web drafts stay in component memory, clear on changed cycle/account or confirmed access denial, and are never persisted to browser storage.

This is local implementation pending review, not hosted acceptance or deployment authorization. Existing BLOCK, fulfillment, reassignment and RLS/ACL grants are unchanged.

### Slice 2A local candidate: reassignment replay and internal persistence

The later local Slice 2B.2B Web candidate stores only operation/Task/assignee UUIDs, deadline, state and technical context/timestamps in origin-local IndexedDB, partitioned by normalized API endpoint and actor UUID. Browser records are not authority: recovery calls the existing endpoint with current credentials and immutable payload, and terminal hints must be reauthorized. Task descriptions/names/credentials are not stored or inferred from recovery records; displayed Task information comes from authorized backend Task reads. Other accounts receive no operation details through the UI. Storage fences can block another account's new intent for the same Task without exposing its owner or payload. Readiness protocol identifiers are public compatibility metadata, never authorization. Existing revoked-access, BLOCK, fulfillment and reassignment authority remain unchanged.

The local v19 candidate retains action-specific reassignment authority: active current Executive with Location access, or active current Division Manager with exact active Task Location + Division Management Scope and active catalogs/mapping. Task read access, executor identity, Membership or role label alone grants no reassignment authority. The transaction revalidates canonical identity/access and locks actor/target user rows plus applicable scope/catalog rows. Revocation serializes with mutation. Replay rechecks current authority before returning persisted results; it cannot restore revoked access.

Persistent ordinary reassignment without UUID operation ID fails with 409 `reassignment_operation_id_required`, without writes; older Web must refresh. Matching completed operations replay without new effects; actor/Task/semantic-payload mismatch conflicts. New commands retain lifecycle, eligibility, fulfillment and optimistic-version restrictions. Memory mode rejects ID-bearing commands with 503. Existing BLOCK authorization and fulfillment acknowledgement restrictions remain intact.

The local Slice 2B.1 controller adds `POST /api/v1/requests/tasks/:taskId/reassign-v19`, requiring a valid UUID and delegating to that same service/repository. New Web exclusively uses this route, with no downgrade to `/reassign`. Unsupported old API returns 404 without executing reassignment. A missing/invalid UUID on the new route is rejected at validation. The guard grants no additional authority and does not replace canonical identity, Location or action-specific management checks, including on replay/reconciliation. An incompatible-server error preserves pending operation identity rather than permitting a new intent.

The new persistence tables and assignment-context function retain no direct PUBLIC/anon/authenticated/service_role grants. No public justification or notification endpoint exists. The separate operation-reconciliation POST rechecks current active identity, canonical Task Location access, Executive or exact Division Manager Task-write authority, and actor/Task/immutable-payload ownership under the shared lock protocol. Membership or Task-read permission cannot authorize it. It returns only the operation ID and COMPLETED/ABORTED receipt; revoked/inactive identities receive no historical result. It may fence a currently uncommitted operation even when the Task is terminal or no longer eligible for a new reassignment. The fence changes only the owned operation record, with no Task/audit/outbox/notification effects. Internal justification history/creation retain their original read/executor checks. No permission widening or hosted activation is introduced.

| Action | Executive | Location Manager (LM) | Division Manager (DM) | Staff / other executor roles |
|---|---|---|---|---|
| Read Tasks | Authorized locations | Active location-wide scope | Active exact scope for Task's canonical Division | Assigned Task; also own independent source Request's Task, with location access |
| Reassign, admin-close, resume-plan decision, blockage review | Location access + lifecycle validation | No LM-only management grant | Exact active Task Location + Division scope; unclassified denied | No management grant from assignment/membership |
| BLOCKED clarification: continue or clarify-and-reassign | Location access + currently BLOCKED lifecycle validation | No | Exact active Task Location + responsible Division scope; unclassified denied | No; being the current executor is insufficient |
| Perform assignee lifecycle actions | Only when endpoint's assignee conditions apply | Same | Same | Current assignee + access + allowed state |
| Independent Request read | Authorized locations | Location-wide scope | Own reporter access only, unless another independently valid role grants access | Own reporter access |
| Independent Request manage / Problem Report assignment | Authorized locations | Active location-wide scope | No DM-only broad management | No broad management |
| Create/list linked approvals and request options on Task | Parent Task access | No LM-only grant | Exact parent Task scope | Current Task assignee; reporter-only is insufficient |
| Decide EXECUTIVE linked approval | Executive + approval location access | No | No DM-only grant | No |
| Decide DIVISION linked approval | Executive alone does not satisfy Division policy | No LM-only grant | Exact active approval Location + **approval Division** scope | No |
| Dispatch fulfillment | Explicit authority + eligible assignee/due date validation | No implicit grant | Decision authority and exact fulfillment scope when required for cross-Division dispatch | No |
| Task/Request reports and XLSX | Yes, authorized report locations only | No | No | No |
| Admin Users / Catalog / Memberships / Scopes | Executive-only | No | No | No |

Mixed roles are evaluated explicitly; do not assume an unrelated manager role unlocks a denied path. `DEPARTMENT_MANAGER`, `ACCOUNTING`, `MARKETING` do not regain broad independent Request management. Task read is not Task write; LM Task read does not imply Phase 3A Task management.

### Executor BLOCK authorization

`BLOCK` requires an active current assignee with current access to the Task's canonical Location. The service checks current identity/access before exposing lifecycle details. The persistent repository rechecks the locked Task and locks the current user row with `FOR SHARE` on the same transaction connection before any Task, Request, audit, notification or outbox write. Access revocation/deactivation committed first is denied; a revocation arriving after that user lock waits for the authorized BLOCK transaction. A manager's read/write scope does not permit executor BLOCK on somebody else's Task. No assignment Membership or Management Scope is required for this executor action.

Normal overdue `ASSIGNED` Tasks may report BLOCK without prior acknowledgement. Fulfillment Tasks retain their acknowledgement requirement. Existing lifecycle validation and atomic BLOCK side effects remain unchanged. Memory mode also requires a canonical active identity/access lookup and fails closed when it is unavailable; it never substitutes a caller-supplied principal for that lookup. This hardening does not activate reminders, historical batches or other new MVP workflows.

`EXTERNAL_PARTNER` exists among contract roles; there is no anonymous external portal or global exception. An active external identity needs the same applicable access/assignment predicates; do not promise a capability from the label alone.

## Attachments and linked history

Attachment list/download checks the parent Request/Task authorization server-side, not just a known UUID. Upload is additionally ownership/assignee, role/purpose and lifecycle dependent. The narrow Task source-report path requires current assignee and parent access; it is not general Request management. Signed downloads are short-lived bearer URLs: do not paste them in chat or logs.

Supersession is a controlled linked-approval operation, not deletion or arbitrary reassignment of authority. A predecessor remains historical. Completion gates are server-side and use current leaf obligations, even if the browser is stale.

Admin management scope creation/reactivation validates compatible role, active target and parents, legacy location access, and exact mapping. Membership is not required to grant a scope. Deactivation remains possible when parents become inactive. Inactive identities remain unique and are reactivated, not duplicated. No DELETE workflow.

## Authoritative code and tests

- [Task read](../apps/api/src/authorization/task-read.policy.ts), [Task write scope](../apps/api/src/authorization/task-management-scope.authorization.ts).
- [Independent Request policy](../apps/api/src/authorization/independent-request.policy.ts), [Request repository](../apps/api/src/work-requests/work-requests.repository.ts).
- [Linked approval policy](../apps/api/src/work-requests/linked-approvals.policy.ts), [linked service](../apps/api/src/work-requests/linked-approvals.service.ts).
- [Admin scope service](../apps/api/src/admin-user-management-scopes/admin-user-management-scopes.service.ts), [attachment service](../apps/api/src/attachments/attachments.service.ts).
- Reproduction groups: [MVP test gate](MVP-TEST-GATE.md). Memory mode lacks canonical scope storage and fails closed for scope-dependent grants; use PostgreSQL/PGlite evidence for persistence paths.
