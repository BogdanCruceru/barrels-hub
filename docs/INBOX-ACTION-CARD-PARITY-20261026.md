# Inbox badge/card parity — local correction, 2026-10-26

Current outcome — 2026-10-27: both fixes are now released at 05c305d. See [verified final release](INBOX-FINAL-DEVTEST-RELEASE-20261027.md). The record below is historical and preserved.

Status: local implementation accepted and pushed; the separately authorized DevTest API-first release attempt was blocked by Railway build infrastructure before compilation. The correction is NOT live. See [release attempt and current state](INBOX-ACTION-CARD-PARITY-DEVTEST-RELEASE-20261026.md). The local-only evidence below is historical and is preserved.

## Evidence and cause

Baseline branch `work/task-attention-inbox`, HEAD `e14c5ce1736340586df80e821f4d805044d493e8` (documentation after deployed Web/API `81bd60a3804a1c3416d77e5539040f59a4d0a901`). Dirty UI/context/state documents and the untracked UX-2 release record were present before this work and remain byte-identical and excluded.

Read-only DevTest SQL confirmed BT-2026-0044: ASSIGNED, no acknowledgement, current native assignment cycle started 2026-10-26 09:25:20 UTC and not ended, active assignee with Location access, zero justification requests in that cycle. The assignee is a LOCATION_MANAGER; that role alone does not receive Task-management write authority. The existing Executive/exact-scoped Division-manager policy is still required for requesting a justification. The TaskJustifications service permits that request when authorized, ASSIGNED/unacknowledged and with no existing request for the current cycle.

The old overview counted every authorized Task with actions or personal priority 2. The old Inbox separately fetched `/requests/tasks` and filtered to `assigneeId === principal.userId && status === ASSIGNED`. A manager could therefore have a real **Solicită justificare** action on somebody else’s Task, contributing one distinct Task key to the badge, while there was no notification/request/own-assignment card to render. Own overdue/actionable Tasks outside ASSIGNED could also lack a card. Unread information could correctly be zero. Periodic refresh cannot repair a deterministic difference between the two projections.

Boundary: current authenticated hosted identity and exact live overview JSON could not be reverified in this run: browser session verification and direct API readiness returned HTTP 503. Railway read-only status nevertheless reported the same Web/API deployments SUCCESS/online, 1/1 replicas, no staged work. No restart, configuration change or recovery attempt was made. The reported manager action, verified Task state and code reproduce the defect exactly; attribution to the current browser identity remains subject to that visibility limit. No hosted Task page was opened, no mark-read action or write SQL was run.

## Minimal correction

- Add `taskActions` to `AttentionOverviewDto`: server-owned authorized Task actions which do not already have an actionable notification/request representation.
- Compute badge keys from that projection plus actionable entries; preserve per-Task deduplication and independent request keys. Action rows are derived after linked-request classification.
- Inbox renders these returned Task states directly, with their authorized reason and actual status, instead of independently selecting own ASSIGNED Tasks. The existing Task-detail link is reused. No new direct operation/button or authority grant.
- Remove the redundant Task-list fetch from the Inbox notification loader. Existing access/Task/focus/15-second/notification refreshes and fail-closed snapshot behavior remain in place.
- Information/read history, read receipts, Task ordering, canonical role/scope/Location/cycle policies, Push/VAPID and schema v20 are unchanged.

## Verification

- 21 API tests PASS: no-notice manager card, badge/card key parity, deduplication against actionable notices, assignment/ACK/reassignment changes, bounded read safety and real canonical role/Location/exact-scope revocation on disposable local PGlite.
- 85 Web tests PASS: manager card before Information with empty personal Task/notification lists, no redundant Task-list fetch, own assignment changes, removal on resolution/revocation refresh, Inbox filters/read navigation and badge polling/access regressions.
- 20 Chromium tests PASS: explicit manager badge 1/card without a manager notification at 390px and 1280px, plus existing mobile/desktop Task/Inbox/navigation clearance checks. All data synthetic, unexpected writes rejected by the local fixture.
- Workspace typecheck and API/Web builds PASS. Existing Vite configuration/bundle warnings remain, unrelated to this fix.
- No hosted write, push, deployment, migration, Push/VAPID/configuration or other-instance operation. Local SQL fixtures only use a disposable synthetic database. No hosted load/concurrency or physical Android acceptance is claimed.

## Compatibility, risk and rollback

Risk: low; this changes projection/presentation, not operational permission or persistence. Existing Web tolerates the additive API field. A future separately authorized release should update API before Web, because the corrected Web expects `taskActions`. Do not publish this Web alone against the old API. Keep the previous release available for a coordinated rollback. No database rollback is necessary.

Local rollback: revert only the focused correction commit; preserve all preexisting uncommitted documents. Hosted source remains unchanged, so no hosted rollback is needed now. Project Sources were not modified during this local-only task.
