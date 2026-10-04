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

`EXTERNAL_PARTNER` exists among contract roles; there is no anonymous external portal or global exception. An active external identity needs the same applicable access/assignment predicates; do not promise a capability from the label alone.

## Attachments and linked history

### Accepted Client Slice B / C review permissions

Client v18 + Slice C is deployed and manually accepted at `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`; the release preserved existing authorization and self-review restrictions. RESOLVED close/correction uses existing CONFIRM_CLOSE/REOPEN authority, not Slice B clarification-write authorization. Durable correction history is readable independently of the narrower clarification-write permission. Shared Inbox/Task controls do not broaden backend authority.

Follow-up creation is a separate, narrower capability: independent PROBLEM_REPORT only; Executive with applicable Location access or Division Manager with exact active Task Location + Division scope. Location/Department Managers do not gain follow-up creation rights; approval/fulfillment paths remain excluded. Capability GET is read-only and returns only `canCreateFollowUp` plus responsible Division id/code/name, without broadening Request read permission. POST remains the final authorization authority.

The dated Client selector investigation found 15 active Locations, while the Administrator-labelled Executive had persisted access to three. This is correct access filtering, not a global Executive grant or missing catalog data. Create Problem Divisions follow active selected-Location mappings; memberships affect assignee eligibility, not the administrator's list of mapped Divisions. No permissions/configuration were changed during that investigation or this close-out.

Attachment list/download checks the parent Request/Task authorization server-side, not just a known UUID. Upload is additionally ownership/assignee, role/purpose and lifecycle dependent. The narrow Task source-report path requires current assignee and parent access; it is not general Request management. Signed downloads are short-lived bearer URLs: do not paste them in chat or logs.

Supersession is a controlled linked-approval operation, not deletion or arbitrary reassignment of authority. A predecessor remains historical. Completion gates are server-side and use current leaf obligations, even if the browser is stale.

Admin management scope creation/reactivation validates compatible role, active target and parents, legacy location access, and exact mapping. Membership is not required to grant a scope. Deactivation remains possible when parents become inactive. Inactive identities remain unique and are reactivated, not duplicated. No DELETE workflow.

## Authoritative code and tests

- [Task read](../apps/api/src/authorization/task-read.policy.ts), [Task write scope](../apps/api/src/authorization/task-management-scope.authorization.ts).
- [Independent Request policy](../apps/api/src/authorization/independent-request.policy.ts), [Request repository](../apps/api/src/work-requests/work-requests.repository.ts).
- [Linked approval policy](../apps/api/src/work-requests/linked-approvals.policy.ts), [linked service](../apps/api/src/work-requests/linked-approvals.service.ts).
- [Admin scope service](../apps/api/src/admin-user-management-scopes/admin-user-management-scopes.service.ts), [attachment service](../apps/api/src/attachments/attachments.service.ts).
- Reproduction groups: [MVP test gate](MVP-TEST-GATE.md). Memory mode lacks canonical scope storage and fails closed for scope-dependent grants; use PostgreSQL/PGlite evidence for persistence paths.
