# Barrel Hub - Update Manager operational state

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

Client Production contains real data and Storage. Its iPhone CSS recovery exception is restricted to that exact approved patch; complete Client PostgreSQL/Vault/Storage recovery remains uncertified. Web rollback is not data restoration and may restore service configuration. The [release and recovery procedure](RELEASE-ROLLBACK.md#e-instance-protection-and-recovery) retains separate authorization and post-rollback verification.

Commercial retains its separate exact iPhone Web rollback exception. Full Commercial PostgreSQL/Storage restoration remains NOT_TESTED; the completed Web operation provides no new data-restore evidence or broader Commercial approval. Revalidate rollback availability and configuration differences before any future separately authorized use.

Publishing policy documents changes no runtime, schema, permissions, credentials, deployment settings or real journal. Consult the [instance registry](INSTANCE-REGISTRY.md) and reverify the actual target before any later live action.
