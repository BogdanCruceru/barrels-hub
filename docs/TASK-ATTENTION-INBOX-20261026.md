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

Hosted result and exact new source/deployment IDs will be recorded after verification. Acceptance must distinguish local automated evidence from hosted smoke checks and physical Android acceptance.
