# Synthetic activation model

`apps/api/src/update-manager/package-activation-simulation.ts` is an isolated in-memory model for synthetic `demo-*` fixtures. It does not read, create, verify, select, activate, or roll back real files or packages. Fixtures use three synthetic text fields and SHA-256 checksums; a matching checksum is not an authenticity guarantee.

The model selects an identity-matched complete fixture, validates it again immediately before a single in-memory state assignment, records the previous version, and rejects concurrent changes. Failure leaves the current state unchanged; rollback revalidates its target. Its tests inject failures and mutations. This does not demonstrate filesystem atomicity, crash durability, cross-process locking, Windows permissions, host startup, signature verification, or real deployment safety. It is not connected to the launcher, desktop host, Railway or any executor. Nothing is activated by these tests.

Before any real use, design and test a separate implementation with immutable versioned files, trusted manifests, Windows-compatible atomic publication and recovery, cross-process concurrency, and host validation under the active Windows application-control policy. The existing uncommitted desktop isolation work and existing packages are not changed by this model.
