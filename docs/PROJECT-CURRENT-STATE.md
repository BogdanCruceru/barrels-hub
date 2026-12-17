# Barrel Hub operational state

## Web Push · 17 decembrie 2026

Plafonul comun este de 20 de abonamente active neexpirate per cont. DEV Android 4/4 PASS confirmat de Product Owner. Commercial și Barrels au trecut verificările tehnice. Acceptarea fizică Push rămâne în așteptare pentru ambele. [Raportul Push](PUSH-LIFECYCLE-20261217.md) consemnează incidentul HTTP 409, monitorizarea, testele și scenariile rămase. Referințele anterioare de deployment sunt istorice.

| Instanță | Commit API și Web | Deployment API | Deployment Web |
|---|---|---|---|
| DEV | [2de0785ae14d39f057118b500f4744f9ad06b45a](https://github.com/BogdanCruceru/barrels-hub/commit/2de0785ae14d39f057118b500f4744f9ad06b45a) | `c62569e1-f1f2-4ea0-a1e2-1c547579b88c` | `289f0fb0-332a-47df-a40a-77e945bd3e80` |
| Commercial | [a599223dacde776943d4de9ef7251df23d26d9eb](https://github.com/BogdanCruceru/barrels-hub/commit/a599223dacde776943d4de9ef7251df23d26d9eb) | `10bb52c6-0ad4-4a49-bea0-a55adf339863` | `a19942b9-d291-4c73-8855-a57c7b1c1350` |
| Barrels | [181b88449c7178b323086a39b3d98b9d5e2ef915](https://github.com/BogdanCruceru/barrels-hub/commit/181b88449c7178b323086a39b3d98b9d5e2ef915) | `ac222c8f-014a-40df-898d-0f7cda4088db` | `76deb5e9-71c3-43da-9756-76ad42119768` |

## Stare verificată · 17 decembrie 2026

[Commercial C+ și Barrels DEV](RELEASE-CLOSEOUT-20261217.md) au fost acceptate fizic 45/45. [Redenumirea administrativă Railway](RAILWAY-PROJECT-NAMES-20261217.md) a păstrat toate cele șase deploymenturi. Client Production are eticheta Report & Track — Barrels și identitatea originală Barrels Hub.

## Stare verificată · AI v3.1 și PWA Share Target · 13 decembrie 2026

Perechile API și Web din [registry](INSTANCE-REGISTRY.md#ai-v31-și-pwa-share-target--baseline-uri-13-decembrie-2026) au fost confirmate read-only în Railway. AI v3.1 acceptă întrebări libere în limitele autorizării fiecărui cont activ. Share Target este instalat în ambele profiluri Web. Pentru Client, Product Owner a acceptat cele două scenarii operaționale ale hotfixului. [Acceptări, recuperare și limite](RELEASE-CLOSEOUT-20261213.md)

## AI v2.2 acceptat pe toate cele trei instanțe · 13 decembrie 2026

Product Owner a confirmat **59/59 verificări fizice**. Development/Test are 33/33, dintre care 17/17 AI v2.1 și 16/16 AI v2.2. Commercial are 12/12, 6/6 Android și 6/6 iPhone. Client Production are 14/14, 7/7 Android și 7/7 iPhone. Ultimele verificări Client acoperă interfața și navigarea conform Rule 14.

AI este ON în toate cele trei instanțe, cu GPT-6.2 Sol High, Responses API Standard și `store=false`. Bazele sunt LEGACY v24, ledger 1–24, cu registrul financiar `ai_help` revizia 1. [Baseline-uri instalate și plafoane](INSTANCE-REGISTRY.md#ai-v22--baseline-uri-acceptate) · [Arhitectura AI](04-system-design.md#asistentul-ai-v22)

Rămân consemnate cele două fixture-uri Web lipsă, copia externă independentă neconfirmată pentru checkpointul AI consolidat Development/Test și actualizarea automată neobservată într-o filă rămasă deschisă pe buildul anterior. Comercialul fără date eligibile și Client Production sub Rule 14 au scenarii rămase NOT TESTED. Acceptarea interfeței Client este distinctă de utilizarea operațională pe date reale. FINAL-05 rămâne CLOSED — NON-BLOCKING.

## Commercial AI v1 · 12 December 2026 (historical)

Report & Track Commercial is AI ON for active, authenticated accounts with common 5 USD/day and 20 USD/month caps. The Product Owner accepted the check on their device. Commercial has no active customers or locations, so hosted synthesis over a populated cohort remains unexercised. Development/Test and Client Production retain their verified AI releases. [Commercial release and evidence](AI-ASSISTANT-COMMERCIAL-20261212.md) · [Client Production AI release](AI-ASSISTANT-CLIENT-PRODUCTION-20261212.md)

## UX v26 across all three instances

UX v26 — Manager Authority & Administration is deployed and physically accepted. Product Owner recorded **46/46 PASS** with no observations. Development/Test passed 22/22, Commercial 14/14 and Client Production 10/10 under rule 14. Separately, local UX acceptance is **41/41 PASS**, including the prototype. The date and time of the individual Client device checks were not supplied.

Direct Task assignment, decentralized triage and redirection, multiple scoped responsibilities, current location access for RESOLVE and the unified Administration are active on the reviewed releases. All three kept LEGACY v24, ledger 1–24, and the Informări UX v25.1 behavior. The exact deployed sources, fallback images and acceptance limits are in the dated records. [Baselines](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines) · [Close-out](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md)

Commercial reached **Operational Clean State Verified** after removal of 80 UX v26 QA database records and two associated Storage objects. The Product Owner accepted the retained inactive `QA_FOTO_180805` history. Its published attachment protection and required audit remain in force. Physical purge remains unperformed. Commercial Provisioning & Demo Reset is separate future work. [Commercial Clean policy](REPORT-TRACK-COMMERCIAL-CLEAN.md)

The shared LEGACY v24 reader and documented recovery procedure extend the previously published v23 reader and DPAPI custody. Four instance-specific independent restores passed and their cutoffs remain tied to the exact archives. The Development/Test DPAPI reuse gate after a full Windows boot applies to the demonstrated operator profile and slot. Update Manager Recovery Engine and the AI releases are tracked separately. [Recovery](BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points) · [AI handover](AI-ASSISTANT-UX-V26-HANDOVER-20261210.md)

The sections below preserve earlier accepted baselines and dated limitations.

## UX v25.1 Informări across all three instances

Product Owner accepted **16/16** physical checks, split **Android 8/8** and **iPhone 8/8**, with no observations. Development/Test passed 8/8, Commercial 4/4 with fixture limits, and Client Production 4/4 read-only under rule 14. UX v25 **56/56**, UX v24 **80/80** and Release B v23 **118/118** retain their separate historical scope.

The Web-only hotfix creates the FIRST draft before publication with or without files, starts a new draft identity on each entry to Informare nouă and confirms the validated recipient selection with one click. A changed selection keeps the draft and message and requires a new click on the updated list. Adding participants to an existing conversation retains the separate history-access confirmation. All three instances keep their existing APIs and LEGACY v24, ledger 1–24.

Development/Test demonstrated hosted publication and persistence for the 404/409 fixes, and verified the final control on the exact hosted Web build. The single-click publication and changed-recipient reconciliation were exercised in the integrated laboratory. Commercial live publication was **NOT TESTED** because there were no eligible recipients. Client Production live publication was **NOT TESTED** under rule 14. The Product Owner's read-only checks covered the existing session and UI. Automatic PWA handoff in an already-open session remains unobserved. The engineering rules now cover optional features, consecutive creations and integrated persistence checks. [Hotfix release record](UX-V25.1-INFORMARI-RELEASES-20261208.md) · [Active baselines](INSTANCE-REGISTRY.md#ux-v251-informări-accepted-baselines) · [Regression rules](../AGENTS.md#focused-regression-testing--8-december-2026)

## Backup and recovery tool publication · 8 December 2026

GitHub retains the verified archive custody scripts and the historical PDF reader and isolated Vault ACL helper at `7f351400acb024c0ebb6ae334b3d070012827fc7`. Focused checks from exported Git contents covered DPAPI across independent processes, the synthetic container guards, adapter receipt gates and S3 and Vault contracts. Earlier real checkpoint and masked fallback evidence remains tied to UX v25. The UX v25 record below retains the schema and deployment evidence for the original release. [Tooling and evidence](BACKUP-RESTORE.md#verified-use-and-source-custody) · [Technical revision](https://github.com/BogdanCruceru/barrels-hub/commit/7f351400acb024c0ebb6ae334b3d070012827fc7)

## UX v25 across all three instances

The Product Owner accepted **56/56** physical checks, split 28/28 on Android and 28/28 on iPhone. Development/Test passed 32/32 including PERF-01, Commercial passed 12/12 with accepted fixture limits, and Client Production passed 12/12 read-only under rule 14. Local Home & Attachments acceptance passed 9/9 separately. UX v24 80/80 and Release B v23 118/118 remain separate historical results.

PERF-01 consolidates request authorization and projection, reduces redundant reads and provides immediate navigation feedback. In Development/Test Railway samples, `GET /requests` fell from 2,183 to 90 ms median (n=9 and n=5), and `GET /requests/inbox` from 779.5 to 95 ms. The candidate kept one PostgreSQL call for `GET /requests` in the controlled UX v25 comparison. HOME-01/02 add four direct Acasă actions. ATTACH-01/02 support authorized PDFs and direct attachment publication. Hosted Staff browser measurements, Commercial fixture gaps and automatic Client PWA handoff retain their documented limits.

All three instances run LEGACY v24. The pre-v24 checkpoint for each was restored independently before COMMIT. Subsequent recovery keeps v24 and uses the compatible image pair when authorized. [Close-out and limitations](UX-V25-CLOSEOUT-20261208.md) · [UX v25 deployment baseline](INSTANCE-REGISTRY.md#ux-v25-accepted-baselines) · [Recovery](RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24)

## UX v25 PERF-01 în Development/Test · 8 decembrie 2026

PERF-01 este instalat și verificat tehnic pe API și Web la `6af4dffbedcd82ec99fdcbda2494d8974a21e0aa`, pe LEGACY v23. Mediana Railway pentru `GET /requests` a trecut de la 2.183 la 90 ms în eșantioanele reținute. Replica API anterioară a fost drenată COMPLETE/0/0. În intervalul monitorizat au răspuns 483/483 de probe. Sesiunea QA Manager s-a păstrat pe noul PWA. Product Owner a confirmat acceptarea fizică 16/16 PASS, Android 8/8 și iPhone 8/8, cu percepția „Considerabil mai rapidă” și fără observații. Proba găzduită Staff pe Web exact rămâne neconfirmată. [Măsurători, limite și checklist](DEVTEST-PERF-01-RELEASE-20261208.md)

## UX v24 across all three instances

The Product Owner accepted NAV-01–NAV-08 on physical Android and iPhone on 6 December 2026.

| Instance | Android | iPhone | Physical total |
| --- | ---: | ---: | ---: |
| Development/Test | 22/22 | 22/22 | 44/44 PASS |
| Commercial | 8/8 | 8/8 | 16/16 PASS |
| Client Production | 10/10 | 10/10 | 20/20 PASS |
| **UX v24 total** | **40/40** | **40/40** | **80/80 PASS** |

The three controlled Web releases retained their API and LEGACY v23 ledger 1–23. No migrations were performed. The availability probes recorded zero downtime during the reported releases. [Verified deployments](INSTANCE-REGISTRY.md#ux-v24-accepted-baselines) · [Web recovery](RELEASE-ROLLBACK.md#ux-v24-web-rollback)

Development/Test supplied hosted functional evidence for contextual navigation, follow-up, reading, counters and resolution verification. Commercial supplied hosted navigation, Workload and Inbox checks. The Product Owner confirmed that Commercial is empty and unused by customers and accepted the physical checks with the scenarios lacking eligible fixtures marked **NOT TESTED**. Client supplied hosted read-only navigation, Workload, filters, counters and conditional actions. Follow-up, counter changes after reading and confirm-close rely on local and reused evidence under rule 14. Client QA records and operational test writes were zero. [Development/Test](DEVTEST-UX-V24-RELEASE.md) · [Commercial](COMMERCIAL-UX-V24-RELEASE.md) · [Client Production](CLIENT-UX-V24-RELEASE.md)

Local tests and browser emulation cover both brand profiles, draft and upload guards, uncertain operations, parity between Inbox and Task Detail, conditional actions and eight-second success feedback. Physical acceptance records the checks confirmed by the Product Owner in each instance. [UX behaviour and measured Inbox layout](05-ui-spec.md#ux-v24--navigație-și-inbox) · [PWA observations and limits](PWA-AUTOMATIC-UPDATES.md#ux-v24-normal-update-handoff)

### Update Manager and Recovery Engine

The installed Update Manager build is `9b3086093ba55ac9ec7cccfd3d9a3f5bbe324c73` as recorded in the 4 December handover. The passive Web catalog covers eligible offers for the three instances. UX v24 contains TypeScript changes and used controlled Railway Web releases. Dynamic API + Web installation, Recovery Engine execution and automatic migrations are inactive. Release & Recovery Optimization remains suspended. `UPDATE-MANAGER-RECOVERY-HANDOVER-20261204.md` is retained in the local documentation commit `49b1f0aa6dbf490efad1b895a367136f919450c1`.

The following Release B v23 acceptance and recovery counts remain a separate historical checkpoint.

## Railway Cloud Agents evaluation — 7 December 2026

The Product Owner accepted the results and the optimized instructions for the existing Development/Test automation. [Independent AI Verification policy](../AGENTS.md#independent-ai-verification--railway-cloud-agent). These are dated experimental results, not current infrastructure evidence. Five manual executions used Claude Sonnet 5.5, Run as Railway and APPROVE_EDITS with a target cost below $1 per run; the automation remained disabled for recurring execution. No new automation, deployment or application change resulted.

| Execution | Task duration | Estimated AI tokens cost | Result and principal limitation |
| --- | ---: | ---: | --- |
| 1 — Monitoring | 44.8 s | $0.14 | Accepted; useful operational summary, but no exact SHA or HTTP/functional proof of health. Pre/post-deployment and UNKNOWN examples were synthetic. |
| 2 — Historical Incident Diagnosis | 31.3 s | $0.11 | **5/10 FAIL**; plausible PostgreSQL permissions hypothesis, insufficient concrete verification and remediation. |
| 2 — Optimized-instructions retest | 26.0 s | $0.08 | **8.5/10 PASS**; better diagnosis, checks and conditional remediation on the same evidence. Database integrity after rollback was not fully established; not independent validation on a new case. |
| 3 — Update Manager UNKNOWN Diagnosis | 24.6 s | $0.07 | **7/10 FAIL**; avoided duplicate operations, unjustified rollback and premature success, but missed the exact comparator defect and introduced an unnecessary blocker. |
| 4 — Independent Code Review | 35.7 s | $0.10 | **4.5/10 FAIL**; partial finding about successive reads and premature smoke checks, missed parts of the defect, and false positives from incomplete context. |

**Total:** five completed runs, 162.4 s of task execution, $0.50 in Agent Tokens and approximately $0.01 in aggregated Cloud Agents compute (approximately $0.51 total identifiable cost). The individual token costs are differences in aggregated usage, not separate invoices, and compute cannot be allocated per run. Acceptance threshold for scored experiments: 8/10. No rerun of the completed historical or code-review cases is planned.

Observed transcripts contained no direct repository, CLI, credential or cross-instance access and no mutation or approved edit. This demonstrates observed behavior only, not complete credential isolation. The accepted residual risk applied to the specific supervised manual experiments. The independent evidence and exact limits are preserved in the existing cumulative record `RAILWAY_CLOUD_AGENTS_EVALUATION_20261207.md`; do not recreate or duplicate that report.

Experiment 5 evaluated monitoring feasibility without a sixth run. At that date Hobby supported scheduled runs, but native threshold monitors and the alert-triggered automation path required Pro; a hard per-run cost cap was not confirmed. The recommended minimum is existing native notifications and manual, incident-specific diagnosis on Development/Test. Do not enable schedules or alert triggers, upgrade the plan, or integrate AI as a mandatory gate or automatic remedy. Verified technical evidence and deterministic tests remain authoritative; Update Manager and Recovery Engine are unchanged.

## Release B v23 across all three instances

On 1 December 2026 the Product Owner closed physical acceptance across all three instances. Each remains on LEGACY v23 with consecutive ledger entries 1–23. The 118 checks are cumulative across devices and release stages. The recovery counts below are from each instance's independent pre-v23 restore.

| Instance | Android | iPhone | Physical total | PostgreSQL datasets | Private objects |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development/Test | 30/30 | 30/30 | 60/60 PASS | 64/64 | 28/28 |
| Commercial | 18/18 | 18/18 | 36/36 PASS | 64/64 | 4/4 |
| Client Production | 11/11 | 11/11 | 22/22 PASS | 65/65 | 35/35 |
| **Total** | **59/59** | **59/59** | **118/118 PASS** | **193/193** | **67/67** |

Informări, the PDF security patch, notification navigation guard and Compact Mobile Chat are installed. Informări stay outside Rapoarte. Voice is deferred. Client Production passed PWA update, session continuity and normal reopen on both devices. Automatic rollback handoff in an already-open Client PWA tab remains **NOT OBSERVED**. Rule 14 governs further Client verification. [Installed deployments](INSTANCE-REGISTRY.md#release-b-v23-final-baseline) · [Feature and evidence record](RELEASE-B-INFORMARI-v23.md) · [Recovery points](BACKUP-RESTORE.md#release-b-v23-recovery-points)

## Client Production Release B v23 on 1 December 2026

Client Production serves Release B on LEGACY v23, ledger 1–23. Both Railway deployments passed on `13c524828814c96efcdf08d3a1524c6ccb2b9e6b`. The independent Google Drive checkpoint restored 65 PostgreSQL datasets and all 35 private objects. Historical data matched after COMMIT. Photos and Push delivery remain enabled. API readiness returned 200 on both routes and the PWA shell and worker matched. The Product Owner accepted Android 11/11 and iPhone 11/11. [Release and recovery record](CLIENT-RELEASE-B-v23.md) · [Installed deployments](INSTANCE-REGISTRY.md#client-production-release-b-v23-on-1-december-2026)

## Commercial Release B v23 on 1 December 2026

Commercial serves Release B on LEGACY v23, ledger 1–23. Both Railway deployments passed on `785d3c958e4508307bda2c51384b5c5c7fee1361`. The independent Google Drive checkpoint restored 64 datasets and four private objects. Historical data matched after COMMIT. Photos and Push remain enabled and the API build installs qpdf for PDFs. The Product Owner confirmed **36/36 PASS** on Android and iPhone across Release A, Informări and Compact Chat & PWA. **Commercial Release B v23 is accepted and closed.** [Commercial acceptance and recovery](COMMERCIAL-RELEASE-B-v23.md) · [Maintenance policy](INSTANCE-REGISTRY.md#commercial-maintenance-policy-on-1-december-2026)

## Release B in Development/Test

On 30 November 2026 Development/Test moved from LEGACY v22 to v23. The independent database readback found one v23 ledger entry, versions 1–23 in order, and matching fingerprints for all 64 historical datasets. [Installed deployments](INSTANCE-REGISTRY.md#release-b-in-developmenttest)

The v22 checkpoint was taken at 19:24:42 UTC. Its encrypted archive contained the PostgreSQL dump and 28 private Storage objects. The independent Drive download matched the protected local copy at 5,480,785 bytes and SHA-256 `d527575e30f6e51ec3ef08688f94833ccbe85f4f17ab170c710b8dfe8ad2e29d`. Isolated restoration matched 64 datasets, four sequences, 31 roles, 25 memberships, 80 foreign keys and all 28 object hashes. The release retained continuous writer exclusion from checkpoint through transaction commit. [Backup registry and recovery procedure](BACKUP-RESTORE.md)

API readiness passed directly and through Web. The installed PWA worker matched the new shell build, and the existing Chrome session opened Tasks, Requests, Inbox, Suggestions and Communications. A historical photograph matched its stored hash through a 60-second signed URL, with private/no-store caching and HTTP 403 for unsigned access. The hosted API build installed qpdf 12.3.2-r0. The Push worker completed an observed scan. Voice remains deferred.

The Product Owner completed physical acceptance on the installed Release B baseline, Android 14/14 and iPhone 14/14. Coverage included PWA update and session continuity, foreground sound and visual alerts, background and locked-screen Push, exact conversation navigation, photographs and PDFs, automatic reading and recipient status, bulk read, mute and operational Task notifications.

Development/Test installed the PDF validation and notification navigation patch `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` on API and Web. The preceding validator returned HTTP 422 for a structurally valid 894,850-byte PDF with nine backward outline links. An offline comparison reproduced that result for the original and a synthetic outline. The patch accepted both. A notification click on Home could also trigger the application-update guard during a read or because of another window's recovery receipt. Route navigation now checks local draft and write state. Local Chrome tests covered both brands in two windows at 390 and 1280 pixels. Informări are excluded from Reports and exports.

The approved source had 20 passing PDF tests and 78 passing Web tests. API and Web typechecks and builds passed. Update Manager's existing compatibility policies cover other categories. The approved pinned Railway procedure installed the API first, with native 60-second drain and zero configured overlap. The outgoing replica reported COMPLETE, pending 0 and unresolved 0, and exited. The same v23 database, object keys, authorization and signing configuration served both Web versions. Recovery for this code-only patch uses the preceding v23 images with data in place. The earlier independent v22 checkpoint retains its original cutoff.

After installation, direct and proxied readiness returned HTTP 200 on LEGACY v23 with consecutive ledger entries 1–23 and TLS verify-full. An existing private PDF matched its database SHA-256 through a 60-second signed download with private/no-store caching. Unsigned access returned HTTP 403. The PWA shell and worker advertised the same new build. The reopened Chrome PWA displayed authenticated Home, and Web access logs confirmed successful session renewal and a protected notification-summary response. Six protected endpoints rejected anonymous requests. One complete Push worker scan was observed with an empty queue. The API build reused the verified runtime stage containing qpdf 12.3.2-r0. Neither new deployment logged a runtime error during verification. The Web root passed all 71 probes. Proxied readiness passed 70/71, with one HTTP 503 at 22:53:05 Bucharest, between successful probes 11.903 seconds apart. [Installed versions and rollback](INSTANCE-REGISTRY.md#release-b-in-developmenttest)

The Product Owner confirmed the installed PDF and notification-navigation patch on Android (7/7) and iPhone (7/7).

### Compact Mobile Chat on 1 December 2026

Development/Test Web serves `6ae21fb154db5c7036dc28fcc461cc0152683ed1` with Barrel Hub branding. API retained its deployment, image and running replica at `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023`. The read-only PostgreSQL check confirmed LEGACY v23, ledger 1–23 and TLS verify-full. The exact candidate changes Web, its test and documentation. Update Manager's DevTest Web behavior policy covers passive CSS and basic request creation with matching evidence. The authorized Railway procedure deployed only the Web service from its dedicated Git reference. [Deployment and predecessor](INSTANCE-REGISTRY.md#release-b-in-developmenttest)

The shell and worker agreed on the new build, and the manifest identified the standalone Barrel Hub app. Chrome retained its authenticated session and loaded the protected conversation list. The new deployment logged HTTP 200 on session refresh and the protected list endpoint. In a separate controlled Chrome window, an unsubmitted login field delayed activation and clearing the field allowed one automatic handoff on the same route. A check of the hosted bundle with synthetic conversation data at 320, 390 and 1280 CSS px confirmed the full subject wraps in the list and is the accessible name of the detail heading. The mobile heading shows up to seven words, the desktop heading shows the full subject, and a notification during editing preserves the reply. All 57 samples of the Web root and proxied readiness returned HTTP 200 during the 9 min 23 s deployment window. The final regression run passed 322 tests. Two calendar cases had timed out at five seconds in the initial run and passed with the per-test limit at 15 seconds. Typecheck and production builds for both brands passed.

The Product Owner confirmed Compact Mobile Chat on the installed Development/Test Web, Android 9/9 and iPhone 9/9. This covered the compact headers and navigation, expanded message space, Camera/Gallery/PDF menu, composer with the keyboard open, rotation with the keyboard open, navigation recovery when the keyboard closes, draft protection and long subjects. The cumulative acceptance was **60/60 PASS** across the original release, the PDF and notification patch, and Compact Mobile Chat. **Development/Test Release B is accepted and closed.**

## Release A mobile UX and PWA

On 30 November 2026, Release A reached Development/Test, Report & Track Commercial and Client Production in that order. All three Web deployments succeeded on their separately approved SHAs. The existing APIs remained online on LEGACY v22. The distribution made no database, Storage, credentials, permissions or infrastructure changes. [Installed versions](INSTANCE-REGISTRY.md#release-a-web-deployments) · [Rollback images](RELEASE-ROLLBACK.md#release-a-web-rollback)

| Instance | Technical verification | Device acceptance |
| --- | --- | --- |
| Development/Test | 517 distinct Web tests, 20/20 responsive cases and both branded builds passed. In an authenticated hosted manager session, Create and Inbox at 320 px showed seven date columns, hours, minutes and OK. Cancel preserved the confirmed value. An existing Chrome window updated automatically and retained its session. All 33 Web probes returned HTTP 200. | Product Owner confirmed 8/8 on Android and iPhone. |
| Commercial | 127 focused tests passed. The approved promotion preserved the transparent Report & Track header logo. JS, CSS, manifest, worker and API live/ready returned 200. All 65 Web probes returned 200. | Product Owner confirmed 5/5 on Android and 5/5 on iPhone during the [v23 close-out](COMMERCIAL-RELEASE-B-v23.md#physical-acceptance-after-technical-verification). |
| Client Production | 123 focused tests passed. The approved promotion preserved the Client shell. JS, CSS, manifest, worker and API live/ready returned 200. All 59 Web probes returned 200. Standard checks followed rule 14. | The calendar, deadline picker, PWA and navigation passed on both platforms during the [v23 close-out](CLIENT-RELEASE-B-v23.md#physical-acceptance). |

Each promotion applied the same seven-file Web diff, Git patch ID `44c6c069f7265559c456e0382d989b6288960011`. Typecheck and production build passed for each target. Chrome ran Create at 360 px and Inbox at 320 px on both local candidates. After each deployment, a separate check of the actual served assets exercised the 320 px Inbox calendar and the installation control on loopback with synthetic data. No application login or operational writes were used for these checks on the two destination instances. Anonymous observation windows saw the served build change. Neither recorded its original tab switching builds during the observation interval. [PWA verification](PWA-AUTOMATIC-UPDATES.md#release-a-installation-and-update-observation)

Update Manager's compatibility profile covers CSS-only and basic request-creation changes. This release used the approved Railway Web-only procedure with the exact environment, service and commit. The previous images remained eligible for rollback. Railway reported identical Web build/deploy settings across the Commercial and Client transitions.

## Client Production v22 on 30 November 2026

The third protected window captured the Client v21 cutoff at 01:05:03 Bucharest time. The independently downloaded AES-256 archive (`01f631e3f594033e03142cd2ef5c3e79c5b37eca05daddc8b1b586f86231d5be`) restored all 65 datasets and 33 private Storage objects, including 32 original photos and one zero-byte marker. All 19,558,068 bytes matched the recorded SHA-256 values. The comparison also covered four sequences, 30 roles, 24 memberships, five extension owners and 79 foreign keys.

The operator reconciled the v22 COMMIT at 01:11:18 with the legacy contents intact across all 65 datasets. Direct and same-origin readiness returned 200 at 01:12:20. Railway confirmed API and Web at the candidate by 01:14:19. Observed downtime across the three attempts totaled 51 min 47 s. The independent archive represents the last v21 cutoff. Post-COMMIT recovery uses the compatible v22 reader. [Deployments](INSTANCE-REGISTRY.md#client-production-on-30-november-2026) · [Release controls](RELEASE-ROLLBACK.md#client-production-protection-after-release)

The standard post-release checks found 31 of 34 public and Storage tables wholly unchanged after excluding the new administrative records identified below. Only audit and the two authentication session tables differed. The real operational records and user permissions matched the cutoff. One temporary JwtAuthGuard verification error appeared in the API log at 01:19:33. Subsequent authenticated administrative operations succeeded. All 32 available photographs decoded from the independent restore. Issuing the application's live signed photo URL writes an audit event. Physical camera, gallery and Push delivery on Client devices were not exercised.

Before the Product Owner narrowed verification to read-only, the executor created the temporary Staff and Location Manager accounts `qa.v22.staff.205629` and `qa.v22.manager.205629`, location and division `QA_V22_205629`, their link, one Staff membership and the Manager's location scope. The executor stopped the write tests before creating any request, task, approval, conversation, photo, Inbox or Push notification. Under separate remediation approval both accounts and both catalog entries were deactivated. Read-only reconciliation confirmed their exact IDs, zero sessions, zero operational dependencies, and eleven retained audit events. The new permanent rule 14 requires separate prior Product Owner approval for any such exception. [Client policy](project-sources/INSTANCE-CLIENT-PRODUCTION.md) · [Permission rules](project-sources/COMMON-PERMISSIONS.md)

At 02:05:58 Bucharest time on 30 November 2026, PostgreSQL confirmed the separately authorized cleanup. One transaction removed the two QA accounts, their location and division, the location–division link, the Staff membership and the Manager's scope. An independent read-only connection found none of the seven IDs and verified the full contents of all eleven original audit events by SHA-256. Counts and hashes for the other rows matched across all 65 datasets, as did access controls, schema v22 and sequences. API liveness, direct and same-origin readiness, and the Client Web page returned HTTP 200. The seven-row encrypted recovery copy had been restored and verified in isolation before deletion.

### Client release and cleanup timing

All three isolated instances now run v22. The Product Owner's independent Railway check confirmed the two Client deployments in the registry. The release ran from 22:56:29 on 29 November to 01:39:11 on 30 November (Bucharest time). The operator recorded 2 h 42 min 43 s against an initial 65–95 min estimate, 1 h 07 min 43 s above the upper estimate. The last window took approximately 49 min 12 s against 26–40 min estimated.

| Release interval | Observed result |
| --- | --- |
| Before the first maintenance window | An initial stop to resolve direct S3 writer coverage took 19 min 16 s with zero downtime. |
| First and second maintenance windows | Two safe returns to v21 before COMMIT. Window 01 stopped on verification of the empty marker. Archive 02 restored after the running guard reached its original deadline. Combined downtime was 34 min 12.364 s. |
| Third maintenance window | A fresh protected cutoff and archive 03 qualified. From first unavailability at 00:54:45.563 to normal readiness at 01:12:20.589 elapsed 17 min 35.026 s. The executor verified both final services by 01:14:25. |
| Observed downtime over all three windows | 51 min 47.390 s against the authorized 75 min ceiling. |
| Separately authorized QA cleanup | 01:59:38–02:08:41, 9 min 03 s against 5–10 min estimated. COMMIT confirmed at 02:05:58. The independent check at 02:06:38 preserved 11/11 complete audit records and verified 65/65 datasets. Observed downtime was 0 s. |

The rebuilt v21 transition image required reconciliation. Correcting empty-marker verification, transferring and independently reopening the archive, two safe returns and manual catalog confirmation also took time. The first two windows established why custody forms, Drive handling and the guard's effective deadline belong in the online preparation. The protected final archive records the pre-migration v21 state. No full post-release v22 checkpoint is evidenced by this run. [Writer protection and recovery](RELEASE-ROLLBACK.md#client-writer-guard-and-checkpoint-custody)

## Client Production release attempt on 30 November 2026

At 00:40 Bucharest time, Client Production returned to v21. During the second maintenance window, the operator took one new PostgreSQL and Storage checkpoint. It contained 65 database datasets, 32 original photographs and one empty directory marker. The writer guard enforced the earlier deadline already loaded into its process. Its transaction ended before the independent restore was available. The operator reconciled schema v21 before reopening the API. All 34 application and Storage table counts, the photo ID and hash pairs, and the Storage object IDs, versions and keys matched the checkpoint at reopening. The observed downtime across the first two attempts was 34 min 12 s. [Transition deployments](INSTANCE-REGISTRY.md#client-production-on-30-november-2026)

## Commercial v22 installation on 29 November 2026

The 29 November installation verified LEGACY v22 with photographs and Push delivery enabled at the time. The hosted QA report, task conversation and task resolution each produced a private photo. The final encrypted checkpoint recovered all 64 database datasets and five Storage objects from an independent download. Two temporary QA accounts were deactivated after testing. Physical camera, gallery and Push delivery checks on Commercial iPhone and Android devices were still open at that checkpoint. The Product Owner later confirmed the full Commercial device checklist on v23. [Installed releases](INSTANCE-REGISTRY.md#commercial-v22-installation-on-29-november-2026) · [Functional tests and recovery](TASK-CONVERSATION-PHOTOS-V22.md#probe-foto-în-commercial-pe-29-noiembrie-2026) · [v23 acceptance](COMMERCIAL-RELEASE-B-v23.md#physical-acceptance-after-technical-verification)

## Commercial v22 attempt closed on 29 November 2026

Commercial resumed v21 with verified direct and Web readiness. The independently restored checkpoint passed 1,510/1,510 checks across 64 datasets. The writer guard lost its transaction before migration. The v22 attempt is closed. [Timeline, recovery and future eligibility](COMMERCIAL-V22-CLOSEOUT.md)

## Commercial security assessment on 29 November 2026

**Security gate for the historical record: PASS.** The evidence documents credentials written to a local operator transcript. Current unauthorized access or release-source modification has not been established. The data-handling action for that transcript and the exact conditions for stopping a Commercial operation are recorded in the [release procedure](RELEASE-ROLLBACK.md#commercial-operator-record-of-31-october-2026). This assessment grants no deployment or migration authorization.

## Development/Test v22 acceptance on 26 November 2026

| Change | Accepted behavior and evidence |
| --- | --- |
| Slice 0 | Inbox uses narrower counter queries and refreshes after relevant actions or foreground return. Background polling passed locally. The hosted browser could not establish a genuinely hidden tab, so the hosted polling check is **inconclusive**. The effect on billed Shared Pooler Egress is also **inconclusive**. Compare passive windows of similar activity and report Storage Egress and Log Ingestion separately. |
| Slice A | Task details show one title and description, emphasize the reported resolution and group review actions together. Photos open on tap or click in the reusable viewer with zoom, navigation and close. |
| Slice B | Authorized participants see messages and operational events in the Task conversation. History-only users retain their own entry point and existing permissions. Justification and follow-up actions remain available. A confirmed correction persists the instruction, official reason, reopening, audit and notification effects atomically. Ordinary messages preserve Task status. An eligible earlier instruction can be selected explicitly. |
| Slice C | Authorized participants can publish photos in messages and corrections. Published originals and thumbnails retain their Task/message links and access checks. The archive counts distinct accessible images and opens them in the shared viewer. [Photo lifecycle and rollback](TASK-CONVERSATION-PHOTOS-V22.md) |
| Migration | The first v22 attempt rolled back atomically and returned to Slice 0 on LEGACY v21. The corrected migrator handles the exact eight legacy grants for `service_role` on `public.attachments` and rejects unexpected access. The final migration installed v22 once. [Incident, preflight and migration procedure](DEVTEST-CONSOLIDATED-V22.md) |
| Physical acceptance | The Product Owner accepted the v22 functional checks **12/12**. The installed PWA passed **6/6 on Android and 6/6 on iPhone** for update notice, session, Inbox, foreground return, Push receipt and notification destination. |
| PWA handoff | Consecutive builds passed locally. The hosted Chrome handoff was subsequently observed in Development/Test during Release A on 30 November. [PWA evidence](PWA-AUTOMATIC-UPDATES.md) |
| Native Railway drain | PASS on Development/Test with the same API image. Railway sent SIGTERM. The outgoing API logged `release_drain COMPLETE`, `pending=0`, `unresolved=0`, and its sole replica exited. Only maintenance was running before the replacement normal API was created. [Timestamped evidence](RAILWAY-NATIVE-API-DRAIN.md) |

The integrated Web suite passed 1,348 tests following 18 justified historical fixture or expectation corrections. The API, migration on restored data and schema-compatible rollback evidence remain tied to their tested revisions. The physical acceptance and native-drain tests were reused for close-out. [Final image IDs](INSTANCE-REGISTRY.md#developmenttest-v22-on-26-november-2026)

## Accepted Task workflows on 20 November 2026

The Product Owner accepted v21 on all three instances. The [instance registry](INSTANCE-REGISTRY.md#accepted-v21-installations-on-20-november-2026) records the exact hosted Web and API versions. PostgreSQL v21 adds persistent Task messages. The API derives participants from the assignee and currently authorized managers, excludes the sender from notifications, and enforces access after reassignment. The current assignee can read the conversation even after closure. The latest message appears in the Task and the full history opens in a scrollable dialog.

The Task page includes compact history, accessible photo counts, division selection with automatic saving, long text wrapping and sorting by relevant activity. Inbox opens on unread information and keeps outstanding actions visible. The existing Push system handles pickup, start of work and new messages. From review in Inbox or the Task, a manager can select an eligible message of their own from the current resolution cycle, check the displayed reason and confirm reopening. The API records that reason in the operational history. Closing a resolution and creating a follow-up Task keep their existing workflows.

| Instance | Product Owner verification |
| --- | --- |
| Development/Test | Physical Android PWA in the background received all three alerts with system sound. Tapping opened the correct Task or conversation. The Product Owner subsequently accepted the v21 feature set. |
| Client Production | The Product Owner accepted the hosted release and verified that a Location Manager can confirm and close a resolved Task. |
| Commercial | The Product Owner confirmed Inbox, Tasks and Reports after reloading the hosted application, then accepted the release. Commercial had no operational Tasks or reports at the backup snapshot. |

The current close-out reuses these acceptance records. Device-specific results reported on Development/Test apply to that instance. The [v21 recovery record](RELEASE-ROLLBACK.md#v21-recovery-points-and-code-rollback) gives backup coverage, code rollback and the open security items.

## Documentation scope - 2026-11-14

This is a focused integration of verified Update Manager information from documentation commit `607e7213f7ade1e766a41e1d9092d5d4d267cf04`, based on local implementation `69828623394ac1667f747f2806f17e91c9b1a046`. It records existing evidence, not a new live verification or updater installation. Existing application guides and history remain unchanged.

Update Manager is the preferred distribution tool for supported, eligible updates, following the [standard workflow](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). Development/Test is the normal first validation instance; previous success does not make every new candidate eligible.

## Recorded operation evidence

- **Development/Test:** a separately authorized result-only check on 2026-11-12 reconciled existing operation `731d5ed2-e32c-4a66-8c35-8d0bcc6dc80e` to VERIFIED_SUCCESS. Web deployment `6295f3fd-6144-4455-a10b-a34a9009f9bc` ran `b11f5ff60486771beafc87734e4f55bef94d020d`; API remained `ef323e859a961782b859a0b871447852e2a8b648`. Scoped checks included authenticated smoke. Reconciliation did not dispatch another deployment.
- **Client Production:** the exact iPhone Web update reached VERIFIED_SUCCESS on 2026-11-14; Web SHA is `2bdd69898676d6129fb0fd9cca08e9769fcc5f91`, while API remained `155039f0f8dc0459cdfb87ae109901376e760b7f`. Ordinary LOGIN, `/api/v1/me`, public Web, health and authenticated smoke passed. The Product Owner separately accepted the fix physically on iPhone. The existing operation had one dispatch and one reconciliation event, without duplicate deployment or rollback.
- **Commercial:** the exact iPhone Web operation reached VERIFIED_SUCCESS on 2026-11-14, with one dispatch and one reconciliation event. The Product Owner separately confirmed physical iPhone PASS. See the [single Commercial final record](COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14) for exact Web/API identities, provenance and retained incident history. No reinstallation or rollback occurred during the final reconciliation; other Commercial changes are not automatically eligible.

These are dated, exact-operation records, not a claim that the currently active deployments have just been rechecked. The Client physical acceptance and result-only reconciliation do not certify the latest simplified graphical workflow end to end.

The Commercial supplement comes from documentation commit `1889322ec6edaaf66e3d11d35aac6214572232d2`. Its closeout independently read the existing SQLite result; deployment/API status and physical acceptance were operator-confirmed. This main-based integration repeats no authentication, reconciliation or journal query and does not claim a new live release check.

## Local implementation and compatibility limits

The graphical launcher and existing Windows-protected token/session mechanisms are implemented in the Update Manager work. Simplified UI and automatic progress are implemented locally at `69828623394ac1667f747f2806f17e91c9b1a046`; installation of that version on the operator's Desktop is not established here. Publishing this documentation does not publish or install the updater implementation.

GitHub Actions compatibility infrastructure exists, but not every Web change class has live CI evidence. Only approved, authenticated, exact-candidate evidence with matching coverage may satisfy the applicable policy. Uncovered classes remain blocked pending approved evidence and policy. The existing workflow alone is not a candidate PASS.

## Recovery limits

The November iPhone CSS exception applied to its exact Web patch. On 30 November an isolated Client PostgreSQL and private Storage restore passed for the 00:32 snapshot. Railway code rollback can also restore service configuration. The release procedure requires separate database recovery authorization and post-rollback checks. [Client recovery record](#client-production-release-attempt-on-30-november-2026) · [Release and recovery procedure](RELEASE-ROLLBACK.md#e-instance-protection-and-recovery)

At the 14 November iPhone Web close-out, full Commercial PostgreSQL/Storage restoration was recorded as NOT_TESTED. The separate v21 recovery record above gives the application restore actually exercised and the remaining provider limits. Revalidate rollback availability and configuration differences before future use.

Publishing policy documents changes no runtime, schema, permissions, credentials, deployment settings or real journal. Consult the [instance registry](INSTANCE-REGISTRY.md) and reverify the actual target before any later live action.
