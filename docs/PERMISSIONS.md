# Current permissions — read and write are separate

As-built at the [recorded base](PROJECT-CURRENT-STATE.md). All grants remain subject to current active identity, appropriate location access, resource state and endpoint-specific validation. UI visibility is not security.

**Membership != Management Scope != role authority.**

- Role identifies an eligible capability class; a role alone does not grant broad task/request management.
- `users.location_ids`: current location access, required by the relevant policies even for Executive.
- Membership (`user_location_divisions`): active exact Location + Division assignment eligibility, together with existing assignable-role rules and active parent/mapping checks. It is not management authority or automatic Task visibility.
- LM Management Scope: `LOCATION_MANAGER`, exact location with `division_id IS NULL` (“whole location”).
- DM Management Scope: `DIVISION_MANAGER`, exact Location + Division; active location/division/mapping required. A location-wide scope cannot satisfy a DM Task-write grant.
- Executive: role-based authority where the specific policy grants it, without a Management Scope requirement. **Not a blanket bypass of every linked Division decision.**

## Operational matrix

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
