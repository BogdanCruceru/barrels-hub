# Development/Test — Task UX & Chat v21 — 2026-11-18

The approved release is deployed. Product Owner acceptance is pending. This record applies to Development/Test only.

## Exact release

| Item | Verified identity |
| --- | --- |
| Source | `BogdanCruceru/barrels-hub`, `refs/heads/codex/task-ux-chat`, `18c7989aa0ea7b401a2a796eae994f62f35327e5` |
| Railway | `talented-wisdom`, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, environment `d1e67287-4880-47c7-aae5-f98f48141298` |
| API | Service `c1bb2912-88df-49d1-9d47-d8de2338050c`, deployment `d32813fb-433a-4743-90c3-62db8cdaa345`, SUCCESS, exact SHA, normal/verify and conversation enabled |
| Web | Service `424378c4-f2a9-48b1-a95c-620871339aa8`, deployment `09a5b54c-4c94-4b09-b5b1-e33dd08d8642`, SUCCESS, exact SHA |
| Hosted database | Supabase `ogjorcenpvkrknjvarve`, database `postgres`, PostgreSQL 17.6, LEGACY ledger 1–21 |
| Web entry | [Development/Test](https://barrelsweb-production.up.railway.app/) |

The maintenance API on the approved SHA was `2a7da692-aef6-4003-b590-083528ea0918`. The previous normal v20 API was removed. The API and Web proxy returned maintenance readiness, and PostgreSQL showed zero application sessions, active or prepared transactions, public write locks and pending reassignment operations. The one-shot v21 migration ran in `5d927a4d-9471-4cf4-9356-47e24c455e36`. Railway recorded one migration start and its PASS receipt at 14:35:41 Europe/Bucharest. Direct PostgreSQL checks confirmed one appended ledger entry, one new table with row-level security, owner-only privileges, five validated constraints and three valid indexes. Pre-existing data, catalog and permissions matched the frozen v20 fingerprints.

The temporary Pre-Deploy command and timeout were cleared before normal activation. Native Railway deployment pinned the exact published SHA. GitHub had no automatic release workflow for the branch. The environment had no pending operations after deployment. Update Manager was outside the operation.

## Backup and recovery

The fresh protected PostgreSQL archive, SHA-256 `c26ed6567a434db6ec82697ce9377f5d86d9703fef0913b64a413a6388ac88e6`, passed isolated PostgreSQL 17.6 restore. The application data, relevant schema and privileges matched the live source. For this release only, the Product Owner waived recovery of the 17 test photograph binaries. The inventory contained exactly those 17 objects and no uploads in progress. PostgreSQL attachment metadata was restored and the hosted Storage remained as configured.

API recovery after v21 uses the same exact v21-capable SHA with `API_SCHEMA_POLICY=verify` and `TASK_CONVERSATION_ENABLED=false`. The local rehearsal preserved the exact message and Inbox rows. The previous Web deployment `6295f3fd-6144-4455-a10b-a34a9009f9bc` at `b11f5ff60486771beafc87734e4f55bef94d020d` remains marked rollbackable by Railway. A live rollback needs the applicable authorization. The v20 API cannot start on committed v21. See the [release and rollback procedure](RELEASE-ROLLBACK.md#task-conversation--devtest-v20-to-v21).

## Hosted verification

Direct and proxied API readiness returned 200. The unauthenticated profile endpoint returned 401. The Web entry and its v21 JavaScript bundle returned 200. The active API startup log showed normal Nest startup without recorded initialization errors. Attachment API remains disabled by the existing configuration, limiting hosted photo-count verification.

Two explicitly authorized test sessions signed in successfully. The only Task written by this release check was the synthetic [QA conversation Task](https://barrelsweb-production.up.railway.app/tasks?taskId=c5490e74-e96f-437f-b4be-e4416ab6d661). The Executive Manager created and assigned it through the normal form. Changing its responsible division preserved its assignee and first conversation message. The empty approvals placeholder was hidden and the eligible assignee could see the approval request action. Managerial clarification was hidden before blockage and visible after the test assignee reported blockage. The compact Task rendered a single expandable operational-history heading. The initial codes and technical update timestamp were absent from focused Task details.

The hosted message and authorization checks passed:

- The Executive Manager sent the first message. It persisted and generated four distinct notices for the current assignee, Executive Manager, Location Manager and Division Manager. The author received none.
- A Staff account in the same location and division could see neither the focused Task nor its conversation before assignment. One normal reassignment completed with zero pending operations. The new assignee saw the original message and received zero retroactive notices for it.
- The new Staff assignee acknowledged the assignment and reported a synthetic blockage. The manager then closed the synthetic Task administratively. The new Staff assignee could still read the first message and send a second message. Both messages persisted. The second message generated three distinct notices for the currently eligible managers and none for its author.
- The manager opened the new information item in Inbox. The link opened the complete conversation on the closed Task, and PostgreSQL changed the manager's read receipt from absent to present.

Work browser screenshots show the focused Task preview, the desktop conversation and the mobile conversation at 390×510. The transcript had internal scroll at both sizes, with the input and send control visible at the reduced mobile height. The physical phone keyboard remains for Product Owner verification. Hosted photo count remains outside this check because the current attachment configuration displayed that photos are unavailable.

The scoped Railway review found zero errors in 147 API deployment log entries examined and zero 5xx responses for the scoped QA and notification-read requests in the last 201 Web HTTP entries. The Inbox read POST returned 201. These observations cover the tested window. Product Owner visual and functional acceptance remains pending.
