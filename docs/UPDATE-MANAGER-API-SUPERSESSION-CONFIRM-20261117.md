# Commercial administrative recovery confirmation — 2026-11-17

## Desktop delivery and owner handoff — 2026-11-17

The separately authorized pinned commit `5ccbaaa750b6c46bf49e4ebc9b0311ed98d13138` is now published and active via the Desktop shortcut. The six Railway service sources tracked other branches, the checked workflow was manual, and all six active deployment IDs and statuses matched before and after publication. The previous `b38427e` installation and its verified shortcut copy remain available for rollback with current state.

Desktop launch and Railway viewer connection passed. The journal passed read-only integrity and byte-hash checks, with three prior Web confirmations and the original `STOPPED / RECONCILIATION_REQUIRED` operation retaining `SIGNAL=UNKNOWN`. `UNKNOWN_SUPERSEDED` remained absent at handoff. Existing DPAPI credentials were retained. Four files matched their original hashes and the viewer credential was renewed by the normal connected startup. The protected local installation receipt records the shortcut and rollback paths.

At 22:08 Europe/Bucharest the installed verifier returned a trusted compound cold-stop recovery review for Commercial e24 G2, deployment `ea6c848f-ac9a-424c-9d11-cb12cd124e0c` and sole running replica `2786701c-03ea-4868-9348-61dbfa140a61`. Commercial is selected in Update Manager. The owner clicks **Verifică recuperarea generației API**, checks the displayed G2 ID and presses **OK**. The installed version collects fresh evidence after OK and appends only if the same recovery still passes. The owner's normal API installation is a separate action after the manager reports the recovery recorded. No hosted mutations or journal supersession were performed during delivery.

## Scope and verified state

This is a local correction, not a Desktop delivery or real-journal reconciliation. Installed manager remains `b38427efe1f46756ac3d40555c39d00a23e0a98e`. The existing Commercial baseline G2 is deployment `ea6c848f-ac9a-424c-9d11-cb12cd124e0c`, replica `2786701c-03ea-4868-9348-61dbfa140a61`, application `e24a1e8c81245eeaf079917c59baa5cb4422b29b`. The prior recovery's technical and authenticated checks are reused. A fresh read-only Railway overview in this task confirms that same SUCCESS deployment, one running replica, no pending work/failures and unchanged Commercial Web. No Stop, signal, Remove, restart or deployment was sent. Candidate `70ec476...` is not installed.

The real core-v5/API-v1 SQLite was opened read-only. `quick_check=ok`, zero foreign-key errors, all nine original table schemas/row hashes unchanged, and file SHA-256 `62461dee053de31b6cf64e464053c816015f20da5caff8b159a8fdcc50ac729e` matches the protected pre-confirmation receipt. There is no `api_release_supersessions` table or UNKNOWN_SUPERSEDED row. Attempt `f63ec923-6ac8-4047-b802-e3a8341ab87b` remains STOPPED / RECONCILIATION_REQUIRED with one UNKNOWN SIGNAL and no REMOVE/DISPATCH. No actual journal write, copy, reset or deletion is part of this task.

## Diagnosis and evidence limit

The old dialog submits the review obtained **before** opening the blocking native confirmation. Its trusted proof expires 30 seconds after observation; on the cold path, additional mandatory checks already consume part of that time before the dialog appears. An operator delay can therefore invalidate a previously valid review. Coordinator and journal correctly refuse expired evidence. The server then collapses thrown confirmation failures into `API_OPERATION_BLOCKED`; the UI collapses this and other errors into the same generic recovery-failed message.

There is no retained local HTTP failure log/response or precise operator-acceptance timestamp for the reported historical request. Its exact rejection code cannot be recovered from an unchanged journal. Expiry is the demonstrated failure mechanism and likely explanation, not a retrospective certification that session/journal failure was impossible. Controlled old-version reproduction returns the owner's exact generic message when the post-dialog proof is expired. Separate real coordinator/controller clock tests exercise the actual 30-second boundary on temporary SQLite.

## Minimum correction

After one explicit recovery confirmation, the UI performs one new **read-only** recovery review. This reruns the existing trusted provider/data/recovery checks; it neither repeats an effect nor starts recovery from the beginning. The server supplies an opaque SHA-256 binding over the fixed release profile, original operation/evidence, complete successor baseline (deployment, replica, image, configuration, Web and process identity) and recovery checkpoint. Observation timestamps/challenges are deliberately excluded from that comparison, not from freshness checks.

The new review must have the same binding and successor deployment as the one shown for consent. Any changed identity/configuration/checkpoint, missing/blocked proof or invalid session stops without POST. Only the newly issued, still-fresh one-use challenge is submitted, once. Evidence TTL remains 30 seconds in controller/coordinator/journal and cold-proof validation. There is no extended proof authority, retry loop, automatic resubmission after an uncertain write, or permission to deploy.

Confirmation errors now expose only fixed safe categories: expired review, invalid review, session/owner/consent failure or unconfirmed journal append. Raw exception messages, variables, SQL, cookies and credentials are never rendered or logged. A journal error is described as unconfirmed, not as proof that nothing committed; pending/history must be read before further action. Original records, audit format, SQLite versions, DPAPI, Web execution and normal API lifecycle fences are unchanged.

## Validation and rollback

**208 tests PASS in eight affected suites**, including the focused 42-case confirmation/browser/supersession subset. The old implementation first failed the new expiry-boundary browser reproducer with the exact generic message reported by the owner; this expected reproduction failure is not counted as a final passing run. Typecheck (`tsc --noEmit`), API build (`nest build`), diff and security/data review PASS. Unchanged contracts/dependencies and accepted large application/checkpoint evidence were reused; no application suite or backup was repeated.

Focused tests cover fresh review after consent, changed binding/generation, cancelled consent, blocked review, safe diagnostics, exact backend expiry, consumed challenges, owner/session rejection, transactional journal rejection and unchanged original rows. Relevant coordinator, native-runtime, cold-proof, native-effect boundary, shared Web and selector regressions also pass. Tests use local Chromium, synthetic Railway/runtime evidence and temporary SQLite; they are not evidence of a hosted lifecycle or successful real-journal append.

The patch changes only the recovery confirmation/review response and safe diagnostics. It requires no API, database or SQLite migration. Desktop delivery must pair its HTML and backend; a new UI against an old backend fails closed on the absent binding. Rollback selects the preserved b38427e launcher/source and keeps the current journal and DPAPI files. Never restore an older SQLite file or viewer credential. The older UI retains its short confirmation-expiry limitation.

## Separately authorized continuation

1. Publish/install this exact reviewed manager candidate only after separate authorization; preserve journal/configuration/DPAPI and prior launcher.
2. Reopen the manager to obtain a valid local session. Select Commercial and **Verifică recuperarea generației API**; verify G2 is still the same exact baseline, then approve only UNKNOWN_SUPERSEDED. The UI rechecks after OK and appends through the existing mechanism only if all checks pass. This needs Railway reads, not further hosted mutations or a new baseline generation.
3. Read back the append, original rows and integrity. UNKNOWN SIGNAL remains historical and is never reclassified as no-effect. If unconfirmed, STOP/read before any further attempt; do not repeat a hosted effect or overwrite the journal.
4. Only after reconciliation is confirmed may the owner personally initiate the separately approved future API update. Its normal lifecycle, recovery expiry and uncertainty gates remain mandatory. This task does not authorize candidate installation. No backup or large application suite needs repetition solely for this correction.

The existing limited Commercial recovery acceptance expires at 23:59:59 Europe/Bucharest on 17 November. It is not extended here. FULL RESTORE/Vault/ownership/authentication/Storage recovery and post-snapshot/local-copy limitations remain unchanged. No Product Owner recovery acceptance is inferred from local test success.
