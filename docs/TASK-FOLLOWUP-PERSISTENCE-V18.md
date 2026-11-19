# Task follow-up persistence foundation — v18

Status: **IMPLEMENTED / DEPLOYED / DEVELOPMENT/TEST SLICE C MANUALLY ACCEPTED — 2026-10-03**

Schema v18 is an additive persistence foundation. Slice B uses its `BLOCKED_CLARIFICATION` event; C1 uses `RESOLUTION_CORRECTION`. C1 correction/shared review and BLOCKED clarification/deadline UX, plus C2A follow-up backend and C2B minimal read-only capability/shared Web controls, are deployed and Product Owner manually accepted on Development/Test. Both services run `00a2621e17685834ab10763fd79abf13d43159b6`, schema v18, with no additional migration or manual DB mutation. See the [Slice C release close-out](INSTANCE-REGISTRY.md#developmenttest-slice-c-close-out); the earlier v18/Slice B record remains historical. This documentation close-out does not access live DB/configuration, Client Production or Commercial. Project Sources refresh remains pending after its commit.

## Task lineage

`tasks.predecessor_task_id` is nullable, so historical Tasks remain valid. A child references its predecessor through `(predecessor_task_id, source_request_id)` to the predecessor's `(id, source_request_id)`: parent and child must therefore share the same canonical source Request. A self-reference is rejected.

The partial unique index on non-null `predecessor_task_id` permits at most one direct child per predecessor. The first release is consequently a linear chain, not a branching tree. `work_requests.payload.assignedTaskId` remains the sole current operational Task pointer; v18 does not add `work_requests.active_task_id`.

## Operational instruction history

`task_operational_events` is append-only from the application perspective. It has typed columns for event ID, Task, actor, instruction text, related direct follow-up Task, creation time, idempotency key and payload fingerprint. The foundation constrains event types to:

- `BLOCKED_CLARIFICATION`
- `RESOLUTION_CORRECTION`
- `FOLLOW_UP_CREATED`

`FOLLOW_UP_CREATED` must reference a direct child of its Task; the other current foundation event types cannot supply a related Task. The partial unique idempotency index scopes retries to actor, Task, event type and key. Later compound commands must compare the stored fingerprint before replaying a matching key.

The table is protected by PostgreSQL RLS and privilege revocation following the existing application-table convention. It is a business-readable operational history, separate from generic audit and outbox records; it is not a workflow engine or chat system.

## Slice B blocked-task clarification

For a currently `BLOCKED` Task, `POST /requests/tasks/:taskId/blocked-clarification` is the dedicated manager command. It requires a non-blank instruction, optimistic Task version and actor/Task/type-scoped idempotency key. A matching fingerprint replays the result; a different fingerprint with the same key is rejected. The command is atomic in PostgreSQL/PGlite: Task and source Request update, one `BLOCKED_CLARIFICATION` event, audit record and exactly one outbox record commit or roll back together.

Only an Executive with location access or a Division Manager with active exact Task Location + responsible-Division scope can invoke it. Location Manager, Department Manager and executor status do not grant it. `CONTINUE` changes `BLOCKED` to `IN_PROGRESS`, retains the current assignee, and clears the review schedule. A future deadline is preserved exactly; an expired deadline requires an explicitly selected future replacement, validated under the Task lock and persisted in the same transaction. There is no automatic extension; Tasks without a deadline retain their existing behavior. `REASSIGN` uses the existing active, location/division-eligible assignee and future-due-date validation and returns the Task to `ASSIGNED`. The Web shows a narrow descriptive history projection; it does not expose raw fingerprints or audit/outbox payloads. Push delivery remains asynchronous and targets the affected executor once per successful action.

The overdue-continuation correction and simplified clarification UX are deployed and manually accepted on Development/Test as part of Slice C acceptance. One shared instruction precedes separate same-executor and new-executor sections. Only overdue continuation displays a required new-deadline picker; reassignment retains its own picker and eligibility checks. The generic reassignment panel is not duplicated while BLOCKED. The earlier v18/Slice B release record predates this deadline correction.

Slice B does not create a follow-up Task, implement resolution correction, add reporting/XLSX data, grant new broad authorization, or change existing endpoint behavior.

## Slice C1 resolution correction

C1 is implemented, deployed and Product Owner manually accepted on Development/Test, including same-Task correction and shared Inbox/Task detail review actions.

The existing verification command keeps its `REOPEN` action and required `reason`; no duplicate instruction field exists. A successful correction keeps the same Task, description and current resolution evidence, applies existing Task `IN_PROGRESS` / Request `REOPENED` semantics, and appends one `RESOLUTION_CORRECTION` event with actor, Task, instruction and timestamp. PostgreSQL/PGlite event persistence shares the existing Task/Request/notification-read-state/audit/outbox transaction. Repeated correction cycles append separate instructions; the existing resolution audit preserves prior resolution notes when the current notes are later replaced by a new resolution.

Optional paired `idempotencyKey` and `expectedTaskUpdatedAt` enable matching retry replay under the Task lock; changed fingerprints conflict and stale new commands fail. Existing callers without these fields remain valid and lifecycle/CAS rejects repeated writes. Review authority remains the existing Executive/Division/Location/Department manager role plus Location access, including existing self-review restrictions; Slice B's narrower exact-scope write policy is not substituted. History includes blocked clarifications and corrections and is independently visible to authorized Task readers, without granting clarification writes or broader Task read access. The memory development store retains its existing non-durable sequential review behavior; it is not evidence of PostgreSQL atomicity.

No migration, follow-up creation, report-column change or generalized descendant model is introduced. Push reuses existing `task.reopened` delivery.

The deployed/manually accepted RESOLVED review UX reuses one Web review component in Inbox and open Task detail. Both surfaces keep the existing `CONFIRM_CLOSE` / `REOPEN` endpoint, Romanian labels, required correction instruction and self-review restrictions. Task detail exposes these controls only to the existing review-manager roles with Location access, hides them once closed, and does not render the BLOCKED clarification panel for RESOLVED Tasks. Operational history remains independently readable under the existing Task-read policy; this shared review change introduces no API, schema or authorization policy change.

Development/Test Web release (2026-11-19): see [conversation-based correction](TASK-RESOLUTION-CORRECTION-CHAT-20261119.md). The shared review panel removes the separate reason input, offers existing conversation navigation and requires an explicit choice of the reviewer's own persisted message sent strictly after the current resolution timestamp. The confirmed message text becomes the existing `reason`, paired with the reviewed Task version and an idempotency key. The C1 transaction, audit, history, notification and authorization contracts, including legacy callers, remain unchanged; this is not an API message-provenance constraint. Hosted synthetic C1, C2 and ordinary close passed on the same unchanged API and ledger. The previous Web can be restored without losing chat or resolution history. Product Owner phone UX acceptance remains pending.

## Slice C2A follow-up backend

`POST /requests/tasks/:taskId/follow-up` accepts `instruction`, `assigneeId`, `responsibleDivisionId`, future `dueAt`, `expectedTaskUpdatedAt` and `idempotencyKey`. This is a dedicated compound command, not ordinary assignment. Only the current, unaccepted `RESOLVED` Task of an independent `PROBLEM_REPORT` is eligible. Approval Requests, fulfillment Tasks and Tasks with linked approval flows are excluded.

An Executive needs applicable Location access. A Division Manager needs active exact Location + responsible-Division scope on both predecessor and proposed child; changing Division does not bypass authority. Location/Department Manager and ordinary executor roles do not grant follow-up permission. Canonical active-user, Location, Division, mapping and assignee membership checks remain authoritative. Existing CONFIRM_CLOSE/REOPEN permissions and self-review restrictions are unchanged.

One PostgreSQL/PGlite transaction locks Task, Request, sorted users and assignment context. It accepts the predecessor through existing completion/close semantics, preserves its description/evidence, creates a fresh `ASSIGNED` child with a new instruction and same Request/Location, appends one `FOLLOW_UP_CREATED` event, moves the sole Request `assignedTaskId` to the child and keeps the Request `ASSIGNED`, then persists resolution-notification read-state, close/create audits and existing `task.closed` / `task.assigned` outbox effects. Every write rolls back together on failure. The non-transactional memory store is explicitly rejected with `follow_up_persistence_required` (503).

The existing v18 one-child index and same-Request/self-link constraints are sufficient: no migration or generalized descendant model is added. Task locking serializes concurrent commands. Matching actor/Task/type/key fingerprints return the same child without repeating side effects, including after its deadline expires or the chain advances; changed payloads conflict. Current authorization is rechecked on retries. New commands require the current Task version and Request pointer.

Existing reports retain their columns/order: accepted predecessor and new child are separate Task rows; the Request remains one open/operational row pointing to its current child. C1 correction remains on the same Task row. The existing narrow Web operational-history projection remains clarification/correction only; C2A persists follow-up history and C2B supplies shared follow-up controls, not a new history presentation. Disposable PostgreSQL/PGlite verification used synthetic data only. C2A/C2B are implemented, deployed and manually accepted on Development/Test; follow-up is neutral operational continuation, not automatically failure/rework.

## Slice C2B capability and Web UI

`GET /requests/tasks/:taskId/follow-up-options` first enforces existing Task read access. Its read-only, repeatable-read PostgreSQL/PGlite transaction returns only `canCreateFollowUp` and authorized active mapped responsible-Division options (`divisionId`, `code`, `name`). It exposes no Request payload, internal management scopes or unrelated catalog entries and does not broaden Request read permission. Readable but ineligible Tasks return `false` with an empty list; inaccessible Tasks retain the existing not-found behavior. Memory mode does not offer the persistent command.

Capability and the C2A mutation share the existing authority, current-predecessor and independent-Problem-Report checks. Executive Location access and active exact Division Manager scope remain required; other managers retain close/correction but do not gain follow-up. Canonical identity, self-review restrictions and proposed child-Division authority are rechecked by the mutation, which remains the final authority after options are loaded. The capability endpoint makes no Task/Request, audit, notification or outbox writes and introduces no schema change.

Inbox and Task detail reuse `ResolvedTaskReview` and its shared follow-up form. A separate Romanian section explains acceptance plus a new intervention and requires an instruction, returned authorized Division, existing eligible-assignee selector and future `TaskDeadlinePicker` deadline. Existing browser-local-to-UTC conversion is reused unchanged. Past deadlines show the shared inline message; pending submission blocks the other review actions. Matching unchanged retries retain their idempotency key. Capability failures, revoked access, stale versions and mutation errors never show a successful creation.

On success the UI uses the canonical predecessor/child response, refreshes existing notifications and Task data, and opens the child with a success message. It does not mark the source Request closed or create an optimistic duplicate Task. Existing CONFIRM_CLOSE, correction, BLOCKED clarification, reassignment and reporting behavior remain unchanged. Synthetic API/PGlite and mounted Web tests are retained technical evidence. Product Owner manual acceptance additionally confirms linked follow-up from shared review, state surviving refresh/no duplicates, operational Request, separate Task report rows/one Request row and role visibility/authorization. Slice C is closed for Development/Test; Project Sources refresh remains pending.

The 2026-10-03 local commit gate also passed on isolated PostgreSQL 17.11: six focused API files / 152 tests, zero failures/skips, including the 34 previously omitted PostgreSQL Task-read cases. Capability authorization/minimal projection/no-write checks, C2A atomicity/retry/concurrency, C1 and Slice B regressions passed. Generated test databases, the owned loopback-only container and its tmpfs data were removed afterwards. Retained Web evidence is 305 directly relevant regressions plus 94 follow-up/correction/date tests in each of Bucharest and UTC; API/Web typecheck/build and focused diff/secret checks passed. This does not certify hosted behavior or authorize promotion.

## Migration and rollback boundary

Legacy v17 databases retain migrations 1–17 unchanged and append 18 transactionally. CLEAN initialization still uses the immutable v16 baseline, then executes v17 provenance and v18. A code rollback does not remove v18 data, constraints or its ledger row. Any future live promotion requires separate target verification, backup/recovery review and authorization; there is no routine down migration.
