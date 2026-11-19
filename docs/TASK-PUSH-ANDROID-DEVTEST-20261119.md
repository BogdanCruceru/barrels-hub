# Task Push Android — Development/Test release, 2026-11-19

**Technical release PASS; physical Android acceptance PASS for the three new Push types.** The Product Owner explicitly confirmed receipt of all three system notifications with sound while the installed PWA was in the background, and correct Task/conversation navigation on tap. A separately isolated locked-screen trial and every other subscribed device were not verified.

## Exact source and target

| Item | Verified identity |
|---|---|
| Published Git source | `codex/task-push-android` at `79c01fb178a66479c2ca0e54821401a21ba9aefc` |
| Railway target | `talented-wisdom`, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, environment `d1e67287-4880-47c7-aae5-f98f48141298` (provider name production, logical Development/Test) |
| Web | Service `424378c4-f2a9-48b1-a95c-620871339aa8`, deployment `1cd850a9-b5a0-41e9-835b-322ac7a2438c`, SUCCESS at the approved SHA |
| API | Service `c1bb2912-88df-49d1-9d47-d8de2338050c`, deployment `0e619ebe-74f3-440f-9690-c88f0493498f`, SUCCESS at the approved SHA |
| PostgreSQL | Supabase project `ogjorcenpvkrknjvarve`, PostgreSQL 17.6, LEGACY migration ledger 1–21 unchanged |
| Application | [Development/Test](https://barrelsweb-production.up.railway.app/) |

The exact candidate branch was published without merge or other source changes. Provider trigger checks found no automatic deployment for the branch; no staged Railway changes or concurrent release were present. With separate narrowly scoped permission, the protected instances' trigger metadata was read only. No Client Production, Commercial, Update Manager, credential, storage configuration or schema changes were made. API remained normal/verify, with conversation, assignment notifications, Push enrollment/delivery and attachments enabled.

## Web-first cutover and recovery

Web was deployed at 07:54:35 UTC and reached SUCCESS before API cutover. Its hosted entry asset is `/assets/index-CycmZAxe.js`. A Chromium test with the actual hosted static bundle and service worker, and a synthetic test API, demonstrated the old-to-new PWA update prompt, activation and new bundle loading. The old worker still processes existing problem notifications and ignores the three unknown new types safely. The new worker processes all four and permits only the intended Task/request/conversation routes. Devices whose worker has not updated may miss new types until they reopen/update; there is deliberately no historical replay. The Product Owner was informed of this mixed-device limitation before API installation.

The preceding API worker cannot decode the new personal Task Push intents. Running mixed old and new API replicas can cancel newly queued intents as invalid. The Product Owner separately approved a short API stop to avoid overlap. Before and after the stop, processing/uncertain Push deliveries and unfinished attachment uploads/processing were zero. The exact old deployment's replica was confirmed STOPPED before new API dispatch at 08:03:21 UTC. This does not establish a graceful drain receipt or universal in-flight write exclusion. The new deployment became SUCCESS at approximately 08:04:21 UTC; the preceding deployment became REMOVED and remained rollback-capable. No automatic retries were made. Both component SHAs, empty staged patch, Web/ready HTTP 200 and missing-authentication HTTP 401 were verified.

## Hosted and physical checks

Synthetic request [BH-2026-0067](https://barrelsweb-production.up.railway.app/requests?requestId=8e657751-ce32-4c2f-a2f8-128b82b2eb71) and Task [BT-2026-0055](https://barrelsweb-production.up.railway.app/tasks?taskId=419b9db3-c379-45ab-bea7-074bfbeaeee9) were used. STAFF operated the executor workflow; with express permission the existing Executive Manager session was used only to assign/reassign this synthetic Task and send one test message. No other Task was changed by the agent.

| Probe | Result |
|---|---|
| Existing Problem report Push | One source event, three authorized recipient intents, eight provider deliveries SENT, no duplicate or non-SENT deliveries |
| Task takeover | One legitimate assigning-manager intent per real assignment cycle; seven SENT subscriptions in each of two tested cycles |
| Start work | Actual Preluat → În lucru transition (mere opening generated zero of the three new intent types); three distinct manager intents and eight SENT subscriptions per tested transition |
| Conversation | STAFF message: three manager intents, eight SENT; manager message after reassignment: two legitimate intents, one SENT, former assignee and sender excluded; second STAFF probe after a new assignment cycle: three manager intents, eight SENT |
| Recipient access | After reassignment former STAFF retained ordinary reporter Task access, but the chat control was absent and conversation reads returned 404; reporting did not confer conversation access. The manager's history remained visible. An earlier manager-authored synthetic Task was entirely unavailable to the former executor |
| Deduplication / read state | At closing read: 20 new-type intents on this synthetic Task only; 49 actual provider deliveries SENT, zero other terminal/pending delivery results and zero duplicate notice intents or event/subscription pairs. Totals include two distinct additional messages observed during Product Owner verification. The pre-release comparison preserved 28 existing notice IDs and their read-state fingerprint. Opening the new Task conversation marked its authorized new notice read |
| Photos | STAFF creation form retained camera/gallery controls; authorized manager displayed two decoded 640 × 420 synthetic Task photographs; 21 Storage objects retained, zero unfinished uploads/processing. No new upload needed for this release |
| UI and routes | The Inbox sound control is absent; hosted conversation deep link opened the correct modal; desktop and 390 px browser checks showed the compact preview, retained messages and reachable composer. No physical keyboard claim |
| Android physical | Product Owner confirmed the app was updated (sound-control absent), received the three fresh alerts separately on the Bogdan Cruceru account, with system sound in background, and reported proper Task and conversation navigation from them |

The first attempt to update the physical PWA showed the generic unconfirmed-operation warning. No `Reatribuiri de verificat` panel appeared for the current user. A read-only server query found 12 COMPLETED and zero PENDING reassignment receipts for that user at the time. This does not establish the device's local recovery state. After guidance to save work, close normal application windows and reopen, the Product Owner reported that the update prompt and old sound control were gone. All three new Push types then arrived on the physical device. The exact initial local/activation failure was not established. Do not clear site data, force a replay or bypass recovery gates. [Safe troubleshooting](TROUBLESHOOTING.md#pwa-update-and-unconfirmed-operations)

In the scoped runtime sample, no `release_unresolved`, Push-specific or attachment-specific failure marker was found. The 301-entry Web HTTP sample had zero 5xx responses; expected denied conversation/Task reads returned 404, and a 401 was observed. The API emitted 26 generic `database_operation_failed` callback/unclassified diagnostics in the functional-test window. A separate 201-entry Web HTTP sample after 08:36 UTC had zero 4xx/5xx, with four generic database-operation diagnostics and zero unresolved or worker-specific failure markers in the corresponding API sample. Their precise causes are not established; they must not be represented as a clean zero-error log or as evidence of uncertain writes. Final readiness was 200. The final PostgreSQL observation retained all 15 previous conversation messages, five distinct synthetic messages, three test assignment cycles, 21 Storage objects and zero PROCESSING/UNCERTAIN Push deliveries.

## Local test and rollback evidence

The exact-candidate local acceptance retained 226 API Push tests, 43 isolated PostgreSQL tests and 158 focused Web tests, typechecks and production builds. Eight legacy Inbox badge assertions failed identically on v21.3 and were known before promotion. An isolated v21.3 → candidate → v21.3 → candidate rollback/reinstall verified read receipt/history preservation, schema v21 compatibility, no resubmission of expired or uncertain historical events and fresh eligible delivery after reinstall. That test used synthetic subscriptions and provider responses; no live rollback was performed.

At hosted closeout, Railway confirmed both v21.3 snapshots at `971121565b1d546c59e9eea0352837c4ce8284d7` remain rollback-capable: API `88c4c4e1-0144-4208-a7bc-6e8edc166ccc` (photos enabled) and Web `e0cc1762-7725-4c13-8352-74109654a947`. If separately approved, reconcile pending/uncertain deliveries, stop/drain the candidate API according to the reviewed procedure, restore API v21.3 then Web v21.3, and check actual version and readiness. Keep the schema, messages, notices, read state, subscription and delivery records; allow remaining new-type intents to expire before reinstall if delivery is to be suppressed. Do not republish history or reset delivery state. A previously delivered system notification can remain on a device. See [release and rollback](RELEASE-ROLLBACK.md#task-push-android--developmenttest).

This close-out documentation is a local documentation-only update, not the deployed source and not authorization for further publication or promotion.
