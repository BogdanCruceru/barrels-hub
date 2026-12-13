# Controlled release and rollback

## AI v2.2 Client Production · revenire protejată pe AI v1

Perechea de fallback folosește SHA `a4e7e53c471e34fec3e0076456bf1365f1176f6e`, API `74c7d6d7-1277-4dd7-9c49-f72cdea9e8f5` și Web `9d87d78b-3770-4477-994c-ac3386e9c81d`. Ambele artefacte sunt disponibile. API-ul AI v1 a pornit pe schema extinsă. Folosește revenirea de cod pentru o problemă de release. Păstrează cele trei extensii, datele și registrul financiar, apoi verifică readiness, AI ON și PWA sub Rule 14. Orice restore al datelor necesită mandat separat și blocarea Saved Conversations până la reconcilierea ștergerilor. [Dovezile release-ului Client](AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md)

## AI v2.2 Commercial · revenire pe AI v1

Fallback-ul Commercial folosește SHA `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd`, API `74b2a7b4-ee7c-49c7-8311-0f5fac4891e7` și Web `e5f61990-9477-4ad3-8dcf-020963b5d1fb`. Pentru o problemă Web, revino doar pe Web. Pentru revenirea perechii, confirmă ținta și artefactele înainte de operațiunea autorizată. Păstrează cele trei extensii, datele și registrul financiar. Verifică readiness direct și prin proxy, AI ON și starea PWA. Un restore de date are mandat separat și impune blocarea Saved Conversations până la reconcilierea ștergerilor. [Dovezile release-ului Commercial](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md)

## AI v2.2 Development/Test · revenire Web

Fallback-ul disponibil în `talented-wisdom` este deploymentul Web `dda35e8d-0ed0-4543-8799-98eaf1606c9a` la `8c9bd36c82d02d5880ef53a95f651d493c5fa90a`. O revenire autorizată înlocuiește doar Web `e85ee759-46e1-412f-a030-babffe249a12`. Păstrează API `3b5682f6-1b70-45bd-a5b4-1535360a04d2`, schema LEGACY v24 și datele. Verifică readiness, AI ON și activarea workerului după revenire. [Dovezile release-ului și limitele de recuperare](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md#revenire-și-limite)

## AI v1.1 — local candidate

The additive quality extension has its own migration and optional flags. A compatible AI v1 rollback keeps LEGACY v24, the financial revision and the private quality table. See the [migration and rollback gates](AI-ASSISTANT-V11-FEEDBACK-COPY.md#migrare-și-rollback).

## Administration UX · Slice 3B, compatibilitate locală

Punctul de revenire Web/API este `fefb6a673523d2db937c74cacc7560bd9d204a62`. Acesta include verificarea de autorizare RESOLVE și modul `PROBLEM_TRIAGE_READ_ONLY=true`. Slice 3B și checkpointul folosesc LEGACY v24, ledger 1–24.

Web anterior pe API nou citește și salvează prin contractele existente. Proiecțiile suplimentare se cer explicit. Web nou pe API anterior poate lista și actualiza configurații valide prin aceleași endpointuri. Prezintă indisponibilitatea rezumatului de autoritate și a proiecției managerilor/membrilor. Pentru un cont istoric fără locații, API-ul anterior impune regula existentă de cel puțin o locație la editare.

Rolurile, accesul, memberships, management scopes, asocierile, auditul și relațiile inactive persistă în structurile existente. Revenirea codului păstrează efectele administrative deja confirmate, inclusiv revocările. Verificați rezultatele incerte înainte de revenire. Candidatul local păstrează controlul tranzacțional RESOLVE și capabilitățile de citire ale triajului.

## Manager Authority Slice 2 — compatibilitate locală

Checkpointul Slice 1 este `68629ca94f573d1aaf0e4204137573bc1674ec68`. Ambele slice-uri folosesc LEGACY v24, ledger 1–24. Înainte de utilizarea funcțiilor noi, revenirea la checkpoint este o revenire de cod pe aceeași schemă.

După raportări rutate, redirecționări ori atribuiri prin triajul de divizie, păstrați API-ul Slice 2 pentru citirea și autorizarea completă a datelor persistente. Varianta compatibilă folosește `PROBLEM_TRIAGE_READ_ONLY=true`. Aceasta oprește noile rutări și comenzi, păstrând istoricul, atașamentele, granturile de citire și confirmarea operațiunilor deja înregistrate. API-ul Slice 1 nu recunoaște aceste drepturi sau confirmări după revenire. Schema comună nu este suficientă pentru un rollback API complet după folosirea funcției.

Web anterior pe API nou păstrează fluxurile cunoscute. Triajul de divizie și informările sale în Inbox sunt negociate prin capabilitate. Web nou pe API anterior folosește funcțiile Slice 1 confirmate de readiness. Pentru alertele în așteptare, păstrați outboxul și starea livrărilor, cu workerul Slice 2. Tipurile de sursă rutate sunt proprii Slice 2, iar workerul Slice 1 poate anula livrări deja materializate în coada comună deoarece nu recunoaște starea așteptată pentru o problemă rutată. Reconciliați rezultatele incerte înainte de orice schimbare autorizată și păstrați istoricul Request–Task. Candidatul local nu acordă autoritate pentru modificări găzduite.

## Conversation photos · local v22

[Consolidated Development/Test commands, checkpoint, installation order and fallback](DEVTEST-CONSOLIDATED-V22.md).

The local fallback entrypoint `dist/main-conversation-photo-rollback.js` keeps schema v22 and disables new conversation photo writes and cleanup. The existing general attachment and conversation flags control access to previously published photos. Use Web v22 to keep them visible. An older Web can display its compatible text projection. [Compatibility, recovery and release order](TASK-CONVERSATION-PHOTOS-V22.md).

## Unified Task conversation — local Slice B

The known local rollback pair is Web/API from Slice A `9be87bdda24a5b6e9e2b2544bbcf6c0d432b636b` on LEGACY v21. The new Web selects the combined command only after a successful readiness response advertising `taskTimeline=timeline-correction-v1`. An older compatible API selects the existing review and separate history. Older Web continues to use the existing conversation and verification routes against the new API.

For a code rollback, restore the previous Web and API while retaining the database and configuration. Committed messages, official reasons, read receipts, audit and outbox remain on v21. The previous UI can show the message and operational intervention separately. Recovery to Slice B reconstructs their association from the two IDs in the scoped reopen audit. Restarting the code does not enqueue historical notices. A code rollback keeps completed reopenings in effect. The A/B/C release will need its own rollback verified against its eventual schema.

## Conversation-based resolution correction — local Web candidate

The candidate on `codex/task-correction-conversation` changes only Web and documentation from the application base `79c01fb178a66479c2ca0e54821401a21ba9aefc`. The API uses the unchanged authorized `REOPEN` reason/version/idempotency contract. See [local evidence](TASK-RESOLUTION-CORRECTION-CHAT-20261119.md).

1. Before a separately approved Development/Test release, reverify exact source/target, active API and Web SHAs, LEGACY v21, the current configuration and GitHub/Railway triggers, no pending/concurrent changes, recovery policy and Web rollback availability. The previously verified Web snapshot is `1cd850a9-b5a0-41e9-835b-322ac7a2438c` at the application base. Confirm the conversation is enabled and that intended reviewing managers can read it. The new Web cannot correct a Task through this flow without authorized chat access; do not promote automatically to environments with different capabilities.
2. Determine the currently eligible controlled Web release route before approval. This is a behavioral Web change, not a static branding change or an instruction to bypass Update Manager gates. After exact-source, exact-target approval, install Web only; no new API deployment, schema migration, Storage or configuration change is needed. Check the actual Web SHA, unchanged API/readiness, PWA update, login and synthetic Inbox/Task correction, current-cycle selection, competing-manager and denied-access behavior. Verify ordinary close/follow-up, notifications and photos retain their existing behavior; record Product Owner phone/desktop acceptance separately.
3. For a separately approved rollback, restore the verified preceding Web against the unchanged API and PostgreSQL LEGACY v21. The legacy reason field returns; persisted messages, operational history, notification/read state and any successful reopen remain. Web rollback is not reversal of a business decision or database restore. Do not automatically retry an uncertain operation or delete records; recheck the actual Task state and existing idempotency receipt. Existing recovery gates still apply; this change adds no database format or new recovery procedure.

## Task Push Android — Development/Test

Release-ul aprobat `79c01fb178a66479c2ca0e54821401a21ba9aefc` este instalat pe Development/Test și acceptat de Product Owner pentru cele trei tipuri Push Android. Baza este v21.3 `971121565b1d546c59e9eea0352837c4ce8284d7` cu fotografii activate. Schema LEGACY v21 și configurația existentă sunt păstrate. [Dovezi exacte și recuperare](TASK-PUSH-ANDROID-DEVTEST-20261119.md) · [Modelul de livrare](11-generic-web-push.md#task-push-android--developmenttest-2026-11-19)

1. Înainte de aprobarea publicării, confirmă SHA-ul candidatului și identitatea Development/Test, SHA-urile instalate, schema v21, configurația Railway și declanșatoarele GitHub, eligibilitatea rutei de instalare, procedura de recovery aplicabilă și lipsa operațiunilor concurente. Reconfirmă disponibilitatea snapshoturilor de revenire v21.3 API `88c4c4e1-0144-4208-a7bc-6e8edc166ccc` și Web `e0cc1762-7725-4c13-8352-74109654a947` din ultima verificare documentată. Păstrează setările efective pentru conversație, informări, Web Push și fotografii.
2. După aprobarea exactă și verificările operaționale, instalează întâi Web. Verifică actualizarea PWA și activarea noului service worker pe dispozitivele de test. API v21.3 poate funcționa cu acest Web. Un service worker mai vechi poate omite tipurile noi în perioada de actualizare; această limită trebuie acceptată explicit. Înainte de instalarea API, exclude suprapunerea workerului vechi, care poate anula intențiile noi ca payloaduri necunoscute. În execuția din 19 noiembrie s-a aprobat separat oprirea vechiului API, după verificarea cozilor fără operațiuni în procesare sau incerte; replica veche STOPPED a fost confirmată înainte de dispatch, dar fără dovadă de drenare grațioasă. O oprire nu este implicit autorizată pentru alte release-uri. Instalează API din același SHA, în modul `verify`, și confirmă health, autentificarea, cele două SHA-uri și funcționarea Push pentru probleme noi.
3. Creează Taskuri sintetice și folosește conturile autorizate pentru a verifica preluarea, START, conversația închisă și reatribuirea, destinatarii, citit/necitit și accesul refuzat. Verifică pe Android notificările sonore cu PWA deschisă, în fundal și telefonul blocat. Apasă fiecare alertă și confirmă deschiderea Taskului sau conversației și lipsa textului privat în notificarea de sistem. Verifică lipsa sunetului duplicat și permisiunile sistemului.
4. Pentru revenirea aprobată, instalează întâi API v21.3, după procedura existentă de drenare a scrierilor și workerului, apoi Web v21.3. Păstrează schema v21, mesajele, informările, starea de citire, subscripțiile și evidența livrărilor. API-ul precedent respinge payloadurile noilor tipuri. O notificare deja predată providerului poate rămâne afișată. Înainte de o reinstalare, lasă intențiile rămase din versiunea retrasă să își atingă expirarea inițială dacă se dorește eliminarea completă a notificărilor în așteptare. Nu republica outboxul și nu reseta marcajele livrărilor incerte.

Proba de revenire izolată a rulat buildurile exacte în succesiunea v21.3 → candidat → v21.3 → candidat pe aceeași bază PostgreSQL 17.11 LEGACY v21. Cinci livrări noi au fost simulate cu succes. Patru intenții expirate, inclusiv o încercare cu rezultat incert, nu au produs o trimitere ulterioară. Doi destinatari eligibili au primit câte o livrare pentru un mesaj nou după reinstalare. Istoricul, informările, read receipts și ledgerul de migrări au fost păstrate. Toate subscripțiile și răspunsurile providerului au fost sintetice.

Verificarea linkurilor din Chrome a folosit o sesiune autorizată. Dacă sesiunea este expirată, aplicația urmează autentificarea existentă și utilizatorul poate redeschide informarea din Inbox.

Acceptarea tehnică și cea pe telefon se consemnează separat. Pentru execuția Development/Test din 19 noiembrie ambele sunt PASS în scopul celor trei alerte noi; proba fizică exactă pe ecran blocat nu a fost separată. Publicarea, revenirea și intervențiile într-o altă instanță necesită aprobarea release-ului cu ținta exactă.

## Task UX v21.3 — Development/Test Web + API

La checkpoint-ul istoric v21.3, Development/Test rula API și Web la `971121565b1d546c59e9eea0352837c4ce8284d7` cu PostgreSQL LEGACY v21 și verificare la pornire. Baza și ținta de revenire pentru instalarea v21.3 erau v21.2, commit `1a7b855c5d5791f8402608b78b447eca1c134ccc`. Proba izolată de revenire și reinstalare a păstrat informările și starea citit/necitit. Consultă [deploymenturile și rezultatele găzduite](TASK-UX-V21-3-DEVTEST-20261118.md).

1. Pregătește pentru aprobare SHA-ul exact și confirmă identitatea Development/Test, sursele și declanșatoarele GitHub/Railway, ledgerul v21, starea deploymenturilor, configurația în așteptare și dovada actuală de recuperare aplicabilă. Confirmă ruta de instalare eligibilă pentru Web + API și disponibilitatea celor două deploymenturi de revenire. Dacă Update Manager nu acoperă operațiunea, instalează prin ruta Railway numai cu aprobarea explicită a acelei rute.
2. După aprobare, publică exact commitul și instalează API-ul în modul `verify`, cu conversația, notificările de atribuire și restul configurației Development/Test păstrate. Verifică readiness și autentificarea, instalează Web din același SHA și confirmă ambele SHA-uri. Verifică pe date sintetice schimbarea diviziei, ordinea Inbox, acțiunile citite, semnalul audio, pornirea Taskului și marcarea ca citită. Verifică accesul unui manager eligibil și al unui utilizator în afara scopului. Acceptarea vizuală pe telefon rămâne la Product Owner.
3. Pentru revenirea aprobată, folosește Web v21.2 `c9524533-3232-4ba7-83f9-1425bb28ff2a`, apoi API v21.2 `65a83207-42af-47c4-a13b-079d89018126`, după reconfirmarea identității și disponibilității. Schema v21, mesajele, informările, starea de citire și modificările funcționale salvate se păstrează. v21.2 ascunde informările de tip **Lucrul a început**.

### Reactivarea fotografiilor în Development/Test

Fotografiile au fost reactivate în Development/Test prin `ATTACHMENTS_ENABLED=true` în comanda de pornire API. Deploymentul `88c4c4e1-0144-4208-a7bc-6e8edc166ccc` verifică schema LEGACY v21. Probele găzduite au confirmat încărcarea și vizualizarea unei sesizări și a fotografiilor de progres și rezolvare. Cele 17 obiecte de test preexistente sunt prezente. [Verificările operațiunii](TASK-UX-V21-3-DEVTEST-20261118.md#attachment-activation--developmenttest-2026-11-18)

Pentru o revenire aprobată, restaurează comanda de pornire salvată cu `ATTACHMENTS_ENABLED=false`, apoi instalează același SHA v21.3 numai pe API-ul Development/Test. Confirmă readiness și afișarea stării de indisponibilitate. Snapshotul anterior este `56395d18-6234-4402-97b3-53ebe67da900`. Fotografiile finale și metadatele se păstrează. Fișierele brute curățate automat din carantină necesită o copie separată pentru recuperare. [Compatibilitate S3 în Supabase Storage](https://supabase.com/docs/guides/storage/s3/compatibility)

## Task UX v21.2 — candidat Web + API pentru Development/Test

Baza Web este `f334d04e765c959ee55829bb36eb8d8a647095c6`. API-ul de referință este v21 la `18c7989aa0ea7b401a2a796eae994f62f35327e5`. Candidatul folosește PostgreSQL LEGACY v21 și aceleași tabele. Aprobarea pentru v21 sau v21.1 nu autorizează publicarea candidatului v21.2.

1. Înainte de aprobarea instalării, confirmă din furnizori identitatea Development/Test, starea API/Web și ledgerul v21, SHA-ul candidatului, sursele și declanșatoarele, configurația Railway în așteptare, disponibilitatea ambelor deploymenturi de revenire și dovada de recuperare aplicabilă. Verifică eligibilitatea actuală a Update Manager pentru pachetul combinat. Dacă ruta nu este eligibilă, ruta Railway pentru exact acel commit cere aprobarea ei explicită.
2. După aprobare, publică exact candidatul. Instalează întâi API cu schema în modul `verify` și cu setările existente pentru Inbox și conversație. Web v21.1 poate rula cu acest API. Verifică readiness, autentificarea și fluxurile vechi, apoi instalează Web din același commit. Verifică afișarea pe telefon și desktop, atribuirea, preluarea și mesajele după finalizare cu date sintetice. Confirmă cererile și aprobările, numărarea fotografiilor și sortarea. Înregistrează acceptarea Product Owner separat.
3. Pentru revenirea aprobată, reinstalează Web v21.1, apoi API-ul v21 de referință după reconfirmarea lor. Păstrează schema v21, mesajele, informările și starea de citire. Vechea interfață nu solicită informările de tip preluare. Salvările funcționale deja efectuate rămân în baza de date.

**Fotografii STAFF în Development/Test.** Verificarea credențialelor existente și pașii actualizați sunt în [procedura separată de reactivare](#reactivarea-fotografiilor-în-developmenttest).

## Task UX v21.1 — Dev/Test Web-only

The Web candidate is based on `18c7989aa0ea7b401a2a796eae994f62f35327e5`. It uses the v21 API and changes the timing of the existing authorized division update by saving on selection. The diff is limited to Web and documentation, with the same API request and persistence contract.

1. Confirm the reviewed source SHA, Development/Test project/environment and Web service, v21 API readiness, both GitHub triggers, an empty Railway staged patch and no in-flight deployment. Verify that Web deployment `09a5b54c-4c94-4b09-b5b1-e33dd08d8642` still provides the exact v21 rollback. Retain the verified pre-migration archive and restore evidence. Confirm a verified checkpoint with current LEGACY v21 coverage and record the recovery scope for this behavioral release. The earlier Storage exception applies to the v21 migration only.
2. Obtain explicit approval for publishing the candidate and installing only Web. The static-asset Update Manager eligibility exceptions do not cover these behavior changes. Use the controlled native Railway path pinned to the approved commit, keeping the API deployment and its LEGACY v21 schema in service.
3. Confirm the actual Web SHA, unchanged API deployment, readiness and authenticated Inbox → Task on desktop and phone. Check division save with a designated synthetic Task, photo count availability, history and sorting. Record Product Owner acceptance separately.
4. An authorized rollback restores the preceding v21 Web against the same API and PostgreSQL schema. Task, division and conversation data written through the API are retained. Compare both service identities and verify the restored UI afterward.

## Task conversation — Dev/Test v20 to v21

The candidate changes Web and API and appends v21. The existing Dev/Test Web-only exceptions and the exact Commercial API recovery operation do not cover this release. Record the exact candidate, source and active service identities, trigger settings, migration eligibility and rollback artifacts before requesting the single release confirmation. See [Development/Test target binding and prior migration policy](DEVTEST-V19-RELEASE.md#combined-slice-35--v20-release-preparation--local-only-2026-10-19).

1. Verify the isolated Development/Test target, LEGACY ledger 1–20, PostgreSQL major version, provider roles, API/Web configuration, current health, writer admission and pending deployment work. Require a fresh protected checkpoint and an isolated restore. Account for attachment bytes and DB references under the [backup procedure](BACKUP-RESTORE.md#approved-windows-developmenttest-database-backup). A historical dump or catalog listing only cannot pass the restore gate.
2. After explicit approval and verified exclusion of writers, run the one-shot `migrate-devtest-v21.js --execute-devtest-v21 --writers-excluded --ca-file <approved-public-ca-path>`. The tool verifies the fixed Railway and database identity, PostgreSQL 17, pinned CA and LEGACY v20. The prepared Pre-Deploy wrapper has a five-minute timeout and verifies a v21 success receipt. Acknowledging exclusion in the command is an operator assertion. Reconcile an unknown outcome with a read-only ledger/table check before any further action.
3. Verify v21 and confirm 1–20 and the provenance receipt are retained. Start the v21 API in normal/verify mode and validate existing Web against it, then install the approved Web and enable conversation under the same explicitly approved release scope. Confirm authenticated Task paths, authorized sending, recipient and read-state behavior, unauthorized STAFF denial, reassignments, closed Tasks, photos, approvals and UI behavior on desktop and phone. Record real provider evidence and obtain Product Owner acceptance separately.
4. Before migration commit, a verified v20 database can use the previous API. After v21 commits, the recovery artifact is the verified v21 API with `TASK_CONVERSATION_ENABLED=false` and the previous Web. The stored messages and notices remain persistent. An old v20 binary fails v21 startup. A database restore is an independent recovery operation with potential loss of all writes since its checkpoint and requires separate authorization.

## BEGIN correction — local candidate, 2026-11-15

The focused `codex/fix-begin-phase-safe-logs` candidate based on `b11f5ff60486771beafc87734e4f55bef94d020d` removes false uncertainty only before the transaction callback begins and adds safe diagnostics. See [behavior, isolated PostgreSQL evidence and rollback](DATABASE-PRE-SQL-RECOVERY-20261027.md#begin-phase-correction--local-only-2026-11-15). It remains v20-compatible without schema/config/API/auth changes. Local rollback is a reviewed history-preserving revert; no DB rollback is required and the old false-drain risk returns. Never clear genuine unresolved operations as rollback cleanup. No push/deployment/restart or hosted validation is authorized by the local result; Development/Test must be validated first under separate exact-target approval.

## PostgreSQL connection recovery — DevTest API released, 2026-10-27

See [pre-SQL recovery policy, verification limits and rollback](DATABASE-PRE-SQL-RECOVERY-20261027.md). The local correction retries only acquisition before application SQL submission; unresolved outcomes and controlled drain remain closed. Published API-only to Development/Test at 18818b663c69b187ca6bb013e3864070c2f9423a; see [release and rollback evidence](EAUTHPROTOCOL-DEVTEST-API-RELEASE-20261027.md). Web and other instances are unchanged. Real isolated PostgreSQL integration and POSIX process-signal verification passed (eight distinct cases); see the linked evidence and remaining limitations. No migration/configuration change or automatic replay is authorized. Dated hosted snapshots below are historical evidence, not current deployment verification.

## Current v20 release and recovery boundary — 2026-10-20

Slice 3–5 are deployed to Development/Test at `eec13557b18b2f0b055099a633d81e29453c4cf9`, LEGACY v20: **deployed, partial acceptance**, not fully accepted. The one-shot migration and scoped integrity/RLS/ACL checks passed; API normal/verify and direct/proxied readiness passed. Temporary migration Pre-Deploy command/timeout were removed. Authenticated Slice 3–5 workflows, retry/concurrency, revoked-access/changed-cycle acceptance remain NOT EXECUTED / BLOCKED, not PASS; Product Owner deferred these checks to continue separately scoped development. Earlier BLOCK/fulfillment/revoked-access acceptance remains incomplete. See the [canonical release evidence and deferred tests](DEVTEST-V19-RELEASE.md#deployed-v20-state-and-development-handoff--2026-10-20).

Keep API/Web Edge Rules active and autodeploy disabled. Keep Push delivery and attachment API/processing/cleanup disabled. No general reopening, worker enablement, promotion, reset or rollback is authorized by this documentation handoff. Recovery after v20 commit requires approved v20-compatible maintenance/verify code or an authorized forward fix; v19/v18 binaries reject the ledger and are not rollback options. Never rerun a migration, edit the ledger, downgrade/drop history or replay an UNKNOWN operation automatically. Do not restore a migration-bearing deployment snapshot. Any separately authorized Edge rollback must first keep/re-establish v20 maintenance and must not expose a normal API to general traffic. A source rollback is not a database rollback.

## Current Development/Test disposable-data exception

Product Owner accepts loss of Development/Test test data and waived full v18/Vault recovery for this release. This does not authorize deletion/reconstruction, certify a current backup or weaken Client Production recovery requirements. Existing artifacts remain protected. Any recovery operation requires separate exact-target authorization and current evidence; preserve restricted ingress and operation UUIDs. Client Production and Commercial remain unchanged and outside scope. Older candidate/recovery gates below are dated history, not an instruction to repeat completed migrations.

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

### Local Slice 2B.2B browser compatibility and recovery gate

The Web candidate and minimal readiness extension are local only, based on `479c202bb564901f0c4103d78215b91636db5d1d`. Compatible readiness advertises `reassign-v19-uuid-v1` and `reassignment-terminal-v1`; old/missing identifiers block new Web intentions. A previously successful check cannot certify the next replica: keep the versioned route/UUID/authorization fences. Old cached Web needs operator-controlled acceptance/exclusion; no new bundle can remotely coordinate an already running old sessionStorage implementation. Keep old-writer exclusion and old-client controls as separate GO requirements.

New tabs share a transactional IndexedDB Task reservation and every unresolved UUID. Imported conflicts remain fenced; unknown/unauthorized outcomes remain recoverable. Canonical current Task reads precede releasing terminal operations. Do not clear IndexedDB/sessionStorage, change endpoint/origin to evade a fence, or blindly resubmit after timeout. Original actor/context may be needed after logout or access revocation; do not manually delete an inaccessible reservation as release cleanup. PWA activation is user-requested and never automatically reloads tabs; unresolved operations or unavailable storage defer activation. Caddy shell/worker/manifest revalidation does not invalidate previously cached clients or replace readiness checks.

Hosted release remains BLOCKED by replica exclusion/restart/rollback controls, current consistent v18 backup and isolated provider-compatible restore, Object Storage scope, immutable final v19 recovery artifacts and real hosted browser/PWA acceptance. No provider controls or live recovery operations are implemented by this slice. Rollback must preserve v19 compatibility and browser recovery identities; a source rollback or a cache refresh is not a database rollback.

### Local Slice 2B.2A startup and drain gate

The API-only local candidate based on `d743d138e0f7aadc95ca78d017847430477928d9` introduces strict maintenance boot and schema startup choice. Normal startup defaults to verification, not migration. It refuses v18/pristine/incompatible databases without an explicit `API_SCHEMA_POLICY=apply` choice. Default verification on v19 and explicit application on disposable v18 are tested independently. This is an intentional rollout prerequisite, not authorization to change a hosted variable or start the candidate against a live database. Existing deployed v18 behavior is unchanged.

A future release still requires exact target binding, old-writer exclusion, fresh consistent v18 checkpoint, provider-compatible isolated restore, object recovery scope and immutable final guarded v19 artifacts. Only separately authorized application may migrate. After migration, ordinary startup should verify. Maintenance liveness and old `/health` success are not GO signals; require `/health/ready`, actual deployed artifact identity and the separate cross-replica/database exclusion evidence.

The main entrypoint coordinates process-local admission, accepted handlers, database work and Push/attachment cycles. Drain must report COMPLETE before database resources close. Timeout/unresolved outcomes report INCOMPLETE, preserve work and do not authorize forceful cleanup, rollback or restart. A disconnected pre-handler request can conservatively require investigation. A timed-out drain never proves all operations rolled back. External Push outcome uncertainty must not be turned into an automatic retry; the process holds its delivery lease and closes its gate, but cannot stop another replica/restart from recovering that lease. Keep delivery disabled until a separate outcome decision.

No provider stop/restart/rollback policy, external write fence, global maintenance service or PWA coordination is implemented here. A future Railway rollback can restore old image variables; process-local flags are not an independent deployment fence. Old v18-only binaries still cannot be used against v19. No schema downgrade, queue replay, Storage deletion or hosted restore is authorized. Local tests explicitly set `API_SCHEMA_POLICY=apply` only for generated disposable migration fixtures, never as an implicit production fallback.

### Slice 2A v19 local candidate and future release gate

Slice 2A is local only, based on `31607dff90a060b0f830e8830bc2c002a480f8fe`. No hosted migration/deployment is authorized. The original Slice 2A/2B.1 startup automatically applied v19; the later local Slice 2B.2A candidate above defaults to verification and requires explicit migration choice. Absence of a justification scheduler is not a structural migration policy. A push can trigger deployment: first require exact target, fresh backup, isolated restore, compatible recovery artifact and explicit migration/release authorization. Coordinate updated Web/API: older Web ordinary reassignment without `operationId` receives 409 and requires refresh. Justification/notification orchestration has no entrypoint and remains inactive.

Old Slice 1 API `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4` rejects ledger v19 via strict initialization/v18 guards; it is not a rollback artifact for a migrated database. Never delete 19, change provenance, drop objects or overwrite live data with an old checkpoint to force startup. Retain existing BLOCK security hardening in recovery source.

The candidate v19-capable build supplies the non-destructive recovery basis: it understands the ledger, preserves assignment/deadline invariants and durable reassignment, and exposes no justification/notification workflow. The local synthetic restore helper starts the built API on a restored clone with isolated environment/cwd, loopback HTTP and Push/attachment workers disabled, verifies PostgreSQL health and unchanged data fingerprints. This proves tested-build compatibility, not custody of an immutable approved artifact or real Development/Test restoration. Before hosted migration, retain the exact reviewed v19-compatible artifact, source/configuration manifest and hashes outside Git; repeat restore/startup checks on a target-compatible clone. Any recovery deployment/cutover requires explicit exact-target authorization. See [backup gate](BACKUP-RESTORE.md#slice-2a-v19-recovery-gate--local-evidence).

### Reconciliation extension: hosted release BLOCKED

Local reconciliation/UX tests do not complete the rollout gate. Current compatibility:

| Web / API / schema | Behavior | Staged release |
|---|---|---|
| Old / old / v18 | Existing behavior, no durable reassignment UUID deduplication | Existing baseline only |
| Old / new / v19 | Reads/lifecycle remain; ordinary reassignment without ID returns 409 without writes | Workflow unavailable until approved client refresh mitigation |
| Slice 2A Web / old / v18 | Historical Zod request validation accepts but strips operationId; reconciliation endpoint is absent | Unsafe; do not send idempotency-assumed writes |
| Guarded Slice 2B.1 Web / old / v18 | New literal reassignment route returns 404 without mutation; reconciliation is absent; Web preserves UNKNOWN without fallback | Safe refusal of reassignment, not functional availability or hosted readiness |
| New / new / v19 | Durable terminal fencing, authorized recovery, canonical refresh; local tests PASS | Hosted gate still BLOCKED |
| New / new / failed migration | Ordinary startup fails before service availability; normal transactional v19 failure rolls back to intact v18 | Preserve diagnostics and obtain recovery decision |

The old API's rejection of v19 occurs at startup; already-running old replicas have no new per-write protocol fence. No test proves they cannot write after another process migrates the database. Old Web/PWA cannot bypass the new API's operation-ID requirement, but can lose ordinary reassignment availability. Forced refresh, cached service-worker behavior and in-flight old v18 operations have no completed target-specific handling proof.

Candidate strategy only: separately approve a coordinated maintenance window, prevent all relevant writers/new requests, drain and account for in-flight old operations, stop old API writers before migration, verify exact new API/recovery artifact and new Web/cache behavior, then reopen only the approved combination. Do not infer completion from a runbook or healthy HTTP response. Slice 2B.1 implements a local versioned reassignment route guard, not deployment coordination or a global write fence. Retain fresh backup/restore and immutable v19 recovery requirements above. No automatic old-binary rollback after committed v19.

The guarded Web calls only `/api/v1/requests/tasks/:taskId/reassign-v19`; never restore a fallback to the historical `/reassign` route, even for compatibility. An old server must refuse rather than strip operation identity and execute. This local guard does not update cached Slice 2A/older bundles, force PWA updates, stop old replicas, resolve uncertain pre-v19 operations, disable existing delivery workers or prevent automatic startup migration. Hosted release remains BLOCKED. Any final recovery artifact must include the approved guard, and its exact Web/API combination must be validated before reopening writes.

### General shared-code rollback

**CODE ROLLBACK != DATABASE SCHEMA DOWNGRADE.** A code revert does not reverse startup SQL or data writes. Schema v16 includes persistent relationships and constraints; old code may not preserve newer canonical columns.

Before rollback: stop uncontrolled writes if required by the incident plan, identify exact faulty SHA, inspect affected migrations/data compatibility, preserve backup evidence and obtain target-specific authorization. Create a rollback branch from the current shared checkpoint and use `git revert <approved-faulty-SHA>` after reviewing the inverse diff. Test it, review it and promote the new rollback commit through the normal flow.

Do not recommend `git reset --hard`, force push or force-with-lease as routine rollback of shared branches. Do not “fix” migration compatibility by deleting ledger rows, dropping columns, or restoring a dump over live data. A database recovery requires the separate [restore runbook](BACKUP-RESTORE.md), a fresh isolated target and a reviewed cutover plan. Never roll back to weaker authorization without explicitly assessing access exposure.

## Slice 3 first Administrator rollback

The [Slice 3 CLI](SLICE-3-FIRST-ADMINISTRATOR.md) is **IMPLEMENTED / DEVELOPMENT/TEST PASS**. The Product Owner verified API deployment and ordinary startup at `5862d7dec85d6e678f9ba37aaf450f7e9f935636`; Development/Test remained LEGACY v17 with no migration, bootstrap, new Administrator or bootstrap audit and unchanged representative business-data counts. The CLI was not executed there: LEGACY Development/Test is intentionally not a valid bootstrap target. See the [dated acceptance](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out). Successful CLEAN execution remains disposable PostgreSQL 17.6 / PGlite test evidence only.

The retained pre-v17 Development/Test checkpoint at `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222\` remains **VERIFIED READABLE / RESTORE-TESTED**, with archive SHA-256 `B1B89F5DF11780E9C6A941357E8E94651AC982F17AFCB271403F1DEB07EB79FF`. Archive, manifest and ACLs were not changed or reverified during this close-out; no new backup is required for documentation-only edits. Its contents predate v17, so a code rollback is not permission to restore it over the live database. Later promotions, rollback and real CLEAN bootstrap require separate target-specific review; bootstrap additionally requires exclusive provisioning without ordinary writers/startup.

On an authorized CLEAN target, failure before commit rolls back the user and audit together. An uncertain commit acknowledgement or interrupted command requires read-only verification of the exact target, receipt, account and technical audit; do not retry automatically or retrieve credential hashes. After successful commit, code rollback must retain both records. Incorrect account details or lost access require separately reviewed account management/recovery, not DELETE, credential overwrite by bootstrap, database reset or automatic reprovisioning. Preserve the v17 ledger and CLEAN receipt; the pre-Slice-2 compatibility restriction below still applies.

## Slice 6A.2 candidate managed compatibility boundary

The [candidate implementation](MANAGED-SUPABASE-CLEAN.md) was committed and promoted as application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`. Product Owner supplied independent [Development/Test acceptance](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out) is PASS: API SUCCESS with the provider selector absent, LEGACY v17 startup, Web SKIPPED/unchanged and no database regression, migration, bootstrap or representative data change. This does not certify real managed CLEAN. Later API promotions still require current deployment-trigger review and explicit authorization. Existing LEGACY instances keep the provider selector absent; do not activate managed mode as a conversion or a workaround for a failed check.

Managed initialization failure rolls back app objects/defaults, receipt and ledger in the existing transaction, leaving provider state untouched. An uncertain result requires read-only exact-target verification. After successful managed initialization, retain source/configuration that understand the profile, dedicated role and immutable receipt; older standalone-only source is not a safe automatic rollback. Never delete provenance, rewrite provider ACLs or run historical seeds to obtain startup. Backup/restore must preserve or explicitly review application owner mapping; a code rollback is not a database or Storage rollback. Real new-project read-only fingerprint and separate role-provisioning gates remain pending.

## Slice 2 initialization and v17 rollback

**Historical emergency rollback, 2026-09-10:** the [runtime failure and rollback](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback) records API `initialization_metadata_schema_invalid` and Product Owner verification of v16 with no committed v17 row. The authorized response restored pre-Slice-2 application content through a normal revert while preserving the pre-v17 recovery checkpoint. The Product Owner subsequently verified rollback recovery. The [compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) records the reproduced default-grant cause and corrected implementation; the failed attempt and recovery remain historical evidence.

**Corrected second promotion, 2026-09-10 — DEVELOPMENT/TEST PASS:** the Product Owner verified application `9735757244aa9aa32faab0f6330cac08f6401785` at LEGACY schema v17, exactly one v17 row, unchanged v1–v16 history and owner-only metadata ACLs. Representative data counts remained unchanged, with no reported data loss. See the [close-out](INSTANCE-REGISTRY.md#developmenttest-slice-2-close-out). The retained pre-v17 backup remains VERIFIED READABLE / RESTORE-TESTED; its contents predate this successful migration. No database restore, metadata edit, manual migration or CLEAN initialization is authorized by this document.

**Historical pre-promotion state, 2026-09-09:** Slice 2 was implemented/tested only on disposable databases. Reversing its reviewed branch changes is a code-only operation with no live schema rollback required. After a commit, use a reviewed history-preserving revert if needed; do not reset shared history or discard unrelated work.

**Future promotion or rollback:** Development/Test now retains committed additive v17 metadata from normal LEGACY startup. Verify the exact target, backup, origin, ledger, compatibility and automatic-deployment impact before any later authorized promotion. A code rollback leaves v17 and its receipt in place; validate an older release against an isolated restored copy before considering it compatible. Prefer a reviewed forward fix when compatibility is uncertain. Do not remove v17, alter its receipt, delete ledger rows or invent a down migration as routine rollback.

**Slice A/B v18 boundary — Development/Test accepted 2026-10-03:** v18 adds Task predecessor and operational-event persistence; Slice B writes a BLOCKED clarification together with its Task/Request/audit/outbox chain. Separately authorized promotion appended v18 to Development/Test, retaining v17 provenance; see the [release evidence](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out). Client Production and Commercial are not verified or authorized here. A code rollback leaves v18 objects, rows and ledger entry in place; it is not a schema downgrade. Do not delete Task lineage/events, drop v18 constraints or edit the ledger as a rollback shortcut. Validate older code only against an isolated restored copy before considering compatibility.

The protected [pre-v18 checkpoint](BACKUP-RESTORE.md#developmenttest-pre-v18-database-only-checkpoint) is restore-tested v17 **database-only** recovery evidence, not a current-v18 backup or permission to overwrite live data. Returning to that database checkpoint would exclude later writes, including v18 operational events, and would not restore Object Storage binaries. Any live cutover/restore requires new exact-target authorization, impact inspection and a reviewed recovery plan. Prefer a reviewed forward fix or history-preserving code revert after compatibility review; never reset shared history.

**Clean-origin databases:** never start pre-Slice-2 code against them. That code does not understand baseline coverage and can try to execute historical migrations/seeds. Preserve origin and actual migration history when selecting recovery code. Missing/malformed provenance is a stop condition, not permission to run legacy initialization.

**Disposable clean-target recovery:** a failure before commit rolls back baseline DDL, security/default privileges, receipt and v17 as one unit. An uncertain commit acknowledgement requires exact-target/receipt verification with the same approved initialization ID before a reviewed retry. A verified identical completed zero-data initialization may be a no-op; initialized/onboarded data is never adopted or cleaned. If reprovisioning is required, preserve diagnostic evidence and use a separately approved new isolated database/directory. No automatic reset/reprovision mechanism is supplied by Slice 2. Never target existing customer databases or Storage; once onboarding creates valued data, use the normal reviewed backup/recovery process.

## Restored environments and external effects

Keep Web/API traffic, attachment processing, cleanup and Push delivery disabled/disconnected while validating a recovered database. Restored pending outbox rows, subscriptions and sessions can replay effects or resurrect stale access. Do not reuse live object credentials or enable workers until the recovery/security owner approves the target, session invalidation, job handling and object consistency plan.

## Ant Design release close-out — 2026-09-22

The accepted Development/Test Web/API release is `f1b5e01b7ae65628f23e2679a041120809e9b73b` / `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` at schema v17. Client Production and Report & Track Commercial were accepted separately at the SHAs recorded in [INSTANCE-REGISTRY.md](INSTANCE-REGISTRY.md). These are service-specific deployed identities, not the SHA of a future documentation commit. Any later rollback remains a reviewed history-preserving forward revert; a code rollback is not a database or Storage rollback.
