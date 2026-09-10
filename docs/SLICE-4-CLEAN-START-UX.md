# Slice 4 — Commercial Clean Start UX

**2026-09-10: IMPLEMENTED / DEVELOPMENT/TEST PASS.** Final Web application `ebccb796ec3f26186ed15fb620f5fb404cd9f0df` was promoted to shared `feature/task-deadline`, preserving all three commits from `feature/report-track-clean-start-ux` and approved base `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`. Product Owner verification records Web SUCCESS, API SKIPPED and unchanged LEGACY schema v17. The [dated instance evidence](INSTANCE-REGISTRY.md#developmenttest-slice-4-close-out) distinguishes this deployed Web SHA from the later documentation-only close-out SHA.

## Implemented behavior

- Login retains `/login` → `/`. An Executive sees **Configurează organizația** only after a successful empty Administration Location catalog read. Any persisted Location, including inactive records, suppresses that first-step card. Operational Location access is not evidence of organization emptiness. There is no global account scan, wizard, new onboarding route, percentage or stored completion flag.
- Existing Organization forms create Locations and Divisions. Empty-state guidance leads to the next step; Division cards explain Location associations using existing checkboxes. Failed creates retain values; failed associations retain the last confirmed checkbox state. No Location creation grants access.
- Users explains the active-Location prerequisite before normal provisioning. The initial Administrator remains a real account, not a zero-user state. Work eligibility and management authority remain separate. Missing usable Division/mapping choices receive guidance without inventing a Membership save requirement or changing existing validation.
- A confirmed empty authorized Location response replaces the full Create Request/photo form with a compact blocked view. Executives can open existing Users Administration; other roles are directed to ask an Administrator. Failed reads offer retry, not a zero-scope claim. Populated forms and server-authorized Requests/Tasks/Reports/Inbox history are preserved.
- After a successful change to the current Administrator's own Location set, **Reîncarcă accesul** explicitly invokes `AuthProvider.reloadAccess()`. It reuses existing legacy/renewable restoration and server `/me` verification. It never applies locally selected access or the user-save response as the authenticated principal. Other-user saves and unchanged own Location sets do not trigger the prompt.
- A transient access-reload failure keeps the persisted-save success distinct from the session error, retains the previous verified principal and offers retry. Invalid authentication uses existing login handling. Delayed responses are guarded against a newer session, including writes to stored session data. No mutation is replayed by refresh.

No API, contracts, schema/migration, environment variable, dependency or authorization change. No automatic Location/Membership/Management Scope grants. No CLEAN/LEGACY terminology or schema-provenance flag is added to normal Web UX. Managed Commercial Clean provisioning, branding and actual hosted acceptance remain separate work.

## R1–R3 freshness corrections

The original implementation commit `e20edf7e76b8481c0c2e82730f941b8d7f3eb715` remains intact. Final review found stale Organization/Users catalog handling and loss of the Create Request Location draft during revalidation. The following corrections were implemented and verified locally on 2026-09-10; they do not establish hosted acceptance.

- Organization, Users and Create Request share a small page-local request guard. Each load has a generation and an opaque context identity; session/principal changes and unmount invalidate earlier work. Only the latest active response can establish data, error or loading completion. Tokens are not copied into catalog/draft state or messages.
- Organization and Users distinguish unknown/loading/error from current ready data. Earlier empty catalogs cannot establish prerequisites after a failed re-read. Selected-user loads also retain selection revision protection. After a session change, an existing Users editor stays blocked until an explicit current reload; unsaved edits retain the existing discard confirmation.
- Create Request separates the same-user draft Location from verified authorized options. Loading/error preserves the draft visibly as unverified and blocks both normal and programmatic submission. A successful retry retains the exact choice if still authorized; otherwise it clears that choice and requires explicit selection, without substituting the first Location. Initial first-load selection is unchanged. Logout/principal changes clear the previous user's Location draft. Only a successful current empty response produces the compact zero-scope view.

Focused mounted regressions reproduce the old empty/error ordering, token/principal and selected-user changes, failed re-read, preserved/removed draft choices, blocked submission and current empty results. A dedicated failed-Division-create test verifies retained input and unchanged persisted guidance. These supplement the original 60-file / 982-test runs, which did not cover the defects found in final review.

## Organization conflict-recovery correction

Combined review of `e20edf7e76b8481c0c2e82730f941b8d7f3eb715` and `bc9b92b7f5e35b2cfab2ed48a344be490a22366c` reproduced a remaining race: an obsolete mutation conflict could start a catalog reload, supersede a newer read and leave Organization loading. Both commits remain preserved. The subsequent correction is local to [Organization](../apps/web/src/AdminOrganizationPage.tsx); the shared request guard, Users and Create Request production code are unchanged.

Each mutation captures the active catalog request's validity check, which includes its opaque session/principal context, read generation and mounted lifetime. Recovery checks that captured eligibility synchronously before beginning a new load or writing any state. A newer read, including one in the same session, makes the older mutation ineligible. Obsolete completion/error/finalization performs no state application or recovery request. A legitimate recovery starts one catalog load and rechecks its validity before showing a reload result; failure ends in error with retry and does not claim successful reload. Existing confirmed arrays are retained during a legitimate refresh, while the existing UI gate requires current ready data before exposing catalog forms or empty guidance. Obsolete recovery leaves the current populated view untouched.

Nine new [mounted production-component cases](../apps/web/src/AdminOrganizationPage.mounted.spec.tsx), using the real guard, cover token/principal replacement, newer same-session reads pending or ready, legitimate recovery success/failure, unmount and superseded recovery completion/finalization. Eight failed before the fix; the legitimate-success case already passed. All nine pass after it. Earlier 61-file / 997-test runs are retained as historical R1–R3 evidence and did not cover this recovery gap. The validation below was rerun after the local correction on 2026-09-10.

## Validation

| Check | Result |
|---|---|
| New Organization recovery cases | PASS — 1 file, 9 selected tests |
| Organization, R2/R3 freshness and failed Division create | PASS — 2 files, 38 tests |
| Administration, Create Request and auth/session regressions | PASS — 14 files, 240 tests |
| Web typecheck | PASS — existing contracts build included |
| Web production/PWA build | PASS |
| Full Web run 1 after recovery correction | PASS — 61 files, 1006 tests |
| Full Web run 2 after recovery correction | PASS — 61 files, 1006 tests |
| Full API suite | Not rerun; API/contracts source unchanged |
| Responsive CSS / mounted actions | Reviewed / PASS |
| Hosted desktop regression | PASS — Product Owner observations on populated LEGACY Development/Test |
| Real-device mobile visual/interaction acceptance | PASS — Product Owner verification on the tested physical phone |
| Exact 320/360/390 widths / exhaustive device matrix | Not separately certified / not performed; accepted limitation, not a Slice 4 closure blocker |

The repository has no configured real-browser acceptance tooling. No browser dependency was added. The shared guidance component uses one-column layout, wrapping text, constrained widths and actions at least 48px high. Existing mobile Administration navigation remains. Mounted jsdom tests prove behavior, not physical layout. Existing Vite configuration/chunk/deprecation warnings and jsdom document-navigation notices remain visible in successful checks.

## Hosted acceptance and limits

**Product Owner evidence recorded 2026-09-10 — PASS:** Web deployed successfully at `ebccb796ec3f26186ed15fb620f5fb404cd9f0df`; API for Slice 4 was SKIPPED. The database is unchanged, and Development/Test remains LEGACY schema v17. These supplied observations were not repeated as live infrastructure/database checks during documentation close-out.

- Desktop: the Product Owner opened the hosted application as `EXECUTIVE_MANAGER`. Normal Home loaded with **Locațiile tale: 4**, navigation remained usable and no obvious layout regression appeared. The **Configurează organizația** card correctly did not appear because the instance has persisted Locations.
- Mobile: **real-device mobile visual/interaction acceptance PASS on the tested device**, a physical phone confirmed by the Product Owner. No specific device/browser or exact viewport dimensions were supplied.
- Exact 320/360/390 browser-width acceptance was not separately performed/certified, and no exhaustive device matrix was performed. This is not exhaustive all-device geometry certification. The Product Owner accepts the real-device result alongside responsive code/test coverage as sufficient for Slice 4 closure.
- CLEAN-specific empty states cannot be naturally exercised on this populated LEGACY target without modifying business data. Their acceptance evidence remains the automated tests of real production components. No claim is made that these cases were manually exercised on hosted Development/Test or that business data was modified to manufacture them.

Accepted R1/R2/R3/P2, Organization/freshness 2 files / 38 PASS, broader regression 14 files / 240 PASS, two full Web runs of 61 files / 1006 PASS and Web typecheck/build PASS remain unchanged. They were not rerun for this documentation-only close-out. Hosted observations supplement that evidence; they do not replace it or establish Commercial Clean/customer provisioning, a managed CLEAN Administrator, completed branding or Client Production changes.

## Manual acceptance after authorized promotion

This is the retained reference checklist for future regression/target acceptance, not a claim that every item below was manually executed in this close-out. The completed Product Owner observations and accepted limits are recorded above. Additional target work requires its own approved scope; do not alter live Development/Test organization data to manufacture a CLEAN state. Use an approved synthetic/disposable or otherwise appropriate context for empty-state exercises.

Desktop:

- Executive with a confirmed empty Administration Location catalog sees the Home card and can navigate normally; Staff sees no card or Administration action. A populated catalog has normal Home content without the card.
- Follow existing Location → Division → association workflows. Verify failed saves preserve input and do not advance guidance. No access is granted automatically.
- Check active-Location prerequisites in Users, missing Division/mapping guidance and distinct Membership/Management Scope explanations. Existing populated user forms still work.
- Explicitly change the current Administrator's Location access, save, then choose **Reîncarcă accesul**. Confirm Home and Reports reflect server-verified access. Test a reload failure: save remains confirmed, retry is offered, no update is repeated. Another-user edit must not offer self reload.
- Zero authorized Location options show compact Create Request guidance without request/photo inputs. Failed options show an error/retry instead. Valid populated options retain the normal form.
- During same-user Location revalidation, keep the draft choice while submission is blocked. Retry must retain that choice when authorized or require explicit reselection when removed; another principal must not inherit it. Delayed catalog responses must not replace newer Organization/Users state or establish empty guidance after failure.
- An older Organization mutation conflict must not replace a newer pending or populated catalog read, start another recovery or leave loading stuck. A current conflict must still reload successfully or expose a reachable retry on reload failure.
- Verify populated Requests, Tasks, Reports and Inbox, including personal/history records permitted by the backend despite empty current Location scope.
- Verify session expiry and a page reload midway through setup; guidance follows persisted data without completion flags.

Optional additional width-matrix coverage at **each of 320px, 360px and 390px** (not separately certified for this close-out and not a remaining Slice 4 closure gate):

- Confirm no mandatory horizontal scrolling or clipped card text.
- Reach all primary actions, the Administration menu and the existing navigation.
- Check Organization/User guidance, Create Request's blocked state and the access-reload action, including retry copy.
- Confirm controls remain usable with long names and normal vertical scrolling, with no modal chain or mandatory multi-column workflow.

For future acceptance runs, record actual Web/API deployed SHAs and observed outcomes only after fresh target-specific verification. This close-out records Product Owner supplied runtime evidence; a local build or commit alone does not establish Development/Test PASS or Commercial Clean deployment.

## Documentation and promotion boundary

Permanent context and detailed guides distinguish the implementation, automated tests and supplied runtime evidence. After successful documentation close-out promotion, the Product Owner must manually refresh [AI-PROJECT-CONTEXT.md](AI-PROJECT-CONTEXT.md) and [REPORT-TRACK-COMMERCIAL-CLEAN.md](REPORT-TRACK-COMMERCIAL-CLEAN.md) in ChatGPT Project Sources. No automatic synchronization exists.

Slice 4 implementation changed Web source/tests and documentation, and was subsequently promoted and accepted as recorded above. This close-out changes only documentation and advances shared Git source; it must not replace the accepted Web application SHA in deployment records. Web and API are expected to skip the documentation push, leaving Web application `ebccb796ec3f26186ed15fb620f5fb404cd9f0df` active; post-push skip results are not independently verified here. No manual deployment, live database write, Client Production access, Storage operation or hosted configuration change is included.
