# Slice 4 — Commercial Clean Start UX

**2026-09-10: IMPLEMENTED / LOCAL TESTS PASS; NOT PROMOTED OR DEPLOYED.** Implementation branch: `feature/report-track-clean-start-ux`. Approved shared source/base: `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`. This is a dated source checkpoint, not a deployed application SHA or an evergreen latest SHA. [Instance evidence](INSTANCE-REGISTRY.md) remains separate.

**Candidate reuse, 2026-09-11:** these Web behaviors are independent product guidance retained on the pre-CLEAN simple commercial branch. The title and validation below identify the original Slice 4 work, not a dependency on CLEAN initialization or its first-Administrator command. First-account provisioning remains unsolved on this candidate; original test counts are not a substitute for recombined-source validation.

## Implemented behavior

- Login retains `/login` → `/`. An Executive sees **Configurează organizația** only after a successful empty Administration Location catalog read. Any persisted Location, including inactive records, suppresses that first-step card. Operational Location access is not evidence of organization emptiness. There is no global account scan, wizard, new onboarding route, percentage or stored completion flag.
- Existing Organization forms create Locations and Divisions. Empty-state guidance leads to the next step; Division cards explain Location associations using existing checkboxes. Failed creates retain values; failed associations retain the last confirmed checkbox state. No Location creation grants access.
- Users explains the active-Location prerequisite before normal provisioning. The initial Administrator remains a real account, not a zero-user state. Work eligibility and management authority remain separate. Missing usable Division/mapping choices receive guidance without inventing a Membership save requirement or changing existing validation.
- A confirmed empty authorized Location response replaces the full Create Request/photo form with a compact blocked view. Executives can open existing Users Administration; other roles are directed to ask an Administrator. Failed reads offer retry, not a zero-scope claim. Populated forms and server-authorized Requests/Tasks/Reports/Inbox history are preserved.
- After a successful change to the current Administrator's own Location set, **Reîncarcă accesul** explicitly invokes `AuthProvider.reloadAccess()`. It reuses existing legacy/renewable restoration and server `/me` verification. It never applies locally selected access or the user-save response as the authenticated principal. Other-user saves and unchanged own Location sets do not trigger the prompt.
- A transient access-reload failure keeps the persisted-save success distinct from the session error, retains the previous verified principal and offers retry. Invalid authentication uses existing login handling. Delayed responses are guarded against a newer session, including writes to stored session data. No mutation is replayed by refresh.

No API, contracts, schema/migration, environment variable, dependency or authorization change. No automatic Location/Membership/Management Scope grants. No CLEAN/LEGACY terminology or schema-provenance flag is added to normal Web UX. Managed Commercial Clean provisioning, branding and actual hosted acceptance remain separate work.

## Validation

| Check | Result |
|---|---|
| Focused pages, Administration, auth and navigation | PASS — 13 files, 207 tests |
| Web typecheck | PASS — existing contracts build included |
| Web production/PWA build | PASS |
| Full Web run 1 | PASS — 60 files, 982 tests |
| Full Web run 2 | PASS — 60 files, 982 tests |
| Full API suite | Not rerun; API/contracts source unchanged |
| Responsive CSS / mounted actions | Reviewed / PASS |
| Physical browser geometry / hosted acceptance | NOT PERFORMED; required after promotion |

The repository has no configured real-browser acceptance tooling. No browser dependency was added. The shared guidance component uses one-column layout, wrapping text, constrained widths and actions at least 48px high. Existing mobile Administration navigation remains. Mounted jsdom tests prove behavior, not physical layout. Existing Vite configuration/chunk/deprecation warnings and jsdom document-navigation notices remain visible in successful checks.

## Manual acceptance after authorized promotion

Do not execute this checklist against hosted targets without the separately approved promotion/acceptance plan. Do not alter live Development/Test organization data to manufacture a CLEAN state. Select an approved synthetic/disposable or otherwise appropriate test context separately.

Desktop:

- Executive with a confirmed empty Administration Location catalog sees the Home card and can navigate normally; Staff sees no card or Administration action. A populated catalog has normal Home content without the card.
- Follow existing Location → Division → association workflows. Verify failed saves preserve input and do not advance guidance. No access is granted automatically.
- Check active-Location prerequisites in Users, missing Division/mapping guidance and distinct Membership/Management Scope explanations. Existing populated user forms still work.
- Explicitly change the current Administrator's Location access, save, then choose **Reîncarcă accesul**. Confirm Home and Reports reflect server-verified access. Test a reload failure: save remains confirmed, retry is offered, no update is repeated. Another-user edit must not offer self reload.
- Zero authorized Location options show compact Create Request guidance without request/photo inputs. Failed options show an error/retry instead. Valid populated options retain the normal form.
- Verify populated Requests, Tasks, Reports and Inbox, including personal/history records permitted by the backend despite empty current Location scope.
- Verify session expiry and a page reload midway through setup; guidance follows persisted data without completion flags.

At **each of 320px, 360px and 390px**:

- Confirm no mandatory horizontal scrolling or clipped card text.
- Reach all primary actions, the Administration menu and the existing navigation.
- Check Organization/User guidance, Create Request's blocked state and the access-reload action, including retry copy.
- Confirm controls remain usable with long names and normal vertical scrolling, with no modal chain or mandatory multi-column workflow.

Record actual Web/API deployed SHAs and observed outcomes only after fresh target-specific verification. A local build or commit does not establish Development/Test PASS or Commercial Clean deployment.

## Documentation and promotion boundary

Permanent context and detailed guides describe this source implementation separately from runtime evidence. After later reviewed promotion, the Product Owner must manually refresh [AI-PROJECT-CONTEXT.md](AI-PROJECT-CONTEXT.md) and [REPORT-TRACK-COMMERCIAL-CLEAN.md](REPORT-TRACK-COMMERCIAL-CLEAN.md) in ChatGPT Project Sources. No automatic synchronization exists.

This task changes Web source/tests and documentation only. No push, merge to shared Development/Test, deployment, live database write, Client Production access, Storage operation or hosted configuration change is included.
