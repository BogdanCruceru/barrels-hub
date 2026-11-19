# Task UX — conversation-based resolution correction (local, 2026-11-19)

**State: implemented and locally verified; no push, deployment or hosted acceptance.** Isolated branch `codex/task-correction-conversation`. Application base: `79c01fb178a66479c2ca0e54821401a21ba9aefc` (Development/Test Task Push Android release). The branch inherits the documentation-only closeout `1c7a6c83c4e306eba4cbb44e25e0218be1d1d397`; it has exactly the base application tree. PostgreSQL remains LEGACY v21.

## Flow and design

The previous shared review component required a separate textarea for correction despite the existing persistent conversation. Both the Inbox and Task review now offer **Deschide conversația** and **Solicită corectare**, with no separate correction field.

1. The manager sends the desired instruction using the existing authorized Task conversation. From Inbox, opening the notification retains its normal read receipt and opens the specific Task/conversation; the review remains available in Task detail.
2. The correction dialog reads the authorized Task list without cache to identify the exact current resolution/version, and reads existing conversation pages. Only messages by that reviewer strictly after the current `resolvedAt` with a nonblank valid reason are selectable. It stops pagination at the resolution boundary. There is no automatic selection, even for one message. An older page within this same resolution is available on demand.
3. The manager explicitly chooses the intended message, sees its full text as **Motivul oficial al redeschiderii** and confirms. Empty eligibility explains the need to send an instruction first. Access denial or a stale resolution blocks submission.
4. After a fresh authorized chat read, the existing `verifyTaskResolution` receives `REOPEN`, the message text as `reason`, and the pinned `expectedTaskUpdatedAt` / `idempotencyKey`. The existing transaction controls state, permissions, persistence, correction event, audit, notification and outbox. An in-flight guard prevents parallel review submissions; an uncertain response retains the exact confirmed reason, version and key for an explicit matching retry while the review context is retained. No automatic replay or new message is sent by confirmation.

No dependencies, API/schema changes, duplicate message table, new notification/Push event, Storage changes or new recovery system. The existing close action and separate follow-up form retain their meaning and endpoint. Relevant production code: `ResolvedTaskReview.tsx`, `RequestsPage.tsx`, `TasksPage.tsx`, `api.ts`, `styles.css` under `apps/web/src`. The existing conversation component is reused unchanged.

## Authorization and limitations

The dialog only uses existing authorized reads, and does not replace API checks with UI rules. Legacy review eligibility (review-manager role and Location access) is not identical to current conversation participant eligibility (assignment or applicable management scope and access). A reviewer lacking conversation access, or an environment with conversation disabled, cannot request correction through this new Web flow. No additional permission or free-text bypass is introduced; ordinary close/follow-up authority is preserved. Confirm intended reviewing-manager access and conversation availability before a release.

This is a Web UX choice and compatibility is intentional: the existing API still accepts a valid arbitrary reason from its authorized legacy clients. There is no new backend message-ID/provenance requirement, nor an atomic conversation-read permission assertion inside the correction transaction. The unchanged backend review authority, version check and receipt serialize actual lifecycle decisions. An additional mandatory server-side provenance invariant would be a different scope/contract choice. Idempotency retry state in this dialog is in-memory like the preceding review; navigation/reload is not a new durable recovery queue. After an uncertain result, verify actual Task state before starting another operation.

## Local evidence

| Check | Result |
|---|---|
| Dedicated mounted correction suite | 25 PASS of 25, also included in the five-suite result below. |
| Five focused Web suites: resolution correction, Task detail, Inbox routing/review, follow-up | 241 PASS of 253; 12 older failures reproduced with the same assertions on exact application base (10 Task navigation/filter/priority, two follow-up predecessor card expectations). No new regression detected. |
| C1 correction, C2 follow-up and persisted conversation suites | 100 PASS of 100 on an isolated disposable loopback PostgreSQL 17.11 container (existing migrations through v21); no hosted database or hosted provider. |
| Web typecheck and production build | PASS, default Barrel Hub and Report & Track branding profiles; existing build warnings retained. |
| Local Chrome, built Web bundle, synthetic API, before/after | PASS at 390×844 and 1440×960; no preselection, excluded wrong-author/old-cycle messages, selected a non-latest eligible message, showed exact reason and sent just one existing verification request with that reason to the same Task. No eligible message or denied conversation: no correction write. |
| Longer message (2,000 characters), 390×844 | PASS: scroll body (3,304 px content, 523 px visible), no horizontal overflow, confirmation footer visible, direct Task conversation link worked. No correction write in this probe. |

The focused mounted tests cover no messages, ineligible authors/old messages, exact resolution boundary, non-latest selection, cancellation, pagination, stale or missing Task/version, lost access before selection or confirmation, competing decision conflict, changed viewer/notification/assignee, exact retry/fingerprint and self-review restriction. The PostgreSQL suites verify the existing transactional persistence, authorization, concurrent correction/follow-up, idempotency and notification history on the unchanged API. For the old C1/C2 fixtures only, the disposable test process uses schema application on fresh test DBs; the hosted database was never accessed. The disposable container was removed after verification. The browser probe uses synthetic API responses; it is not a hosted end-to-end or physical-phone acceptance test.

Before/after PNG evidence is retained outside the repository alongside the local test artifacts (`inainte-inbox-mobil.png`, `dupa-inbox-mobil.png`, `confirmare-motiv-mobil.png`, `confirmare-motiv-desktop.png`, `fara-instructiune-mobil.png`, `acces-refuzat-mobil.png`, `motiv-lung-mobil.png`).

## Promotion and rollback

Separately approve Web-only Development/Test promotion after verifying actual target state, release-route eligibility and recovery gates. Retain the API, LEGACY v21, Push, photographs and all current configuration. The preceding known Web deployment is `1cd850a9-b5a0-41e9-835b-322ac7a2438c` (approved application base); reverify its availability before use. Restoring the old Web does not delete messages or history, reverse a confirmed decision, reset read receipts or replay Push. No migration/Storage intervention or new backup format is required by the code; apply the target's actual recovery policy. No automatic rollback. [Controlled release gate](RELEASE-ROLLBACK.md#conversation-based-resolution-correction--local-web-candidate).

Physical Android acceptance for the previous Push release is preserved as separate evidence. The Product Owner must validate the new flow in Development/Test after explicit approval; Client Production, Commercial and Update Manager are outside scope. Project Sources refresh remains a separate controlled step.
