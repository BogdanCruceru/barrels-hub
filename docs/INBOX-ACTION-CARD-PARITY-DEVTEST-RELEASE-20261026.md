# Inbox action-card parity — DevTest release attempt, 2026-10-26

Current outcome — 2026-10-27: both fixes are now released at 05c305d. See [verified final release](INBOX-FINAL-DEVTEST-RELEASE-20261027.md). The record below is historical and preserved.

## Outcome: BLOCKED by Railway build infrastructure

Product Owner authorized the release of `f79040a8ab942059bc93744212d4340998a5ec2d`, branch `work/inbox-action-card-parity`, API before Web. The branch was pushed normally. No application code was changed during release preparation.

Pre-release checks PASS: correct source/branch and approved nine-file diff; prior `81bd60a3804a1c3416d77e5539040f59a4d0a901` is an ancestor; experimental `825d823` excluded. Existing 21 API / 85 Web / 20 Chromium / typecheck / API-Web builds were reused without rerunning them. Four preexisting dirty/untracked documentation files remained byte-identical and excluded.

Railway target: talented-wisdom / a7e9f609-19e0-43c6-bb00-0f2b0f3e6941 / environment production (logical Development/Test), environment ID d1e67287-4880-47c7-aae5-f98f48141298. API service c1bb2912-88df-49d1-9d47-d8de2338050c; Web service 424378c4-f2a9-48b1-a95c-620871339aa8.

Before release, readiness HTTP 200, PostgreSQL schema v20 available, zero uncertain/in-flight Push deliveries and zero operational open transactions in the checked snapshot. No staged Railway changes. Client Production remained on owners-release; Commercial on commercial/simple-supabase; their deployments were unchanged. Previous Web/API deployments were reported rollback/redeploy-capable.

## Attempt and exact failure

- One API deployment was triggered at approved SHA f79040a: `3c55c7ec-7c8b-498b-b18c-1b2687c2e2fd` — FAILED.
- Build log: `Build Failed: build daemon returned an error < listing workers for Build: failed to list workers: Unavailable: connection error: desc = "error reading server preface: raw-read unix @->/run/buildkit/buildkitd.sock: use of closed network connection" >`.
- Failure occurred before application compilation; no runtime deployment or migration ran. No TypeScript/code failure is evidenced.
- Official Railway incident https://status.railway.com/incident/QORAHHDA: "Slow build snapshot uploads in EU West (Amsterdam)", Identified, Builds (EU West). 2026-10-26 12:53 UTC update: sustained elevated latency can make some builds fail early; provider storage capacity work ongoing. Earlier 11:05 UTC update states running deployments are not affected. Observed directly in Railway dashboard/status page.
- Failed deployment had canRedeploy=false and no completed image; no automatic retry, source toggling, region change, restart or workaround was attempted.
- Web deployment was NOT EXECUTED because the API-first dependency gate did not pass.

## Actual live state and rollback

- API remains active on `a35247dc-4932-4c56-9b08-6610ed3fc6ce`, source SHA `81bd60a3804a1c3416d77e5539040f59a4d0a901`.
- Web remains active on `c23f41ae-152a-4e35-9bf5-33c71ce17652`, same prior source SHA.
- The desired API source configuration now points to branch work/inbox-action-card-parity and pinned f79040a, as authorized. This is NOT the currently running image. Web source/configuration was not changed. No staged work remains.
- Both existing services reported 1/1 replicas online. API readiness HTTP 200 after the failed build. No release_unavailable/503 was observed during this attempt.
- Existing variables, commands, Edge Rules, Push/VAPID settings and schema remain unchanged; only API source branch/SHA was staged and committed. No hosted SQL write or manual operational action was executed. Existing workers may continue their normal authorized processing.
- No runtime rollback was needed: the prior image stayed live. For future coordinated rollback, restore Web first to the prior source if necessary, then API, preserving configuration; no DB rollback. Previous deployment images remain available.

## Verification limits and next action

New hosted Inbox badge/card parity is NOT VERIFIED because neither new image became live. Local accepted regression evidence remains valid. Android acceptance of the new fix: PENDING. The earlier Android acceptance after API recovery applies to the old version, not this fix.

Next action: after Railway confirms build recovery, resume with the API build of the exact approved f79040a; verify SUCCESS, health/ready and authenticated session before deploying Web. Do not repeat runtime restarts to address a builder outage. Do not implement the permanent EAUTHPROTOCOL handling change in this release.

Project Sources updated and verified in Preview: WORK-INBOX-CARD-DEVTEST-RELEASE-BLOCKED-2026-10-26.txt. Historical sources preserved. Post-attempt comparison confirmed Client Production and Commercial branches/deployment IDs unchanged, with no staged changes. Final API readiness check remained HTTP 200.
