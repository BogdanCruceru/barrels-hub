# Instance registry

## Update Manager distribution scope - 2026-11-14

Use Update Manager first only for supported, eligible updates under the [standard distribution workflow](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). Development/Test is the normal first validation instance. Its real Web operation and the exact Client iPhone Web operation have VERIFIED_SUCCESS records; these do not establish general eligibility. See [dated evidence and limits](PROJECT-CURRENT-STATE.md#recorded-operation-evidence).

## Distinct target bindings

The following nonsecret bindings are retained from the approved source documentation. They identify separate instances, not permission to read or mutate them. Verify current provider identity, source, environment and affected service before any separately authorized live operation; an environment name alone is insufficient.

| Instance | Project ID | Environment ID | API service ID | Web service ID |
| --- | --- | --- | --- | --- |
| Development/Test | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` | `d1e67287-4880-47c7-aae5-f98f48141298` | `c1bb2912-88df-49d1-9d47-d8de2338050c` | `424378c4-f2a9-48b1-a95c-620871339aa8` |
| Client Production | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` | `864f7470-3b98-467a-9f60-e0042c87df99` | `c0e77764-8416-4994-8c87-d42384cc60f8` | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` |
| Commercial | `e46cb947-e96d-4fbe-8812-cefb98b64425` | `05f0f479-ad4a-4594-a747-465f008784bb` | `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` | `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` |

These instances retain separate deployments, databases, Storage, credentials and domains. Sharing source code does not authorize sharing data or release authority. Keep existing branding and security settings.

## Eligibility and protection

- **Development/Test:** validate the exact candidate, current configuration and applicable compatibility/recovery evidence; a prior success or unrelated CI result does not waive the gates.
- **Client Production:** contains real data and Storage. Only the exact approved iPhone Web patch has the scoped recovery exception recorded in the [release procedure](RELEASE-ROLLBACK.md#e-instance-protection-and-recovery). Other changes retain their own recovery gates; complete PostgreSQL/Vault/Storage recovery remains uncertified.
- **Commercial:** remains separate. Only the exact iPhone Web operation has a recorded VERIFIED_SUCCESS and separate physical iPhone PASS, under its own approved Web rollback exception. Full PostgreSQL/Storage restore remains NOT_TESTED; other Commercial changes retain their own evidence, recovery and approval gates.

## Commercial iPhone operation - recorded result, 2026-11-14

For the unchanged Commercial bindings above, Web deployment `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd` is recorded SUCCESS at `1b91a58c6ec763222b8a13518cacca103efb5445`; API remains `e24a1e8c81245eeaf079917c59baa5cb4422b29b`. Operation `0c4abf54-72c2-42f3-9443-767e4a722203` reached VERIFIED_SUCCESS with one dispatch and one reconciliation event. The [canonical result](COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14) distinguishes journal evidence from operator-confirmed deployment/API status and physical acceptance. This dated Web-only record advances no schema, Storage, full-restore or other-instance status.

Current deployment SHAs must come from fresh target evidence. The dated Web/API identities in [current state](PROJECT-CURRENT-STATE.md) are historical operation records and must not be substituted for that check.
