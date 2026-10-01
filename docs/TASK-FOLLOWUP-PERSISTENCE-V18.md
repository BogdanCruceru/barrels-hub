# Task follow-up persistence foundation — v18

Status: **IMPLEMENTED IN LOCAL SOURCE ONLY — NOT DEPLOYED**

Schema v18 is an additive persistence foundation for later Task follow-up and manager-instruction slices. It does not add a Web control, endpoint, authorization grant, Push behavior, reporting change or user-facing workflow. No Development/Test, Client Production or Commercial database has been connected to, migrated or deployed by this Slice A work.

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

## Migration and rollback boundary

Legacy v17 databases retain migrations 1–17 unchanged and append 18 transactionally. CLEAN initialization still uses the immutable v16 baseline, then executes v17 provenance and v18. A code rollback does not remove v18 data, constraints or its ledger row. Any future live promotion requires separate target verification, backup/recovery review and authorization; there is no routine down migration.
