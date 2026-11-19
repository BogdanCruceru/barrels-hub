# Task UX v21.3 — Development/Test, 2026-11-18

The API and Web deployments passed the focused hosted checks. Product Owner acceptance on the physical phone is pending.

| Item | Verified identity |
| --- | --- |
| GitHub source | [`971121565b1d546c59e9eea0352837c4ce8284d7`](https://github.com/BogdanCruceru/barrels-hub/commit/971121565b1d546c59e9eea0352837c4ce8284d7) on `codex/task-ux-v21-3` |
| Railway | `talented-wisdom`, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, Development/Test environment `d1e67287-4880-47c7-aae5-f98f48141298` |
| API | Service `c1bb2912-88df-49d1-9d47-d8de2338050c`, deployment `56395d18-6234-4402-97b3-53ebe67da900`, SUCCESS |
| Web | Service `424378c4-f2a9-48b1-a95c-620871339aa8`, deployment `e0cc1762-7725-4c13-8352-74109654a947`, SUCCESS |
| PostgreSQL | Supabase `ogjorcenpvkrknjvarve`, PostgreSQL 17.6, LEGACY ledger 1–21 |
| Application | [Development/Test](https://barrelsweb-production.up.railway.app/) and [synthetic Task BT-2026-0050](https://barrelsweb-production.up.railway.app/tasks?taskId=fde273c3-31c1-4ebd-b651-e14d0f279102) |

## Release and recovery

Both Railway services had Auto Deploy disabled and were connected to `codex/task-ux-chat`. The published branch contained zero GitHub Actions workflows. The sole workflow listed on the repository required a manual trigger. The repository webhook list and the Railway staged patch were empty.

The exact-commit API deployment started at 20:25:34 UTC. Startup used normal mode and `API_SCHEMA_POLICY=verify`, with an empty Pre-Deploy command. Web v21.2 loaded the existing closed synthetic Task and conversation preview on the new API. Proxied readiness was 200 and unauthenticated profile access was 401. The exact-commit Web deployment started at 20:27:45 UTC. Web, its new asset `index-BWjCcuUQ.js`, and proxied readiness returned 200. Both service SHAs matched the approved source. The ledger retained versions 1–21, and the closing Railway staged patch was empty. [Railway exact-commit deploy procedure](https://docs.railway.com/integrations/api/manage-services#deploy-a-service)

Railway offered rollback for Web v21.2 `c9524533-3232-4ba7-83f9-1425bb28ff2a` and API v21.2 `65a83207-42af-47c4-a13b-079d89018126`, both at `1a7b855c5d5791f8402608b78b447eca1c134ccc`. In the isolated rollback drill, the exact API builds ran v21.2 → v21.3 → v21.2 → v21.3 on the same LEGACY v21 database. The two progress notices retained their IDs, the read notice stayed read, the unread notice stayed unread, and the acknowledgement receipt stayed read. Duplicate start attempts returned 409. A separately approved hosted rollback would restore Web, then API, using those snapshots. v21.2 omits the new notice from the Inbox view. A later v21.3 install displays the persisted notices and receipts again.

## Hosted verification

- STAFF created `BH-2026-0062`. The authorized manager assigned it as `BT-2026-0050` under the existing assignment rules. The division menu opened on the first press. Selecting `Bucătărie / Food` wrote one audit event and the choice persisted after reload.
- Taking over the Task generated one acknowledgement and zero start notices. Starting work moved the Task to `IN_PROGRESS` and generated four progress notices for the four eligible managers. The recipient check found zero unauthorized recipients and zero duplicates.
- Two synthetic conversation messages persisted. Each generated one notice for each eligible manager, for eight unique deliveries. The sender received zero. The manager opened the conversation from Inbox and saw both messages and the composer.
- Inbox defaulted to **Necitite**. The two conversation notices appeared in descending time order ahead of the newer progress notice and the older acknowledgement. Under **Toate**, unread entries preceded the progress item after it was read. Under **Citite**, the progress item showed its persisted read state after reload.
- The manager enabled the sound control and a message arrived while it was active. Reload returned the control to its default. Local Chromium evidence confirms tone generation and suppression of repeated or old events. Audible output on a physical device is pending manual verification.
- The manager could see the conversation of the previous closed synthetic Task. Its former assignee could see the closed Task as reporter. The conversation control was absent and the conversation API returned 404.
- Responsive captures used 390 px and 1440 px on the hosted Web. Evidence is in the local release folder. This was browser viewport testing. Physical mobile interaction and the acoustic check remain pending.
- Attachment behavior showed the disabled message and the database retained 17 attachment records. The running command used `ATTACHMENTS_ENABLED=false`. Acceptance work used only the native Development/Test release and synthetic Task workflow.

The scoped HTTP sample showed only expected attachment 503 responses among API 5xx results. The former-assignee scenario returned 404 for conversation and clarification and 403 for approval access. Generic database callback errors appeared in the same verification window. Keep the known diagnostics limitation visible in the evidence.

## Attachment activation — Development/Test, 2026-11-18

The running API deployment is `88c4c4e1-0144-4208-a7bc-6e8edc166ccc` at the approved v21.3 application SHA. Web continues to use deployment `e0cc1762-7725-4c13-8352-74109654a947`. The single configuration change was `ATTACHMENTS_ENABLED=false` to `true` in the API start command. The existing S3 configuration and API verify mode still apply. Railway reported an empty staged patch and no Pre-Deploy command. PostgreSQL LEGACY retained ledger versions 1–21. [Railway start-command settings](https://docs.railway.com/deployments/start-command)

The pre-activation read found 17 normalized test objects and 17 available attachment records in the private bucket. Quarantine, unfinished processing and pending cleanup were empty. The Product Owner approved the 17 images as disposable. The final inventory retained all 17, with the same object metadata fingerprint. Storage now contains 20 final objects in this test scope.

- STAFF created [synthetic request BH-2026-0063](https://barrelsweb-production.up.railway.app/requests?requestId=678e9365-af0f-432e-b8fc-68bd067099ad) with one JPEG. It was processed on attempt one. The author saw the decoded photo after refresh, and an authorized manager saw **Fotografii (1)** and the decoded image.
- STAFF uploaded one progress JPEG and one resolution JPEG to [synthetic Task BT-2026-0051](https://barrelsweb-production.up.railway.app/tasks?taskId=336b9f9b-e958-4a14-8ff4-c172c67a9fc6). Both were processed on attempt one. STAFF saw **Fotografii (2)** after refresh. After reassignment of this manager-authored Task, the manager retained both images and STAFF saw the access-denied screen.
- An unauthenticated request to the attachment download endpoint returned 401. The unsigned Storage request for the synthetic request image returned HTTP 400 with Storage code 404 and served no image. Previously issued download URLs expire after 60 seconds.
- Each test image has an available attachment record and a final object. The worker completed three quarantine cleanups. Quarantine, processing and cleanup were empty at closeout. The sampled hosted attachment requests and worker logs had zero 5xx responses and zero processing or cleanup failures.

The deployment logged one session-pool limit rejection during overlap with the preceding API instance. Proxied readiness returned 200. The error did not recur in the subsequent test window. One generic database callback diagnostic was also recorded during functional checks. Browser gallery checks passed. Product Owner acceptance on a physical phone is pending.

For a separately authorized rollback, restore the saved API start command with `ATTACHMENTS_ENABLED=false` and deploy the same v21.3 SHA on the same API service. Railway still offered the previous snapshot `56395d18-6234-4402-97b3-53ebe67da900` at the same SHA. Verify readiness and confirm the disabled attachment behavior after the API change. Final images and attachment records persist. Configuration rollback cannot recreate raw objects already removed by the quarantine worker.

## Manual acceptance — historical v21.3

Open [synthetic Task BT-2026-0050](https://barrelsweb-production.up.railway.app/tasks?taskId=fde273c3-31c1-4ebd-b651-e14d0f279102) as an authorized manager to check division options and both messages. In [Inbox](https://barrelsweb-production.up.railway.app/inbox), use **Citite** or **Toate** to find **Lucrul a început**, which was marked read during verification. The v21.3 foreground **Sunet conversații** control has been superseded by the existing system Push mechanism in the [19 November Task Push release](TASK-PUSH-ANDROID-DEVTEST-20261119.md); use that release's manual acceptance scope for current notification behavior.
