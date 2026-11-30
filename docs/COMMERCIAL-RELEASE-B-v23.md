# Report & Track Commercial · Release B v23

## Preflight on 1 December 2026

Commercial's Release A baseline was LEGACY v22 with consecutive ledger entries 1–22. Direct API liveness and readiness, proxied readiness and the branded Web page returned HTTP 200.

| Service | Active source | Railway deployment |
| --- | --- | --- |
| API | `e0043f14c74fee52c0c69ddc0ec856c1b4447601` | `f4c41e32-d8b8-4627-9351-c9d0b3f2e411` |
| Web | `c378f1c325088aebbd4d8bf90d7ba2c95c9ad579` | `9b5d6da3-b79b-45bb-9595-6d8152bce55e` |

The active API snapshot used 60-second drain and zero overlap. Its start command set `ATTACHMENTS_ENABLED=true` and enabled Task conversations and their photos. These effective values took precedence over the stored service defaults. The snapshot and direct operator connection verified LEGACY v22 and TLS `verify-full`. Push and delivery were enabled. The SQL catalog and independent S3 listing agreed on one private bucket, four objects and 5,161 bytes. The sample found zero multipart uploads or in-progress Push deliveries. The Product Owner confirmed that Commercial had no active users or customers. [Maintenance policy](INSTANCE-REGISTRY.md#commercial-maintenance-policy-on-1-december-2026)

The Supabase Free plan usage display showed 0.012 of 5 GB uncached egress, 0.004 of 5 GB cached egress and 0.001 of 1 GB Storage for the cycle 10 November–10 December 2026. The private Google Drive folder identity matched the mounted Commercial directory. The older archive visible there establishes access to the folder. Release recovery requires the fresh exact ciphertext and isolated restore.

The 29 November decision on the historical operator record remains applicable. The current operator proved approved target identity and database authority through a read-only connection. Writer exclusion remains a separate release gate. [Operator decision](RELEASE-ROLLBACK.md#commercial-operator-record-of-31-october-2026)

## Candidate and rollback

The Commercial source `785d3c958e4508307bda2c51384b5c5c7fee1361` starts from the active Commercial Web baseline. The new communications modules, the v23 migration and the API Dockerfile match Development/Test's accepted source files. The promotion retains the Report & Track header asset, TLS configuration, verify-only Commercial startup, Push scan ordering and existing Task Push allowlist. The API candidate requires LEGACY v23 and explicitly uses the Linux Dockerfile with qpdf. Update Manager's approved compatibility evidence does not cover this combined API, Web, Storage and schema change.

Local checks passed for the API and Report & Track Web builds and typechecks, 110 focused Web tests, 59 API tests on isolated PostgreSQL 17.6 and 20 PDF cases on Linux with qpdf 12.3.2. A separate 30-test API run covered the final target binding and startup guard. Earlier runs exposed a Node 26 Web Storage test-environment mismatch and a PostgreSQL fixture version requirement. The successful runs used the accepted fixture and compatible test environment.

Before the migration commits, recovery can return to the verified v22 images after a fresh schema readback. After COMMIT, keep API B on v23. `COMMUNICATIONS_READ_ONLY=true` stops communication writes and communication Push dispatch while retaining access to previously published messages and files for participants. Web A can serve the operational paths with API B. A hosted restore requires separate exact-target authorization. [Release B rollback](RELEASE-ROLLBACK.md#developmenttest-after-the-v23-commit)

## Physical acceptance after technical verification

Use the installed Report & Track PWA on Android and iPhone. Confirm the baseline and brand before recording results.

1. Reopen or install the PWA. Verify Report & Track branding, session continuity, safe update and the available navigation destinations.
2. At a narrow width, use the Release A deadline picker in Create and Inbox. Check all seven days, time selection, OK and Cancel. Open the platform-specific installation instructions.
3. Open Sugestii și informări. Check that the existing Sugestie flow is reachable. Open an Informări conversation and confirm its subject and recipient display.
4. Verify the compact headers and expanded message area. Rotate with the keyboard open, check the composer, close the keyboard and confirm navigation returns. Check long subject presentation and draft protection.
5. In an authorized test conversation, verify camera and gallery, PDF selection and an external PDF open. Confirm only participants can view the files, and check a representative existing operational photo flow.
6. Confirm eligible foreground sound and visual notice, locked-screen Push to the exact conversation and preservation of an unsent reply when opening a different notification.
7. Check separate unread counts, bulk read, creator-visible read status, mute and archive. Verify a representative operational Task notification.

Record Android and iPhone outcomes only after Product Owner confirmation. Validate any synthetic hosted write scope before creating a conversation or an operational test record.
