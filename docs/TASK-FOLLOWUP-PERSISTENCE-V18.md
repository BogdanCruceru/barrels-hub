# Task follow-up persistence foundation — v18

Status: **IMPLEMENTED / DEVELOPMENT/TEST v18 + SLICE B ACCEPTED — 2026-10-03**

Schema v18 is an additive persistence foundation. Slice B uses its `BLOCKED_CLARIFICATION` event for the implemented manager clarification command; follow-up creation and resolution correction remain later work. The original local implementation gate preceded separately authorized Development/Test promotion; the [dated release close-out](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out) records live v18 and Product Owner Slice B/UX acceptance. This documentation update performs no live DB connection or mutation and claims no Client Production or Commercial verification. Slice C remains unimplemented.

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

Only an Executive with location access or a Division Manager with active exact Task Location + responsible-Division scope can invoke it. Location Manager, Department Manager and executor status do not grant it. `CONTINUE` changes `BLOCKED` to `IN_PROGRESS`, retains the current assignee and due date (including an overdue date), and clears the review schedule. `REASSIGN` uses the existing active, location/division-eligible assignee and future-due-date validation and returns the Task to `ASSIGNED`. The Web shows a narrow descriptive history projection; it does not expose raw fingerprints or audit/outbox payloads. Push delivery remains asynchronous and targets the affected executor once per successful action.

Slice B does not create a follow-up Task, implement resolution correction, add reporting/XLSX data, grant new broad authorization, or change existing endpoint behavior.

## Migration and rollback boundary

Legacy v17 databases retain migrations 1–17 unchanged and append 18 transactionally. CLEAN initialization still uses the immutable v16 baseline, then executes v17 provenance and v18. A code rollback does not remove v18 data, constraints or its ledger row. Any future live promotion requires separate target verification, backup/recovery review and authorization; there is no routine down migration.
