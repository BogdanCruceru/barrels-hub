# Task attention, Workload and Inbox — 2026-10-26

Scope: Development/Test only (`talented-wisdom`, LEGACY v20). This dated supplement supersedes older descriptions of Inbox counting and default Task sorting. Existing local documentation edits are preserved separately.

## Behavior and authority

- Administrative closure makes an unanswered unacknowledged-assignment justification historical. No historical request/event is rewritten. Completed responses and independent clarification/review operations retain their existing authority and remain actionable when applicable.
- `/attention-overview` uses canonical Task visibility, active user roles/location access, exact Management Scope for scoped writes, current assignment cycle and latest justification review event. It is not an authorization grant: existing write endpoints revalidate each operation.
- Default Task order is **Necesită atenție**: authorized operations now; own waiting/overdue Tasks; managerial monitoring; other active Tasks; closed/no-action Tasks. Equal ranks use due date, creation date, then ID. Full authorized Task metadata precedes filtering; each Task appears once. Manual sorts and URL filters/back navigation are retained.
- Inbox separates **Acțiuni de făcut** from **Informări**, independently of read state. Read actions remain actions. The main navigation badge counts distinct outstanding Task/operation keys; linked notifications for the same Task count once. Unread information is counted separately within Inbox.
- A standalone read button does not navigate or resolve operations. Bulk read freezes explicit `{kind,id}` references before submission, uses authenticated identity, strict validation and batches of at most 100. New arrivals are excluded. Per-item read/skipped/failed results support safe retry and partial failure feedback. Existing per-user JSON read receipts are updated idempotently; no new table or migration.
- Current read snapshots are no-store, refresh on Task changes, focus, notification-read events and periodic access checks. Unavailable metadata is reported rather than treated as authority. Existing backend policies remain authoritative during concurrent state changes.

## Compatibility, verification and limits

Schema remains LEGACY v20. No migrations, schema/configuration/VAPID changes, historical cleanup or Push delivery changes. Assignment, reminder and justification Push regression tests are included. No new dependency. The experimental Web Push commit `825d823` is excluded.

Local evidence: 189 API tests (including canonical visibility/scope revocation, synthetic SQL and concurrent/idempotent read receipts), 151 Web tests, 18 Chromium cases at mobile/desktop viewports; workspace typecheck and API/Web builds. Local SQL uses disposable PGlite; this does not claim a separate hosted PostgreSQL concurrency/load test. Android physical acceptance remains Product Owner verification.

## Release and rollback

Previous verified Web/API source: `65acf2c14b43e8ccd784b80bb15262f99f2cba32`.
Previous Web deployment: `b576db5e-76a3-4882-b795-2d4b64bd8fad`.
Previous API deployment: `b372da0e-39e1-4355-9711-7b8a0dac6eb7`.
Rollback: pin both DevTest service sources back to the prior commit, preserving existing commands, variables, Edge Rules and Push settings, then deploy and verify. No database rollback is required; new per-user read markers are compatible with the prior version. New Web needs the additive overview/read API, so promote/rollback both services as a coordinated release. Other instance branches must not be changed.

## Verified hosted release

- Source Web/API: `81bd60a3804a1c3416d77e5539040f59a4d0a901`, branch `work/task-attention-inbox`.
- Web: `c23f41ae-152a-4e35-9bf5-33c71ce17652` — SUCCESS.
- API: `a35247dc-4932-4c56-9b08-6610ed3fc6ce` — SUCCESS.
- Railway: both services online, 1/1 running each, zero pending work, no deployment failures or warnings. Previous deployments remain rollback-capable.
- Web HTTP 200 and bundle contains new overview/read/sort functionality; API health/ready HTTP 200 with persistent PostgreSQL. Authenticated manager session works after application update.
- Hosted Workload: zero interventions for the tested manager. BT-2026-0040/0043 remain closed and searchable; the pending justification history is retained without a response action. Detail→list preserves search.
- Hosted Inbox: closed justification notices are Information, main action badge is zero while unread information starts at 22. Individual read confirmed 22→21 without navigation. Bulk read confirmed all 21 remaining notices; zero unread persisted after browser reload. Feedback: 21 informări marcate ca citite. No navigation occurred.
- Hosted API error-filtered runtime logs: no matching errors at verification. Local Push regressions pass; no new real Push/5-minute delivery test was triggered for this release.
- Database: LEGACY v20/schema unchanged; no direct hosted SQL write, migration, cleanup or business operation was executed by the agent. The approved UI read test changes only per-user read receipts on synthetic DevTest notices. Existing workers remain active.
- Client Production and Commercial retain the same branches/deployments; no write operation targets those projects. Push/VAPID variables, commands and protections are unchanged.
- Physical Android acceptance: PENDING. Chromium evidence is local synthetic mobile/desktop coverage, not physical-device acceptance.

## Final manual acceptance (Android and desktop)

1. Update the application when prompted; open Workload and confirm the two closed Tasks are not urgent solely for the old pending justification.
2. Task list: confirm default attention order, one row per Task and an explicit manual sort.
3. Search/filter, open a Task, then return: selection and search remain intact.
4. Inbox: unresolved operations stay Actions even when read; closed historical notices stay Information.
5. Read one new synthetic information notice without navigation, then mark remaining information read; verify count after refresh and no Task/request resolution.
6. Check mobile bottom navigation/full scroll and existing assignment/reminder/justification Push in the next normal synthetic acceptance workflow.


Project Sources update verified: `WORK-TASK-ATTENTION-INBOX-DEVTEST-RELEASE-2026-10-26.txt` added to Barrel Hub Instructor and reopened in Preview. Content includes source SHA, both deployment IDs, current behavior, test boundaries and rollback; prior sources preserved. The read count remained zero after reload. Post-release comparison confirmed identical Client/Commercial service branches and deployment IDs with no staged changes.
