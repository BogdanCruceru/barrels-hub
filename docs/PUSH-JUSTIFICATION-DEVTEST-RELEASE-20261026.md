# WORK — PUSH JUSTIFICATION DEVTEST RELEASE — 2026-10-26

This dated release record supersedes older DevTest deployment snapshots only for this feature.
Source: work/push-justification-request, SHA 65acf2c14b43e8ccd784b80bb15262f99f2cba32.
Target: Railway talented-wisdom (a7e9f609-19e0-43c6-bb00-0f2b0f3e6941), environment production
(d1e67287-4880-47c7-aae5-f98f48141298), logical Development/Test; schema LEGACY v20.

## Published in compatibility order
- Web: b576db5e-76a3-4882-b795-2d4b64bd8fad, SUCCESS; exact approved SHA.
- API: b372da0e-39e1-4355-9711-7b8a0dac6eb7, SUCCESS; exact approved SHA.
- Source pinned to approved commit on the dedicated branch for these two DevTest services only.
- Web loads authenticated; served sw.js returns HTTP 200 and includes TASK_JUSTIFICATION_REQUESTED.
- API live/ready/health HTTP 200; persistent PostgreSQL; current v20 verified without migration.
- Push module initialized and application started; no WARN/ERROR returned in the inspected deployment logs.
- VAPID and Push variables unchanged; API start/deploy configuration unchanged.
- Reused local evidence: 169 API tests, 47 Web tests, API/Web typecheck and builds PASS.
  No redundant suite rerun and no hosted task/justification creation for release smoke checks.
- Existing assignment/reminder behavior preserved by focused regression evidence and unchanged runtime settings;
  no new hosted five-minute reminder test was executed. Earlier Android reminder acceptance remains valid.
- No historical justification backfill; a NEW request is needed for the Android acceptance test.

## Rollback
Previous Web: 81dc9380a64e5de09fab0cb62d3a39f577bd18bf,
deployment 319bc210-4086-4f75-a9cb-1abe8f4501d4.
Previous API: b5510fba5ccca9dcc7120486a7cd9a0a7330ee34,
deployment 533ff68b-9220-4025-b640-44eff5406ed4.
Return API first if disabling this feature; previous Web can then follow. No database rollback.
Queued/sent Push events are not deleted or recalled by code rollback.

## Android acceptance — PENDING
Open Development/Test on the subscribed Android and accept the app update if offered; reopen it.
Keep notifications allowed. Use a NEW synthetic unacknowledged task/assignment cycle.
From the manager account, request its justification once; close the executor app/lock the phone.
Expect the generic justification request notification and its Inbox entry. Tap the Push to open
the correct task; confirm no duplicate observed. Existing pending requests are not automatically resent.

## Isolation and documentation
Client Production and Commercial branches/services unchanged. Experimental 825d823 excluded.
Preexisting dirty documents preserved and excluded from the source push.
This additive record preserves earlier documentation; synced sources/ files are read-only references.
Project Sources receives the same dated release supplement without deleting earlier sources.
