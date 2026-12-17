# Controlled release and rollback

## Web Push · 17 decembrie 2026

[Raportul Push](PUSH-LIFECYCLE-20261217.md) identifică versiunile instalate și verificarea locală peste vechiul plafon. Pentru [DEV](PUSH-LIFECYCLE-DEV-20261217.md) utilizați doar referințele DEV. Pentru celelalte două instanțe, artefactele anterioare sunt următoarele.

Commercial Web `b170f8b2-5682-41c8-a189-744cd04d135a` (`10a0700247cdd8dd4a3bc68cbcbea07a20a47d67`), API `f0b1779e-9e71-485b-85c1-705f0ee81059` (`15b7d8248f90f263287b12a4d5f9136f2ada17d6`).

Barrels Web `ec0525e2-7930-4820-9732-b45929017def` (`b7c985693b5d104fe18ed4701637bf0cb5d6e559`), API `afeea7e5-e91c-4b98-9659-249a61845907` (`445e9276343d9b71a57b539c1259b5bd4742fd16`).

După reconciliere și autorizare, Web întâi, apoi API dacă este necesar. API anterior poate reînregistra abonamente valide peste zece, însă refuză admiteri noi la plafon. Nu reduceți numărul de abonamente prin ștergere. Starea persistentă nu revine automat. Păstrați cheile și configurația fiecărei instanțe.

## Revenire Web A și B · 17 decembrie 2026

[Referințele acceptate și identificatorii tuturor serviciilor](RELEASE-CLOSEOUT-20261217.md) sunt punctul de comparație. Proceduri pregătite, fără execuție. Pentru o intervenție autorizată separat, reconciliați întâi starea operației, proiectul, mediul production, serviciul, profilul, configurația anterioară și disponibilitatea imaginii. Dacă operația are rezultat incert, nu o repetați. Dacă starea a avansat, opriți-vă și identificați noul punct de revenire.

- **A · Commercial.** Păstrați configurația Web din `data/release-a-10a07002/baseline.json`, repo `BogdanCruceru/barrels-hub`, rădăcină `/`, ramura `commercial/v20-tls-release-20261105`, `source.commitSha=e24a1e8c81245eeaf079917c59baa5cb4422b29b` și `VITE_BRAND_PROFILE=report-track`. Selectați numai [imaginea Commercial precedentă](RELEASE-A-COMMERCIAL-20261217.md), SHA `09784bc4a9beb73e12a7e8ac5c094b9e483bb748`, deployment `60b3b484-ef9c-40fc-9285-0d238cd76510`. Manifest anterior SHA-256 `e2e05ad26cffb6caea3d9b91c7007836599ddd9f426723f3c2b3a7131a47b118`.
- **B · Development/Test.** Restabiliți configurația Web din `data/release-b-d405938c/baseline.json`, același repo, rădăcină `/`, ramura `codex/task-ux-chat`, `source.commitSha=18c7989aa0ea7b401a2a796eae994f62f35327e5`. Eliminați punctual `VITE_BRAND_PROFILE` fără redeploy intermediar. Confirmați absența variabilei și lipsa unei lansări intermediare. O valoare goală sau `barrel-hub` explicit nu reproduce absența. Dacă noua imagine a intrat în serviciu, selectați numai [imaginea DEV precedentă](RELEASE-B-DEVTEST-20261217.md), SHA `c9927d79e4215616d2983e845c68196ecde9c445`, deployment `30e89bef-ebac-4529-b417-913c189af754`, build `af3c1f59-33db-4935-8bd7-e58e72e19ee0`. Manifest anterior SHA-256 `f5a7a6ce9452a67bb02f7fcedda547d3cc44b1a73eaf81b9dd0cde46e65b8831`.

Folosiți o singură operație Railway de rollback sau redeploy al artefactului exact, fără reconstruire din capul ramurii. Verificați SUCCESS, SHA, manifestul și profilul. Comparați cu `RECOVERY.md`, `baseline.json` și `before/report.json` din directorul local al lansării, în worktree-ul său. Confirmați liveness și readiness direct și prin proxy, Login, sesiunea, workerul, actualizarea unei file după sincronizare și celelalte cinci referințe. Păstrați datele locale și instalarea. Fără intervenții pe API, baze de date sau stocare.

## Commercial C+ · acceptare fizică · 17 decembrie 2026

[Raportul tehnic Release A](RELEASE-A-COMMERCIAL-20261217.md) consemnează imaginea Web precedentă `60b3b484-ef9c-40fc-9285-0d238cd76510`. Păstrați profilul report-track și API-ul existent.

## Barrels DEV · acceptare fizică · 17 decembrie 2026

[Dosarul Release B](RELEASE-B-DEVTEST-20261217.md) identifică imaginea Web precedentă `30e89bef-ebac-4529-b417-913c189af754` și restaurarea selectorului absent fără deploy intermediar. API rămâne neschimbat.

## Revenire AI v3.1 și Share Target

Rollback-ul hotfixului afectează numai imaginea API. Imaginile precedente sunt compatibile cu ledgerul extins, citirile canonice și Web-ul instalat. Fallback-ul funcțional al semanticii folosește AI v2.2 prin dezactivarea semanticii în API, cu contabilizarea curentă păstrată. Pentru o problemă Web, folosește opțiunea Web separată și verifică workerul, sesiunea și înregistrarea Share Target. În Development/Test Web-ul precedent păstrează Share Target. În celelalte instanțe Web-ul precedent revine la AI v2.2, iar selectorul manual rămâne disponibil pe dispozitiv.

| Instanță | Imagine API de revenire · deployment | Imagine Web precedentă · deployment |
| --- | --- | --- |
| Development/Test | `1aa016ed43401859e01aa61916932ee7407931ea` · `c5146c2d-569e-4b88-90dd-7fdb24bbd559` | `ef2600ea9b32bb5b6f8315ee70763953b6873b42` · `13d142db-93fd-41f0-9bc2-5f762f6f5a69` |
| Commercial | `09784bc4a9beb73e12a7e8ac5c094b9e483bb748` · `2f0f6fda-5eb6-43d7-b270-8d4d61836b5b` | `af43899aeb066eb1ed80b80a25079cea1309e5db` · `411ed1bc-bf3b-434c-b4f3-0aed5a82cef7` |
| Client Production | `b7c985693b5d104fe18ed4701637bf0cb5d6e559` · `87703242-b085-4eb8-8309-2e94e86c127a` | `74ae849eee68e1a1eb57ec143ea40371fa6209f5` · `58580ee0-f697-4b7e-87ef-8cf2b17078d6` |

După revenirea autorizată, verifică readiness direct și prin Web, configurația, registrul și logurile. Client rămâne read-only sub Rule 14. Pentru un defect de cod, rollback-ul păstrează schema aditivă, datele și istoricul financiar. Un rezultat Railway incert cere reconcilierea operațiunii inițiale. [Checkpointurile refolosite](BACKUP-RESTORE.md#checkpointurile-ai-v3--13-decembrie-2026) · [Dovezi](RELEASE-CLOSEOUT-20261213.md)


## Instalare tehnică și activarea prelucrării

Aplică autorizarea pentru ținta și candidatul exact, controalele tehnice și verificările de recuperare. Gestionează documentele juridice și administrative separat. Dacă o obligație legală este indispensabilă pentru activarea unei prelucrări, identifică obligația și operațiunea afectată. Continuă lucrările autorizate care pot fi executate în siguranță cu acea operațiune inactivă și verifică starea după instalare.

Refolosește aprobările acordate pentru același mandat. Menține autentificarea, autorizarea, permisiunile individuale, Management Scopes, izolarea instanțelor, protecția secretelor, integritatea datelor, backupul, rollbackul, plafoanele financiare aprobate și Rule 14. [Rule 15](../AGENTS.md#simplicity-first--proportionate-risk)

## AI v2.2 — revenire de cod

| Instanță | Fallback verificat | Servicii |
| --- | --- | --- |
| Development/Test | `8c9bd36c82d02d5880ef53a95f651d493c5fa90a` | Web `dda35e8d-0ed0-4543-8799-98eaf1606c9a`. API-ul instalat rămâne activ. |
| Commercial | `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd` | API `74b2a7b4-ee7c-49c7-8311-0f5fac4891e7`, Web `e5f61990-9477-4ad3-8dcf-020963b5d1fb`. |
| Client Production | `a4e7e53c471e34fec3e0076456bf1365f1176f6e` | API `74c7d6d7-1277-4dd7-9c49-f72cdea9e8f5`, Web `9d87d78b-3770-4477-994c-ac3386e9c81d`. |

Verifică disponibilitatea artefactelor și autoritatea exactă înainte de revenire. Dacă incidentul este Web, folosește rollbackul Web compatibil. Păstrează extensiile, datele și istoricul financiar. Aplică Rule 14 în Client Production. Orice restore al datelor are mandat separat și blocare Saved Conversations până la reconcilierea ștergerilor.

În verificarea release-urilor au fost zero apeluri GPT suplimentare. Commercial a observat readiness la 4 min 57 s de la comanda de oprire. Medianele de probe au fost 621 ms API și 67 ms shell Web. În Client Production, comanda de oprire și revenirea la readiness au fost separate de 87,8 s, cu aproximativ 66 s între probele fără readiness. Medianele de rollout au fost 624 ms API și 66 ms shell Web. La release-ul Web Development/Test nu s-a observat indisponibilitate în cele 192 de probe pereche. [Development/Test](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md) · [Commercial](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md) · [Client Production](AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md)

## UX v26 release fără migrare

UX v26 a păstrat LEGACY v24 și ledgerul 1–24 în fiecare instanță. Aplică rezultatele și limitele numai perechilor de build și țintelor verificate. [Baseline-uri](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines) · [Acceptare](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md)

1. Pregătește online operatorul, accesul, instrumentele, custodia, laboratorul și limitele operațiunii.
2. Identifică exact instanța, serviciile, deploymenturile, sursa, schema, scriitorii și triggerele.
3. Publică numai referințele autorizate ale candidatului și fallbackului, cu readback.
4. Obține un checkpoint coerent al PostgreSQL și Storage din instanța țintă, cu excluderea writerilor demonstrată.
5. Sigilează arhiva în custodie și verifică prin descărcarea independentă dimensiunea și SHA-256.
6. Restaurează independent în laborator și verifică paritatea, RLS și startupul celor două API-uri în `verify`.
7. Confirmă că fallbackul compatibil este disponibil. Activează-l intermediar numai când lipsește o imagine disponibilă și calea echivalentă nu poate fi demonstrată, în limitele autorizării.
8. Promovează întâi API-ul la SHA-ul autorizat prin ruta calificată pentru instanță.
9. Confirmă gate-ul API pentru SHA, digest, manifest, schema, readiness direct și prin Web-ul anterior, capabilități, workeri și particularitățile țintei.
10. Promovează Web la SHA-ul autorizat, cu branding, proxy, sesiune regenerabilă și PWA păstrate.
11. Verifică post-release deploymenturile exacte și resursele servite. Aplică regula 14 în Client Production.
12. Înregistrează acceptarea fizică Product Owner, cu domeniul probelor și limitele. În Commercial continuă cu curățarea autorizată și confirmarea stării operaționale curate.

Development/Test permite downtime tehnic fără fereastră formală de mentenanță. Commercial urmează aceeași politică în absența clienților activi și a datelor operaționale reale, confirmată pentru operațiunea efectivă. Client Production cere un interval protejat și controale proporționale cu datele și activitatea clientului. Un deployment de mentenanță sau o procedură de migrare se justifică prin necesitatea demonstrată. Reutilizează dovezile valide și evită repetarea checkpointurilor, restore-urilor și suitelor istorice fără motiv tehnic. [Procedură backup și restore](RECOVERY-LEGACY-V24.md) · [Timpi măsurați](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md#recovery-și-durate-observate)

### Revenire după date UX v26

| Instanță | Deployment Web anterior compatibil | Fallback API compatibil |
| --- | --- | --- |
| Development/Test | `d1318abc-2e36-48fc-b718-e4e1b7ca1fb5` | `5cd9652f-d34d-4bfb-8850-f61ffc03ed0e` |
| Commercial | `371b27e7-ca37-4f44-be3b-14b6ae62135e` | `a39b7480-664a-4d48-919c-29a063109d75` |
| Client Production | `d1b16085-3c0c-4be0-ad1a-14026bfc2c5f` | `1bcb85eb-2936-4089-a2c7-208030e91f84` |

Pentru regresie Web, confirmă Web-ul anterior cu API-ul efectiv și cu datele persistate. Pentru regresie API, fallbackul Slice 2.1 păstrează rutarea, istoricul, atașamentele, granturile și remedierea RESOLVE. Web-ul UX v26 pe fallback păstrează fluxurile compatibile, cu proiecțiile administrative noi indisponibile. Verifică SHA, digest, disponibilitate, configurația efectivă și readiness după o revenire autorizată. API-ul UX v25.1 precedă remedierea RESOLVE și are limitări de citire și procesare pentru noile date de triaj.

Pentru regresii de triaj, evaluează `PROBLEM_TRIAGE_READ_ONLY=true`. În candidatul calificat, oprește scrierile noi de triaj și rutarea nouă, păstrează raportarea fără rută, citirea autorizată, istoricul, atașamentele, Taskurile și reconcilierea operațiunilor confirmate. Workerul continuă să evalueze intențiile persistente cu verificarea autorității și a rutei. Pentru checkpoint aplică writer exclusion separat.

O revenire de cod păstrează efectele administrative confirmate și revocările. O restaurare necesită autorizare proprie, un punct de recuperare compatibil și decizie privind datele de după cutoff. Reconcilierea unei comenzi Railway incerte folosește ID-ul operațiunii și starea canonică înainte de orice retry. [Checkpointuri](BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points)

## Published archive custody and recovery components

Prepare the approved checkout and executor before the maintenance decision. Verify the selected DPAPI slot or masked fallback, the isolated container and its 7-Zip codec, and the inputs for the exact authorized checkpoint. The Development/Test v24 adapter relies on the capture and independent transfer receipts. A successful custody marker still needs independent SHA-256 and isolated restore evidence for the fresh checkpoint. The v23 reader and Vault ACL helper retain their historical and isolated scope. [Custody and runtime](../tools/archive-custody/README.md) · [Recovery reader](../tools/recovery-v23/README.md) · [Backup procedure](BACKUP-RESTORE.md#windows-archive-password-custody)

## UX v25.1 Informări Web rollback

For an authorized UX v25.1 Web rollback, use the previous compatible Web image for the selected instance with its own API and LEGACY v24, ledger 1–24, in place. The availability evidence comes from the respective releases. Confirm current image availability, configuration and exact target at execution. Reconcile any uncertain deployment before retry. The UX v25 post-migration API recovery procedure remains a separate operation.

| Instance | Prior Web SHA / deployment / image | Effect of reverting |
| --- | --- | --- |
| Development/Test | `285d25db39fb6aee2a767e044b6e41bdd23216ea` · `d1cf7160-9da2-45d9-b239-66234f9d51ae` · `sha256:4f0069b62caee346eb5e69ccf1d2af4eef242140c79cf6a965cf213f438f54d6` | Keeps the 404/409 fixes and restores two-step confirmation for all active users |
| Commercial | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` · `34b9781b-2ccc-4dce-9b67-ac2971500f6b` · `sha256:b7d992f3ccf8982b019521de679b52fca7e26c4b3d8a52ff18706fb2fe8a21af` | UX v25 Web, Informări 404/409 can recur |
| Client Production | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` · `492b5d8d-81b0-4bf6-a264-c042997ab718` · `sha256:ee05133e23c62002060ed1cf696ec3f59a49cafdbd27904095e2f48b4f9debb5` | UX v25 Web, Informări 404/409 can recur |

The Web-only Informări patch used pinned Railway promotion. The release retained API deployment, schema, data and settings on each instance. Update Manager eligibility does not extend to this TypeScript change. [Hotfix release record](UX-V25.1-INFORMARI-RELEASES-20261208.md)

## UX v25 rollback on LEGACY v24

Keep ledger 1–24 and all data after the verified v24 COMMIT. Reconcile uncertain COMMIT, drain or deployment responses before any retry. The rollback entrypoint in the exact API image starts in `API_SCHEMA_POLICY=verify` and freezes Task conversation media writes, processing and cleanup. It preserves authorized access to published photos and PDFs, regular text and eligible operational attachments. Use the compatible Web image for the same target. Commercial also requires `COMMERCIAL_STARTUP_MODE=verify-legacy-v24` and its existing `verify-full` TLS configuration. Keep each target's normal release mode, routing, Storage, Push and authorization bindings.

| Instance | Exact API source / deployment / image | Compatible Web source / deployment / image |
| --- | --- | --- |
| Development/Test | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` · `15e06003-db32-42f7-808b-1b69ea5315b7` · `sha256:a7d396ddae206e39364d26671a020cf73604dc6b88c1479cb67348bb5d167a06` | `180985c10d01db343d7c7970e45dfc854f000cc2` · `7834cee9-7e70-412b-9c3e-3139906e0e5d` · `sha256:b1e76a8d1a700e5f37daffa880b50bc6c15c34ce7d5a88396c6106c08ac5ab72` |
| Commercial | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` · `410aeb22-8954-4d49-9a5a-97ebed606f3d` · `sha256:144f20292e4a3d15a6baa5d575bf0b1b9d8447af25b9a8f239211fc6f10191fe` | `6100457409cc19e0e618f9e8402fc295734a7320` · `2631b9ae-ab58-4886-80c2-953c8b8bc5f4` · `sha256:aafbc7c277d23dd6112b2c6b3d7194dec2159c35ee47c115e5a50f8d2561672f` |
| Client Production | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` · `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` · `sha256:4afa86e3735ce1d80283991d83a19aa42e20016ffbc26dad4fcf16c6b173e559` | `7f4ac6a033588a50a19d2e275787cac3cca180c8` · `bae8db68-40ce-4bbd-8e4e-3c3c785022ac` · `sha256:b8678f5030c3a68c8a1f2830bbad6660791c9ad0255438de3f0d6726745d2e8a` |

With applicable authority, run the API image with `node apps/api/dist/main-conversation-photo-rollback.js` from the repository root or the equivalent path from the deployment's working directory. Reverify image availability, configuration and direct/proxied readiness before resuming operations. The fallback Web reads published PDFs and preserves an explicit conversation submit flow for allowed operations. Before COMMIT, a newly verified v23 state can reopen with the compatible v23 services. After COMMIT, exclude incompatible v23 images. If both v24 entrypoints fail, preserve maintenance and fix forward on v24. A live data restore requires separate exact-target authorization and data loss assessment. [Release evidence and downtime](UX-V25-CLOSEOUT-20261208.md#migration-recovery-and-availability) · [Checkpoints](BACKUP-RESTORE.md#ux-v25-pre-v24-recovery-points)

## UX v24 Web rollback

Historical UX v24 Web recovery on LEGACY v23. For LEGACY v24, use the applicable UX v25.1 Web image or the separate UX v25 post-COMMIT pair above.

| Instance | Prior Web SHA | Railway deployment | Configuration snapshot | Full Web image |
| --- | --- | --- | --- | --- |
| Development/Test | `9b098cd1505ce782fd87983fb43ba4a512849f98` | `7ccbba99-85d1-48b0-8d6a-baa898b40c3a` | `b808c5e0-b0c0-4404-8748-5f2fdc199a9b` | `sha256:03de7ff2c6b87dac7945e24f508aa896027b0d57ef61899738e6f1a18cfc7ca7` |
| Commercial | `785d3c958e4508307bda2c51384b5c5c7fee1361` | `6797c470-32a8-4dc7-8b9e-86cb49e78a7b` | `39a8eb60-95d4-49d4-a29d-b14419ea7df1` | `sha256:756c6f86a96ea9b8b747b2aa5883d17c54506245d5f0d1c6df6154b7e0a47e21` |
| Client Production | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` | `e210f16f-1382-49b2-8c06-2a5d342fdf12` | `3deb840f-5823-4215-927a-75f875857d4d` | `sha256:58846854157a63029d44056c9feb2b385ac9e6d944d957027c45d52b047aad3d` |

Railway reported the three prior Web deployments eligible for rollback at the 6 December close-out. Their application images ran with the corresponding current v23 API and LEGACY schema. The Development/Test rollback is the NAV-07 Web release. Commercial preserves its direct API routing and Report & Track brand. Client preserves its same-origin API routing, Barrels Hub brand and renewable sessions.

For an authorized rollback, select the exact prior complete Web image in Railway and preserve the existing configuration, active API and LEGACY v23 data. Check branding and API routing, HTML, manifest, marker, service worker, bundle, CSS and direct and proxied readiness. Verify an existing session within the applicable rules. Reconcile an uncertain result by service, deployment ID and SHA before retrying or rolling back.

The protected Release B checkpoint restores remain evidence at their pre-v23 cutoffs and are separate from Web recovery. [Release B recovery evidence](BACKUP-RESTORE.md#release-b-v23-recovery-points) · [Current APIs and deployments](INSTANCE-REGISTRY.md#ux-v24-accepted-baselines)

## Maintenance by instance

| Instance | Maintenance decision |
| --- | --- |
| Development/Test | Technical downtime may proceed within the authorized operation without a formal maintenance window. |
| Commercial | While the Product Owner confirms there are no active users, an authorized release may take necessary technical downtime without a formal window, notice or maintenance page. Reconfirm current usage before applying this policy. |
| Client Production | Agree maintenance and exact authority based on customer activity and the operation's real risk. Apply rule 14 to operational verification. |

Keep the applicable native drain, concurrent writer exclusion, signed-upload expiry, consistent PostgreSQL and private Storage checkpoint, independent encrypted copy, isolated restore, controlled migration and rollback checks. Use estimates and monitoring budgets for progress and reassessment. Apply actual technical deadlines, authorized limits and system gates. If a valid gate fails, recover the compatible service to a stable, protected state.

### Environment-specific proportionate risk — 8 December 2026

- **Development/Test.** Plan for the actual synthetic inventory. Reuse matching tests, prior rehearsals and recovery evidence. Choose the simplest sufficient checkpoint and one applicable verification of the fresh cutoff. Authorized technical downtime needs no formal maintenance window. Treat a gap as a release blocker when it threatens an actual mandatory check, data integrity or the demonstrated path to a compatible service.
- **Commercial.** While the Product Owner confirms no active clients and no real operational data, reuse relevant Development/Test evidence and size the backup and maintenance to the actual data and activity. Reassess before release when the use changes. Obtain explicit authority for any accepted data loss or deletion.
- **Client Production.** Use rule 14, keep operational checks read-only and apply the full protections required for the exact data, migration and customer use. Reuse matching technical evidence while verifying target-specific gates.

Before adding a verification, record its concrete risk, the existing evidence, any invalidating change, the simplest sufficient method and the decision it could change. Preserve applicable security, authorization, isolation, schema compatibility and continuous protection at a migration cutoff. A recovery exception must identify the instance, data excluded, likely loss and accepted fallback. Use it only with an explicit Product Owner decision. [Permanent operating rules](../AGENTS.md#environment-specific-proportionate-risk--8-december-2026)

## Lessons from Release B v23

- **Development/Test.** Verify the selected DPAPI credential from the actual executor before downtime. Verify the interactive fallback if it is needed. Distinguish access to a historical Drive archive from independent restore of the fresh checkpoint. Reuse matching tests and observed PWA evidence for the exact build and scenario. Diagnose a missed worker handoff before repeating the probe.
- **Commercial.** Verify that the capture tool accepts the source schema before stopping the API. Initialize the isolated PostgreSQL target and private bucket completely. Verify the browser can open the private Drive folder and independently download the encrypted file. Check effective startup and flags in the deployment snapshot. Complete those checks online. The release record preserves the capture-helper rejection, interrupted custody process and missing bucket that motivated these checks.
- **Client Production.** Keep synthetic rehearsal separate from real PostgreSQL and Storage recovery. Measure online preparation separately from the service outage. Reconcile an uncertain Railway response with the existing service, replica and deployment before considering any retry. Forecast the time remaining to required recovery, COMMIT and reopening deadlines. Preserve the full writer guard through the transition and retain the compatible v23 API after COMMIT.

Reuse compatible recovery tools and evidence under matching source, target and conditions. Review any tooling improvements separately. [Release B recovery points](BACKUP-RESTORE.md#release-b-v23-recovery-points) · [Client evidence](CLIENT-RELEASE-B-v23.md) · [Commercial evidence](COMMERCIAL-RELEASE-B-v23.md)

## Client Production after the v23 commit

Historical record for Release B.

Keep the v23-compatible API and LEGACY v23 data in place. For a Web or PWA regression, confirm that Railway can restore the complete Release A Web deployment `8cbe0415-b7fa-44b5-99c5-3c1b67453b27` at `28688753ca37753cec33ba544311db09867b3d61`, digest `sha256:08db893d86ca59a6d33c7e6b1462a76141f4b74116b7b67383680e8bd65dcfd0`. Verify the effective configuration and API B readiness first. After rollback, verify the restored Web shell, manifest, worker and hashed assets, the deployed build and direct and proxied readiness. Apply rule 14 to authenticated and PWA checks. Reconcile any uncertain Railway response by exact deployment before another dispatch.

For a material communication regression, use the v23-compatible API with the tested `COMMUNICATIONS_READ_ONLY=true` setting and normal schema verification. Verify the effective deployed setting and readiness, including the disabled communication writes signal. Preserve existing messages, attachments, Inbox state and the database and Storage metadata. A pre-COMMIT abort can return to the exact former v22 API only after a fresh read confirms that the guarded transaction ended and the v22 ledger and data remain intact. A full overwrite from the encrypted v22 checkpoint requires separate target-specific authorization and review of subsequent writes. [Client v23 release record](CLIENT-RELEASE-B-v23.md)

## Development/Test compact chat Web rollback

Railway confirmed the previous Web deployment `e717d22b-646b-4a58-b0d1-06db35d1da35` supports rollback and image redeployment. Its image digest is `sha256:aa50c6974c91ef26d090affcb81fd05197bf8b00b31aef136037007fbf9756f7`. A separately authorized rollback restores that complete Web image, including the shell and worker, with the current API and data in place. The Web-only release introduced no persistence changes, so recovery used the retained Web image without a fresh PostgreSQL/Storage checkpoint. Verify the served build, worker handoff, protected session and proxied readiness after rollback.

## Commercial after the v23 commit

Historical record for Release B.

Use the v23-compatible Commercial API image and keep v23 with its data. `COMMUNICATIONS_READ_ONLY=true` is the tested containment setting for the new communication writes, dispatch and cleanup. It preserves authorized access to published history and files. In the hosted transition, Release A Web `9b5d6da3-b79b-45bb-9595-6d8152bce55e` passed proxied readiness against API B before Web B installation. A full restore over hosted Commercial requires separate exact-target authorization and a review of writes after the checkpoint. [Commercial release evidence](COMMERCIAL-RELEASE-B-v23.md)

## Development/Test after the v23 commit

Historical record for Release B.

The 30 November PDF and notification patch replaced only application images. Railway confirmed the preceding v23 API and Web deployments still support rollback and redeployment. The API baseline digest is `sha256:226a809dda1f221c7e9031c45e6e6b29f322ba13c5bc06f41eaa821738c196f5`, and the Web baseline digest is `sha256:eefbff7842d1fe980742fc62d5dfa6d51e48255b7503398c298f57a96a7ff73f`. An authorized rollback keeps the database, private bucket and object keys in place. Previously published PDFs remain downloadable because both APIs authorize and sign the stored object without rerunning upload validation. The older validator may reject a fresh or unfinished upload of that same file. Recheck exact deployment IDs and configuration, drain the outgoing API and verify the resulting route and readiness. [Instance registry](INSTANCE-REGISTRY.md#release-b-in-developmenttest)

Keep the v23-compatible API and schema together. The verified containment setting `COMMUNICATIONS_READ_ONLY=true` suspends communication writes and their Push dispatch while preserving operational Task workflows. The v22 API rejects ledger v23. The encrypted pre-v23 checkpoint supports isolated recovery. Restoring it over the hosted instance requires a separate target-specific decision that accounts for subsequent writes. [Installed versions](INSTANCE-REGISTRY.md#release-b-in-developmenttest) · [Checkpoint evidence](PROJECT-CURRENT-STATE.md#release-b-in-developmenttest)

## Release A Web rollback

Railway reported each predecessor available after the corresponding replacement. Use the complete prior Web image for the affected instance. The Commercial and Client predecessors use the same effective Web build/deploy settings as their replacements. Before any separately authorized rollback, recheck the target, image availability, environment configuration and pending changes.

| Instance | Previous Web deployment | Previous Web SHA | Previous image digest |
| --- | --- | --- | --- |
| Development/Test | `e6d12d42-2093-40ea-8f5a-3581d0815f2b` | `e854184dc0ff35b646d9709d5935d4961cd4e00b` | `sha256:6f6336d929075bf6cb1155d40fdc7fcea2db6ea96369e3c9769be47389e9c90d` |
| Commercial | `93cba257-d319-4a2d-b8cf-1697163da3a5` | `6e1999e24e91611fb7051b8e064646bc13bc393a` | `sha256:ca47a4c9b20f29721bdb24c3f9fd9228eafd6e465eea5abb9d9d4d9833066476` |
| Client Production | `5b516b59-01cb-48a8-9130-822600035d08` | `c124459427a4f4f148cac948caa062fd93e7811c` | `sha256:9cd55751f47a39308ffce92fcabd7b45171bdb737e9ba72310879cc7bc1a74cd` |

Keep the v22 API and database online. Allow the existing service worker to negotiate activation when all tabs are safe. Verify the restored shell, worker and hashed assets, current route and session where authorized, and API readiness. [Installed versions](INSTANCE-REGISTRY.md#release-a-web-deployments)

## Client Production protection after release

Apply rule 14 before every Client check. Verify code and endpoint side effects, including audit writes during photo URL issuance, authentication renewal, notification delivery and read receipts. Use the existing authenticated read path only if its effects meet the authorized scope. Validate protected photographs in the independent isolated restore when the live UI would create an audit record. Use target-specific read-only checks and disclose any unverified end-user or device behavior. Match the rollback API and Web to the verified committed schema. [Permanent rules](../AGENTS.md#simplicity-first--proportionate-risk) · [Client v23 rollback](#client-production-after-the-v23-commit)

## Client writer guard and checkpoint custody

Before maintenance, verify the selected [Windows archive custody path](BACKUP-RESTORE.md#windows-archive-password-custody) from the actual executor. Verify availability of the masked fallback if it is needed for sealing or opening. Verify access to the correct private Drive destination, the upload handoff and independent download to the authorized directory, including any encrypted-file confirmation. Keep passwords in local custody. Fit transfer, independent restore, COMMIT and reopening inside the authorized window and the running transaction's effective deadline.

Keep functional S3 keys unless a concrete compromise or authorization change calls for revocation. Bind the target and check every direct writer. For Client, the verified Storage provider paths conflicted with the relation locks. The executor drained the issuing API, waited at least 610 seconds after the last possible PUT, reconciled active and multipart transfers and checked for waiting writers. Both Client keys could remain active under those conditions. Quiet access logs or a read-only backup client alone cannot establish exclusion.

For a rebuilt Railway image with a different digest, record the target, deployment, effective source SHA, builder provenance and both digests. Reconcile the compiled API and shared contracts, dependency lockfile and runtime dependency versions, then verify TLS and compatibility against the expected schema. The Product Owner accepted one specific transition image after the full `apps/api/dist`, `packages/contracts/dist` and lockfile comparison. The observed driver was pg 8.23.0 with TLS 1.3 and `verify-full`. An unexplained difference keeps the candidate ineligible.

Client window 03 retained 61 locks on one PostgreSQL transaction through the v21 cutoff comparison, target/owner and schema checks, v22 DDL, data and ACL verification, and one COMMIT. A separate guard retained 37 provider relation locks across the handoff to the verified normal API. The monitor observed the same transaction 438 times. COMMIT was submitted at 01:11:17 and reconciled at 01:11:18 before the effective cutoff at 01:15:07. If acknowledgement is uncertain, keep maintenance, establish the original transaction's outcome from a new connection, and verify ledger, schema, ACLs and data before any reopening. A verified abort on v21 permits the known normal v21 service. After COMMIT retain v22 data and use the v22-compatible API reader and Web.

Archive 03 can recover the last protected Client v21 cutoff. A full checkpoint of the current v22 state needs a separately authorized capture of its database and private objects, followed by independent restore of that capture. Neither successful migration nor the later seven-row recovery copy extends archive 03's coverage to subsequent writes.

Record both the authorized COMMIT deadline and the deadline acknowledged by the running PostgreSQL guard. A later time extension takes effect for a live transaction only when that same guard acknowledges the new deadline with its original PID, transaction start, virtual transaction ID and full lock set. A process that loads its deadline only at startup retains that deadline until exit. After the guard ends, reconcile the ledger and data before reopening the matching API. An independently verified archive still establishes recovery at its snapshot time. A subsequent release requires its own protected cutoff.

Before entering maintenance, verify the selected custody path and that the authenticated browser can save a file to the independent download destination. Encrypted archives can prompt for confirmation in Drive. Only the encrypted file downloaded from the provider is eligible for the length, SHA-256 and independent restore checks. [Client release record](PROJECT-CURRENT-STATE.md#client-production-release-attempt-on-30-november-2026)

## Mandatory checks for the next Client Production release

Apply these checks before the next separately authorized Client Production release. Rule 14, target-specific recovery and the protected Client maintenance procedure continue to apply. [Commercial v23 evidence](COMMERCIAL-RELEASE-B-v23.md#protected-checkpoint-and-migration)

1. **Backup tool.** Before stopping the API, verify that the exact capture and restore tooling accepts the actual source schema and consecutive ledger. Rehearse on an isolated fixture of that version, including the checkpoint helper's schema and ledger checks. For Release B this source was LEGACY v22, ledger 1–22.
2. **Windows password custody.** Before downtime, verify the selected DPAPI credential or the interactive masked fallback from the actual executor. Confirm independent recovery custody for the instance before sealing and opening the independently downloaded archive.
3. **Restore laboratory.** Before maintenance, initialize the isolated database and private Storage bucket. Verify their identity, isolation and readiness, including the bucket's private access, from the executor's actual session.
4. **Independent Google Drive access.** Before stopping the service, verify the authenticated Client folder, the encrypted download confirmation and the separate local download destination. During recovery, download the fresh checkpoint from Drive and verify its size and SHA-256 before restoring it.
5. **Timing.** Track online preparation separately from operational downtime. Measure downtime from the first observed loss of service through verified recovery.
6. **Uncertain Railway response.** Reconcile the original request by target, service, replica and deployment ID. Establish its outcome from Railway state and logs before any separately authorized retry. Keep the original dispatch as the sole operation until its outcome is known.
7. **Effective deployment configuration.** Compare the active deployment snapshot and start command with the service settings and proposed deployment. Resolve any overridden values before proceeding, including attachments, Push, schema mode and drain settings.
8. **Controlled reassessment.** Record the estimated duration, the monitoring budget, decision checkpoints, the effective authorized window and the writer guard deadline. If the estimate or monitoring budget is exceeded, update the forecast and continue while the operation is progressing safely inside its effective technical limits. Reassess the time needed for recovery and reopening. Extending an effective limit requires explicit authority and confirmation that the original live guard retains its deadline and lock set. If a required gate or technical deadline can no longer be met, follow the authorized recovery path and reach a stable, protected service state.

## Transaction ownership for Commercial v22

For the authorized Commercial installation, the operator used one session-mode PostgreSQL connection and one caller-owned transaction. The canonical Commercial target, CA, database owner, LEGACY ledger, source ACLs and production operator checks ran before `applySchemaMigrationV22`. The caller retained the complete writer lock set through checkpoint comparison, DDL, invariant and data checks, and the single explicit COMMIT. The stock CLI opens another connection and the higher-level migration function commits internally. Reconcile a lost acknowledgement through the ledger, schema, ACLs and data on a fresh connection before any other action. Once the previous transaction has ended, a verified v21 database can serve the previously verified normal v21 API and Web. With verified v22, retain schema and data and use the compatible v22 API reader `apps/api/dist/main-conversation-photo-rollback.js` with a v22 Web build. Keep maintenance active while the result is ambiguous and do not replay the migration. [Verified Commercial window](COMMERCIAL-V22-CLOSEOUT.md#single-executor-installation)

On 29 November, Commercial first returned to v21 after losing writer protection. A later authorized window installed v22. [Commercial release record](COMMERCIAL-V22-CLOSEOUT.md#single-executor-installation) · [Permanent operating policy](../AGENTS.md#simplicity-first--proportionate-risk)

## v22 promotion and recovery

The v22 recovery procedure captures PostgreSQL and the private object bytes at a common cutoff. It verifies a separate download of the encrypted archive against a new isolated PostgreSQL database and private S3 bucket. For Commercial, retire the last API replica that could issue a signed PUT, confirm its native drain, wait at least 610 seconds, and reconcile active operations before capture. Client Production requires its own authorization, target inventory, writer survey, capacity estimate and recovery custodian. [Procedure and local verification tools](../tools/recovery-v22/README.md)

Development/Test runs the [accepted Web and API images](INSTANCE-REGISTRY.md#developmenttest-v22-on-26-november-2026). The post-release PostgreSQL checkpoint is documented in [the release record](DEVTEST-CONSOLIDATED-V22.md#checkpoint-post-release-v22). Its Storage-file exception applies only to Development/Test.

For a material API regression after migration, retain schema v22 and start the verified v22 API image through `apps/api/dist/main-conversation-photo-rollback.js` in verify mode. Prefer keeping Web v22 so authorized users can open previously published photos. Preserve messages, attachments, thumbnails, relationships, history, sessions and Push subscriptions. The earlier same-digest normal API deployment `4923dc7b-9f0e-4857-a5e0-b44b38a0920e` is also redeployable for configuration recovery. Selecting its normal start command alone does not activate the photo rollback entry point. The previous v22 Web deployment `654bbb72-38bf-4a16-8e22-ab08243e06da` is available for a Web/PWA regression. Check the loaded build and service worker following a safe reopen. Keep strict v21 API images off v22 databases.

### Future Client Production and Commercial promotions

1. Bind each approved operation to its own real project, environment, service, database and object store. Compare the current Git history for that target with the complete approved feature set (Slices 0, A, B and C plus PWA). Preserve target branding, iPhone behavior, approval security, location and management permissions, authentication, Push, photo settings and Commercial TLS `verify-full`. Build and test each integrated candidate locally. Pin Web/API SHAs, image digests, rollback entry points and PWA compatibility.
2. Run the read-only v22 permission/schema preflight with the target's verified TLS configuration before maintenance. Review exceptional administrative access and preflight the exact rollback and installation images. Use Update Manager only for a supported, eligible operation.
3. Stage `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=60` and `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=0` on the individual API service under its own approval. Verify the deployed settings on the **outgoing** normal replica. An existing deployment without a verified drain allowance requires its supported initial drain procedure. Switch to the same target's maintenance-only replacement with no database connection, workers or migration predeploy. Require COMPLETE, both counters zero, old replica EXITED and no other writers. A timeout or uncertain result stops the operation. [Native procedure](RAILWAY-NATIVE-API-DRAIN.md)
4. Wait at least 610 seconds from the last possible PUT issuance and establish completion of all active operations. Take one consistent checkpoint of PostgreSQL and all required Storage objects, including published originals and thumbnails. Verify the independent encrypted copy and perform an isolated restore and comparison. Client Production and Commercial require their own recovery evidence and approvals.
5. After checkpoint PASS run the protected v21 → v22 migration once. Verify ledger, data, permissions/RLS and integrity, clear the temporary migration command, then bring up the pinned API in normal/verify and install the compatible Web/PWA. Use minimal hosted checks and device acceptance for that target. Reconcile ambiguous operations before any retry. Use the target's verified v22 rollback image after migration and retain new data.

### Commercial operator record of 31 October 2026

**29 November 2026 decision.** For the Commercial v22 installation with photos disabled, the 31 October entry does not establish a current release blocker. Stop the dependent operation if current evidence identifies unauthorized access or if the operator cannot establish the necessary target authority or writer exclusion. The Product Owner disputes the characterization of an active incident. This decision supersedes historical release checklists that required a revocation receipt, a password rotation or an MFA change solely because of that date. The ordinary release, TLS, checkpoint, recovery and separate authorization requirements still apply.

At 10:29:21 Europe/Bucharest on 31 October, the operator sign-in redirect recorded unmasked Supabase access and refresh credentials and a GitHub OAuth credential in local tool output. The JWT declared 10:59:21 that day as its expiry. That timestamp applies only to the access JWT. The record establishes neither subsequent renewal nor third-party access. The earliest Git description appears in the [31 October migration note](https://github.com/BogdanCruceru/barrels-hub/blob/a962699802a72e52fa79212759f233871028e101/docs/COMMERCIAL-MIGRATION-READINESS-20261031.md).

The GitHub records reviewed on 29 November showed issuance that morning. Three November token revocations had different masked identifiers. The current Supabase OAuth grant listed read-only email access. Historical token scope, subsequent revocation and control of the release source cannot be inferred from that grant. A separate database connection was observed without TLS. PostgreSQL password disclosure, interception and later rotation are unverified. No unauthorized change to the repository, infrastructure or application data was identified in the evidence reviewed.

The current Supabase team showed one Owner. The operator could access the organization and the GitHub account had repository admin rights. Independent administrative recovery has separate evidentiary requirements for actions that could remove the only access path. The Commercial backup custodian confirmed access to the independent copy and its private password mechanism.

**Restricted audit evidence.** The original local transcript still contains unmasked credential fields and is readable by the local execution environment. Preserve it under restricted custody. Use a securely redacted derivative for any sharing, verify the derivative before distribution, and omit the raw record from release evidence, Git and Project Sources. Any targeted provider investigation or credential change requires its own scope.

## v21 recovery points and code rollback

The post-release backups on 20 November 2026 are point-in-time online snapshots. Each production API stayed available. One read-only PostgreSQL snapshot per instance supplied both the export and its catalog reference. Restore verification uses downloaded ciphertext from the owner's restricted, instance-specific Google Drive folder and an isolated PostgreSQL 17.6 with networking, external jobs and notifications disabled. Keep the v20 final checkpoints and earlier copies.

| Instance / snapshot UTC | Encrypted v21 archive | Result from the independent copy |
| --- | --- | --- |
| Client Production / 08:24:06 | `Client-Production-LEGACY-v21-20261120-6dbb0990.7z`, 19,858,114 bytes, SHA-256 `127c73bb04530e29afdf0d6bf58a28a1849672005d5ccb075f3a4bf037ac4dfb` | PASS. All 65 archived table datasets matched. All 32 available photographs matched their application hashes and sizes. Storage contained 33 objects including an empty placeholder, totaling 19,558,068 bytes. |
| Commercial / 08:26:17 | `Commercial-LEGACY-v21-20261120-6dbb0990.7z`, 74,288 bytes, SHA-256 `79ca04854aa6e3fc52e2520604725ed3157f9a8104f16b62f3d5f939e9388335` | PASS. All 62 archived table datasets matched. The snapshot contained one application user, nine session families, 44 refresh records, three active Push subscriptions and zero buckets or objects. |
| Development/Test | New export deferred | The inventory had 21 test photographs. The earlier recovery exception covered 17 specific files. The current test dataset has no new post-release restoration point. Its test use, prior acceptance evidence and the shared egress overage support this decision. |

Both independent archives opened with their recovery passwords and restored in a single local transaction. Each comparison covered all 24 application tables including conversation, Inbox and authentication, four archived sequence positions, the full ledger 1–21, constraints, indexes, owners, RLS, grants, role memberships and 1,176 effective privilege checks. Client also recovered 17 users, 66 session families, 677 refresh records, 37 reports, 33 Tasks, 80 Inbox entries and 18 active Push subscriptions. Both conversation tables had zero messages at their respective snapshots.

For Client photos, Storage object versions and sizes in the database snapshot matched the previous protected local copy. Each reused file was hashed again and checked against its object manifest and application reference before archiving, and again after independent download. This saved 19,558,068 bytes of Storage reads. The databases were read over TLS `verify-full`. The PostgreSQL exports were 756,486 and 484,315 bytes before the outer archive. The operational archive passwords, data and private Drive links stay outside the repository.

| Instance | Code rollback on the existing LEGACY v21 schema |
| --- | --- |
| Development/Test | For the conversation-based correction UI, restore Web `1cd850a9-b5a0-41e9-835b-322ac7a2438c` at `79c01fb178a66479c2ca0e54821401a21ba9aefc`; retain the current API. For the earlier Android Push change, the recorded v21.3 pair is API `88c4c4e1-0144-4208-a7bc-6e8edc166ccc`, then Web `e0cc1762-7725-4c13-8352-74109654a947`, both at `971121565b1d546c59e9eea0352837c4ce8284d7`. |
| Client Production | Use the isolated-tested API `971121565b1d546c59e9eea0352837c4ce8284d7` in normal schema-verification mode with the Client configuration and conversations temporarily disabled. Then restore Client Web `9c8de668-3bb9-44a1-a912-acd2b32ab1f8` at `2bdd69898676d6129fb0fd9cca08e9769fcc5f91`. The old hosted v20 API refuses v21. Verify an approved, target-specific API build before any rollback. |
| Commercial | Use the functional API deployment `1fd26d6f-75e7-4b80-aab9-f0fd42d5fc59` at `816c26e255e82881dbe5d0c4b035c97189b894e2` in normal verification mode, with conversations and the new notifications temporarily disabled. Verify direct and Web-proxied readiness, then restore Web `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd` at `1b91a58c6ec763222b8a13518cacca103efb5445`. Retain Commercial TLS `verify-full` and disabled photographs. |

For a future authorized rollback, recheck provider availability and saved startup configuration, drain active writes and workers where applicable, and keep schema v21, messages, session state and history. Database restoration over live data requires its own decision. The [instance registry](INSTANCE-REGISTRY.md#accepted-v21-installations-on-20-november-2026) identifies each target.

**Recovery limits.** The application manages users, session families and refresh records in PostgreSQL. The hosted provider's control plane, project recreation, role passwords, Vault key material and external delivery credentials fall outside the logical restore. Client accepted the residual risk of losing the entire Railway project while independent key custody remains unverified. The Commercial operator record and its release implications were reassessed on [29 November](#commercial-operator-record-of-31-october-2026).

**Egress.** At 08:22 UTC before the exports, Supabase displayed 7.976 GB of 5 GB for the shared Client/Development organization, for 12 November–12 December. At the previous reading it displayed 7.929 GB. Commercial's separate organization displayed 0.17 GB of 5 GB. The shared organization's warning named 20 December. The export file sizes describe the compressed files; Supabase reports billable traffic separately. The 18–19 November evidence and the proposed Inbox polling improvements remain in [the backlog](06-mvp-backlog.md#backlog-tehnic-pentru-inbox). Follow the [existing monitoring procedure](#supabase-usage-monitoring) for comparable intervals.

## Update Manager standard distribution workflow

Product Owner policy, 2026-11-14: use Update Manager as the preferred distribution tool for updates that are actually supported and eligible for the selected instance. This procedure preserves existing executor, evidence, recovery and exact-target approval gates; it does not authorize a live operation. See [recorded successes and limitations](PROJECT-CURRENT-STATE.md) and the [instance registry](INSTANCE-REGISTRY.md).

### Supabase usage monitoring

| Supabase organization | Instances covered by its Egress allowance |
| --- | --- |
| `BogdanCruceru's Org` | Development/Test and Client Production, in separate projects that share the allowance |
| `Report & Track` | Commercial, with a separate allowance |

1. **Before hosted tests or release.** Match the target instance to its Supabase organization and project ref. Record the billing-cycle dates, the organization's Egress usage and limit, and the remaining allowance or overage. For the project baseline, note the start and end of a representative period of ordinary activity and the Shared Pooler and Storage Egress for that period.
2. **During tests and release.** Prefer isolated tests for high-traffic scenarios. Repeat a hosted test only when it answers an outstanding question about the target or verifies a change. Close idle test sessions and extra tabs. During an authorized backup, restore or extended verification, monitor both Shared Pooler and Storage Egress for the affected project.
3. **After release.** Compare project traffic over intervals of the same duration and check whether the rate returns to baseline after the work ends. After a significant operation, check again about 24 hours later when the volume or trend warrants it. If the increase persists, investigate the project and traffic source before starting further intensive hosted tests.

Use the existing usage charts for routine checks. See the [18–19 November 2026 observations and Inbox optimization backlog](06-mvp-backlog.md#backlog-tehnic-pentru-inbox).

### A. Development

Codex inspects the existing architecture and Git state, implements the approved change on an isolated branch, runs relevant tests and security review, and prepares the GitHub candidate identified by its full immutable SHA. Record scope, affected services and compatibility evidence. Check automatic deployment triggers before any separately authorized push; a branch name or local commit alone is not a release.

### B. Validation

Development/Test is the normal first validation instance. Update Manager verifies the exact instance and candidate, compatibility, current target configuration, pending changes and applicable recovery evidence. Missing, conflicting or unreadable mandatory evidence blocks installation.

Use GitHub Actions results only when the workflow and producer are approved, the evidence is authenticated and bound to the exact candidate and required inputs, and actual coverage matches the change. The existing [compatibility workflow](../.github/workflows/devtest-web-compatibility.yml) is manually dispatched; its presence or a local PASS is not live compatibility evidence. Classes without required evidence and approved policy remain blocked. Do not generalize eligibility from another class or previous release.

### C. Installation

When an approved graphical version is installed and the target/change is eligible:

1. The operator opens Update Manager from the Desktop and selects the instance and update.
2. The operator chooses **Verifică și instalează**.
3. After the checks pass, the operator confirms the exact operation once.
4. Update Manager installs only the approved candidate and verifies the result automatically, retaining its separate backend preparation, authorization and execution gates.

Connection or masked sign-in prompts may be needed. Ordinary eligible installation does not require the operator to use PowerShell or Codex. The simplified local interface shows progress through verification, confirmation, installation and result verification; technical details and diagnostics are hidden initially. Its actual installed version must be verified separately.

### D. Reconciliation

Record VERIFIED_SUCCESS only after all mandatory checks for that exact operation pass. If evidence is incomplete or inconclusive, retain the existing operation in the durable journal. **Verifică rezultatul** resumes checking that operation without creating another operation or dispatching a new deployment.

Investigate the real cause of a blocker. Do not repeat a deployment to resolve uncertain verification. There is no automatic retry, redeploy or rollback without the separate authorization required for that action; preserve the existing journal and unresolved-operation safeguards.

### E. Instance protection and recovery

Development/Test, Client Production and Commercial retain separate deployments, PostgreSQL databases, Storage, credentials and domains. Revalidate exact project, environment and service IDs before an authorized action. Client Production contains real customer data and Storage; a Development/Test approval or waiver does not transfer to Client or Commercial.

The Client iPhone recovery exception applied only to Web candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` from baseline `155039f0f8dc0459cdfb87ae109901376e760b7f`. It covered the reviewed CSS and test patch, API continuity, native Web configuration and routing, and provider-confirmed baseline Web rollback. Each future release requires its own protection and recovery gates. The 30 November Client recovery evidence covers the actual v21 database, Vault catalog and private photographs captured at 00:32. [Client release record](PROJECT-CURRENT-STATE.md#client-production-release-attempt-on-30-november-2026)

A Web rollback is not a data restore and may restore earlier service configuration. Before proposing it, verify availability, target, compatibility and material configuration differences. Its execution needs separate exact-target authorization. After an authorized rollback, verify Web/API connectivity, authentication, navigation and relevant logs. A code rollback never substitutes for verified data recovery; destructive database operations require impact inspection, a verified backup, a reviewed recovery plan and exact-target approval.

The Commercial exception `COMMERCIAL_IPHONE_WEB_ROLLBACK_V1` applies only to Web candidate `1b91a58c6ec763222b8a13518cacca103efb5445` from baseline `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, with unchanged API, verified configuration/routing, no pending changes and verified Web rollback. The [exact operation](COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14) reached VERIFIED_SUCCESS, separately from physical iPhone PASS. The 14 November record classified a Commercial full restore as NOT_TESTED. The later [v21 recovery points](#v21-recovery-points-and-code-rollback) document the isolated restore for the active project. Revalidate current rollback availability and the applicable release gates for each subsequent operation.

Unsupported targets or changes stay blocked until approved support, compatibility and recovery evidence exist. Any alternative live procedure requires separate exact-target authorization and must preserve applicable safeguards. Retain earlier incidents and failed attempts as history; a later successful reconciliation does not retroactively authorize an earlier out-of-scope dispatch.

### F. Operation and credentials

Use the existing local Windows-protected token/session mechanisms; never document secret values. Preserve the distinction between implemented, locally tested, deployed, VERIFIED_SUCCESS and Product Owner-accepted evidence. In particular, local simplified UI/progress commit `69828623394ac1667f747f2806f17e91c9b1a046` does not prove that version is installed or that a new operation passed.

The older [initial external-test deployment guide](10-external-test-deployment.md) remains available for its historical/bootstrap scope. It does not replace this procedure for supported updates or authorize changes to existing instances.
