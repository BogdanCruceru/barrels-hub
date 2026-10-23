# UX-2 mobile navigation fix — Development/Test release, 2026-10-23

## Current deployment
Approved/deployed application SHA: 81dc9380a64e5de09fab0cb62d3a39f577bd18bf.
Implementation branch: work/ux-2-mobile-nav-clearance.
Published branch: codex/devtest-workload-reminders-release, normal fast-forward from 62c39a2bfdf352c640e0063f777f3e84c5183ba5.
Railway: talented-wisdom / a7e9f609-19e0-43c6-bb00-0f2b0f3e6941, environment production (logical Development/Test).
Web service: 424378c4-f2a9-48b1-a95c-620871339aa8.
Deployment: 319bc210-4086-4f75-a9cb-1abe8f4501d4 — SUCCESS, 2026-10-23T05:55:01.450Z.
This supersedes the local-only status of the mobile navigation correction; preserve the earlier UX-2 release/local implementation records as history.

## Scope and gates
Only mobile CSS, associated browser tests and local implementation documentation were promoted. UX-2 62c39a2 is an ancestor; experimental Push 825d823 is not.
Hobby deployment availability confirmed from Railway official incident status and successful target build. GitHub source access/build succeeded.
Client API/Web still follow owners-release; Commercial API/Web commercial/simple-supabase; no other-instance branch was changed.
Web autodeploy disabled, operator-only and block-others Edge Rules retained. No staged/applying changes before or after.
No secrets read/exported, no credentials/configuration/permissions changed, no Push activation.
API stays b5510fba5ccca9dcc7120486a7cd9a0a7330ee34, deployment 52f00183-9146-46f0-b18c-86d3e4b70800; no API deployment.
Database remains the existing LEGACY v20 context; no SQL/migration/backup/restore or business mutation was executed.

## Hosted browser verification
Existing managerial session retained; PWA update applied through its normal update prompt.
Actual served mobile surface is opaque rgb(255,253,248), fixed bar 63px; shared --mobile-safe-area resolves 0px in Chromium and shell padding is 84px.
Home and Inbox inspected at actual 390x900 and 360x640 viewports, after full native scroll:
- Home 390: final card bottom 784.22px, bar top 837px, clearance 52.78px.
- Inbox 390: final card bottom 783.80px, clearance 53.20px.
- Home 360: final card bottom 523.94px, bar top 577px, clearance 53.06px.
- Inbox 360: final card bottom 523.80px, clearance 53.20px.
No horizontal overflow (document width 375/345px within 390/360px viewports).
Tasks -> existing synthetic task detail -> Back to list: PASS, SYNTHETIC search filter preserved. No task action submitted.
Requests and Managerial Workload loaded, navigation correct, no horizontal overflow or visible alert in inspected state.
No JavaScript error entries in the inspected browser tab. Mobile viewport override reset after testing.
HTTP/API read requests succeeded (200 or cached 304); runtime error count in inspected Web startup logs zero. Existing Caddy formatting/internal HTTP2/3 warnings remain.
An attachments task GET returned 503; this is consistent with the documented disabled Dev/Test attachments capability, not evidence of successful photo functionality. The route was not repaired or enabled; API/source/configuration unchanged.
Safe-area with a nonzero inset was validated locally by the accepted synthetic 32px checks; hosted Chromium reports zero. Physical Android safe-area acceptance is still PENDING.
Reused local proof: 18 Chromium + 30 AppShell PASS; typecheck/build PASS; 24 before/after scenario pairs and 96 PNGs. No unnecessary rerun.

## Isolation and rollback
Client API/Web unchanged at deployments 16108e58-187c-4cad-816e-dccf7af71953 / 13dbe738-54c6-4b19-9083-647d3ca64da7.
Commercial API/Web unchanged at 5244ab84-6f7c-4f06-9a70-31794d048d66 / 4b01df3d-fcb1-49d7-89e5-7b02b785f487.
Rollback target: prior Web f2d23c1b-5a14-4968-9f97-f9b4ba8da146, SHA 62c39a2bfdf352c640e0063f777f3e84c5183ba5, confirmed canRollback/canRedeploy before and after release. No rollback executed; API/DB require no change.
Preexisting uncommitted docs/05-ui-spec.md, docs/AI-PROJECT-CONTEXT.md, docs/PROJECT-CURRENT-STATE.md and docs/UX2-DEVTEST-RELEASE-20261023.md remain byte-identical and excluded from the release and closeout changes.

## Acceptance
Technical hosted mobile navigation fix: PASS.
Physical Android acceptance: PENDING. Operator should verify Home suggestion card and final Inbox information card at full scroll, opaque navigation and normal UX-2 navigation. No new feature/Push work authorized.
