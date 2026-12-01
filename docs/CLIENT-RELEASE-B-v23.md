# Client Production Release B v23

Client Production Release B v23 is **accepted and closed**. Railway installed the exact candidate `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` from `codex/client-release-b-v23-20261201` for both services on 1 December 2026.

| Service | Deployment | Image digest |
| --- | --- | --- |
| API | `a6419a97-382d-43da-a4ce-a1b6629eb39b` | `sha256:b3b593f195df294a2fdaa9b58fef958a44126b40f0feb66cdf3333ab5f6da567` |
| Web | `e210f16f-1382-49b2-8c06-2a5d342fdf12` | `sha256:58846854157a63029d44056c9feb2b385ac9e6d944d957027c45d52b047aad3d` |

## Protected v22 recovery

On 1 December 2026 the authorized Client Production release retired the v22 API. Railway returned an uncertain response to the removal request. Readback established that the original request completed. The old replica reported native drain COMPLETE with zero pending and unresolved operations and then reached a terminal state. The signed PUT gate elapsed at 12:53:38 Bucharest time, 610 seconds after the last possible issuance. PostgreSQL and private Storage share the protected cutoff at 12:53:44.423.

The encrypted archive measured 20,430,177 bytes, with SHA-256 `9ccf28cc9a83d288ce60e35cfdfb2927a52ef3aa8acdfb0934b46a0c6a260858`. The independent Google Drive download matched the original length and hash. The two interactive Windows custody steps each produced a receipt. The independently downloaded archive restored into an isolated PostgreSQL instance and private Storage bucket. It matched 65 PostgreSQL datasets, four sequences, 30 roles, 24 memberships, 80 foreign keys and all 35 private objects, totaling 20,086,406 bytes. This is the verified recovery point for real Client Production at the stated v22 cutoff. The separate online rehearsal restored 32 synthetic datasets and two synthetic objects. [Backup destinations and procedure](BACKUP-RESTORE.md)

## Guarded migration

The Client writer guard held the 61 required relation locks through capture, recovery verification, migration checks and the single COMMIT. The independently restored v22 database supplied a rolled-back reference migration for comparison. COMMIT was reconciled at 12:58:38 Bucharest time. LEGACY v23 contains ledger entries 1–23 and retains the historical data across all 65 datasets. An independent guard held the 37 Storage provider relations through the API handoff. [Rollback procedure](RELEASE-ROLLBACK.md#client-production-after-the-v23-commit)

## Post-release verification

Both deployments reported SUCCESS with one running replica each. The effective API startup matched the verified normal/verify configuration, with TLS `verify-full`, photos and Push delivery enabled, 60-second drain and zero overlap. Liveness and both readiness routes returned HTTP 200. The Release A Web proxied API B successfully before Web B installation. Railway confirmed that the exact Release A image remains eligible for rollback. The read-only PostgreSQL check confirmed the consecutive ledger, v23 permissions and RLS, 35 private objects and zero multipart uploads.

The public Web shell, standalone Barrels Hub manifest, worker and hashed JS/CSS passed the asset and cache checks. The shell and worker agreed on PWA build `5e6eaeb7-d6ab-42b5-9a18-1094f5bacb17`. The sampled deployment logs contained zero error or fatal entries across 171 API and 16 Web entries. Hosted verification used public resources, Railway readback and PostgreSQL read-only checks under rule 14.

## Timing

All times are Bucharest local time. Online preparation took 12 min 51 s. Drain, signed PUT expiry and the protected checkpoint through independent restore took 16 min 13 s. Rollback-reference verification and migration concluded 20 seconds later. API and Web were verified by 13:02:57, and technical verification closed at 13:03:10, approximately 34 minutes after the start of this release window.

The first failed API readiness sample was 12:42:10.079. The first HTTP 200 sample on both paths was 13:00:58.832. Observed downtime was **18 min 49 s**, against 20–30 min estimated. The Web root returned 200 on 313 of 314 samples. The remaining sample recorded no HTTP status on any of the three routes and the probe did not identify a cause. Subsequent logged API readiness samples stayed at 200 after recovery. The Railway response during drain added a reconciliation step within the protected window. The 70-minute estimate served as a monitoring reference. [Time and guard policy](RELEASE-ROLLBACK.md#mandatory-checks-for-the-next-client-production-release)

## Physical acceptance

The Product Owner confirmed **Android 11/11 PASS** and **iPhone 11/11 PASS** on 1 December 2026. Each platform passed the same checks.

| Check | Android | iPhone |
| --- | --- | --- |
| PWA update and session continuity | PASS | PASS |
| Branding and mobile navigation | PASS | PASS |
| Release A calendar and deadline selection | PASS | PASS |
| Access to Tasks and existing photographs | PASS | PASS |
| Access to Sugestii și informări | PASS | PASS |
| Display of an authorized conversation | PASS | PASS |
| Compact headers and bottom navigation | PASS | PASS |
| Composer and attachment menu | PASS | PASS |
| Keyboard and phone rotation | PASS | PASS |
| Draft protection | PASS | PASS |
| Normal PWA reopen | PASS | PASS |

These results cover the actions listed. New live sends, uploads, notification delivery, or other write-based QA require their own applicable authority. Use existing accounts, authorized records and legitimate operational activity under rule 14. [Client Production verification limits](RELEASE-ROLLBACK.md#client-production-protection-after-release)

### Device checklist used for preparation

| Area | Check on each device |
| --- | --- |
| Release A | Check the narrow-screen deadline picker in Create and Inbox. Check navigation, date and time selection, Cancel and platform installation instructions. Avoid submitting a record for the probe. |
| Informări | Open an existing authorized conversation. Check subject, recipients, access and Inbox navigation. Observe photo and PDF handling and the route from a legitimate Push when available. |
| Compact Chat | Check the compact header, expanded message area, long subject, keyboard, rotation and return to navigation. Verify draft preservation when a safe opportunity arises. |
| PWA | Verify Barrels Hub branding, installation or reopening, loaded build and session continuity. Observe whether an already-open tab accepts a new available worker once it can switch safely. Preserve any open draft and let active operations finish before a reload. |

Automatic rollback handoff in an already-open Client PWA tab remains **NOT OBSERVED**. The preflight evidence pointed to a lab limitation, with the exact cause unresolved. The Product Owner accepted that residual for deployment. The ordinary PWA update and reopen passed physically on both phones.
