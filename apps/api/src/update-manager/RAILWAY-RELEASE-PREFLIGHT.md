# Railway release preflight (offline)

`assessRailwayReleasePreflight` assesses evidence already available in the local process. It does not contact Railway, start OAuth, read environment variables or authorize a deployment. It accepts only target identifiers in the approved registry and returns `authorizedToDeploy: false`. Its overall result is `BLOCKED` when an explicit unsafe or contradictory condition is found; otherwise it is `UNKNOWN`. It cannot produce a release authorization.

The existing OAuth collector establishes provenance only for its own complete, frozen report, bound in memory to the exact target. A serialized or copied report, manual declaration, simulated response or injected provider response cannot acquire that provenance. A current, bound report can establish the project/environment/service identity and each active deployment. The report must have a valid observation time no older than the supplied freshness limit, which must be positive and at most 60 seconds. A missing freshness policy or stale report leaves the evidence unknown. An active deployment with `SUCCESS` is not evidence that the service or application is healthy.

Optional declared snapshots are marked `MANUAL` or `SIMULATED` and checked against the registry and existing live-status validator; neither label authenticates them. Contradictory identities or deployments are blocked. Provider errors and incomplete data do not establish active status.

Optional configuration metadata is limited to project, environment and service IDs, observation time, and boolean-or-null indicators for API/Web auto-deploy, staged changes and concurrent deployments. It accepts no environment-variable names or values. This metadata is always a declaration: `false` does not prove a safe live configuration, while a declared `true` unsafe condition blocks the preflight. Missing, old or unverified configuration remains unknown. Effective permissions, service health, backup, schema compatibility and approval require separate evidence and are not established by this module. The existing [release plan](./RELEASE-PLAN.md) remains read-only.

Tests use synthetic observations and mocks. No provider access, permission change, deployment or database action is performed.

The separate [offline health observation evaluator](./HEALTH-OBSERVATIONS.md) prepares API/Web response checks without making requests or establishing authenticated service health. It does not change this preflight's health checks from UNKNOWN.
