# Project orientation: Barrel Hub and Report & Track

## Standard update distribution - 2026-11-14

Update Manager is the preferred standard for supported, eligible instance updates. Develop and review an isolated candidate, identify its exact GitHub SHA, validate the selected instance and applicable compatibility/configuration/recovery evidence, then use the approved graphical operator workflow with one exact-operation confirmation. Development/Test is the normal first validation target. Follow the [canonical release procedure](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow); a blocked or unsupported operation is not automatically eligible for manual deployment.

Real Development/Test and the exact Client iPhone Web operation reached VERIFIED_SUCCESS; the Product Owner separately accepted the Client iPhone behavior. These exact-operation records do not prove general instance eligibility. The graphical launcher and local Windows-protected credential/session mechanisms are implemented in the Update Manager work. The simplified dashboard and automatic progress at local commit `69828623394ac1667f747f2806f17e91c9b1a046` are distinct from proof that this version is installed on the operator's Desktop.

Use GitHub Actions evidence only from approved workflows/producers, authenticated and bound to the exact candidate and required inputs, with coverage matching the change. Workflow availability and local tests alone do not make uncovered classes eligible. Commercial live installation remains unvalidated. The exact Client iPhone exception does not generalize; complete Client PostgreSQL/Vault/Storage recovery remains uncertified.

## Canonical guides and scope

- [Release, reconciliation and recovery boundaries](RELEASE-ROLLBACK.md)
- [Recorded Update Manager state and evidence limits](PROJECT-CURRENT-STATE.md)
- [Distinct instance bindings and eligibility](INSTANCE-REGISTRY.md)
- [Existing system design](04-system-design.md), [roles and permissions](03-roles-and-permissions.md), and [confirmed business decisions](09-business-decisions.md)

This focused policy integration comes from documentation commit `607e7213f7ade1e766a41e1d9092d5d4d267cf04`. The target main base for this integration, `bc80afd43c812eece810c6783eccfe8040e8cb5d`, did not contain these five canonical documents or the full Update Manager implementation. This documentation publication transfers no updater or application code and does not install a launcher. Existing guides and history are preserved; their initial-deployment instructions are not current release authority for existing instances. Recheck real source and target state before any separately authorized live action.
