# Controlled release and rollback

Applies to [Development/Test](ENVIRONMENTS.md); Client Production needs a separate explicit release authorization.

A **branch** is a named line of work. A **SHA** identifies an exact Git commit. **origin** is the configured remote repository. A **fast-forward** moves a branch directly to a descendant commit without merging divergent history. **revert** creates a new commit undoing selected code changes while retaining shared history.

## Release checklist

Analysis → isolated branch → implementation → focused tests → appropriate full gate → review → commit → fetch/verify remote → fast-forward only → normal push → Railway verification → stable checkpoint.

1. Record approved base SHA, exact files/scope, tests, logical environment and expected runtime/migration impact. Confirm clean tree before starting. Never discard someone else's changes.
2. Work on the approved `codex/…` branch from that SHA. Use [test gate](MVP-TEST-GATE.md) appropriate to risk; docs-only changes do not justify rerunning full application suites.
3. Before commit: `git status --short`, `git diff --check`, explicit file staging, `git diff --cached --name-only`, `git diff --cached --check`. Review first. One approved commit; record SHA and parent.
4. `git fetch origin`; verify local and origin Development match the approved previous checkpoint. A remote change means **STOP**, not automatic pull/merge/rebase.
5. With a clean tree, `git switch feature/task-deadline`; reverify HEAD, then `git merge --ff-only <approved-source-branch>`. Replace the placeholder with the reviewed branch; no merge commit.
6. Confirm exact approved HEAD and parent, clean tree, ahead/behind 1/0. Recheck remote immediately before push. Use only `git push origin feature/task-deadline`. No force or force-with-lease.
7. Verify local/remote exact SHA, 0/0, clean tree. Keep source branch unless explicitly authorized to delete it.
8. If hosting auto-deploys, inspect exact project/environment/service/source SHA and success status. Do not manually redeploy a running automatic deployment. API: health/startup/schema/errors. Web: HTML and current main JS HTTP status. HTTP 200 is availability, not authorization/E2E correctness. Missing metadata must be reported unavailable.
9. Record actual promoted SHA, service-specific deployed SHAs (a service can legitimately skip), tests, migration status, backup/drill limitations and Product Owner acceptance separately. Update the current-state promotion marker without relabeling an old base SHA “latest”.

Useful read-only commands:

```powershell
git branch --show-current
git rev-parse HEAD
git rev-parse origin/feature/task-deadline
git rev-list --left-right --count HEAD...origin/feature/task-deadline
git status --short
git show --stat --oneline HEAD
git rev-list --parents -n 1 HEAD
```

## Rollback of shared code

**CODE ROLLBACK != DATABASE SCHEMA DOWNGRADE.** A code revert does not reverse startup SQL or data writes. Schema v16 includes persistent relationships and constraints; old code may not preserve newer canonical columns.

Before rollback: stop uncontrolled writes if required by the incident plan, identify exact faulty SHA, inspect affected migrations/data compatibility, preserve backup evidence and obtain target-specific authorization. Create a rollback branch from the current shared checkpoint and use `git revert <approved-faulty-SHA>` after reviewing the inverse diff. Test it, review it and promote the new rollback commit through the normal flow.

Do not recommend `git reset --hard`, force push or force-with-lease as routine rollback of shared branches. Do not “fix” migration compatibility by deleting ledger rows, dropping columns, or restoring a dump over live data. A database recovery requires the separate [restore runbook](BACKUP-RESTORE.md), a fresh isolated target and a reviewed cutover plan. Never roll back to weaker authorization without explicitly assessing access exposure.

## Renewable-session rollback and same-origin proxy rule

For customer instances using the same-origin Web proxy architecture, the validated Web build value is normally `VITE_API_URL=/api/v1`. `API_PROXY_UPSTREAM` is runtime Web-proxy configuration and must point to that instance's own internal Railway API service; never copy another customer's internal hostname blindly. `VITE_AUTH_RENEWABLE_SESSIONS_MODE` is build-time and `AUTH_RENEWABLE_SESSIONS_MODE` is API runtime configuration.

If renewable Web behavior must be disabled, use this order:

1. Set Web `VITE_AUTH_RENEWABLE_SESSIONS_MODE=disabled`.
2. Rebuild/redeploy Web and verify it is healthy and using legacy auth.
3. Only then set API `AUTH_RENEWABLE_SESSIONS_MODE=disabled`.

Do not disable the API first while Web renewable mode remains enabled. A flags-only rollback does not require database cleanup; do not delete session families or refresh-token rows as part of this rollback. Preserve the instance-specific secrets unless a separate, reviewed rotation or recovery procedure requires invalidating them.

For a rollback of only `VITE_API_URL`, the previous public API URL may be restored temporarily during incident recovery, but it reintroduces the known domain/cookie risk when renewable sessions expect same-origin routing. `/api/v1` remains the validated production configuration.

## Restored environments and external effects

Keep Web/API traffic, attachment processing, cleanup and Push delivery disabled/disconnected while validating a recovered database. Restored pending outbox rows, subscriptions and sessions can replay effects or resurrect stale access. Do not reuse live object credentials or enable workers until the recovery/security owner approves the target, session invalidation, job handling and object consistency plan.

## Client Ant Design release close-out — 2026-09-22

The accepted Client Production Web/API release is `b0e5f459d38f75876b7c064dbac04846d27c1d82` at schema v16. Client owners-release may redeploy Web and API for a branch push, including documentation-only changes; do not publish documentation without separate authorization. Any later rollback must be target-specific and history-preserving, and a code rollback is not a database or Storage rollback.
