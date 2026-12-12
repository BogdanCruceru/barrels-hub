# Report & Track Commercial Clean

## Utilizarea asistentului AI

Asistentul a fost activat pe inventarul Commercial Clean verificat la 12 decembrie 2026. La introducerea datelor reale ale unui client, ține generarea oprită pentru acele date până la consemnarea autorității de prelucrare, a agregărilor permise, DPA, garanțiilor pentru transferul Global, retenției și informării utilizatorilor. [Release și politica AI](AI-ASSISTANT-COMMERCIAL-20261212.md)

**TEST → ACCEPTANCE → CLEANUP → CLEAN STATE VERIFIED.**

Commercial deservește prezentarea și configurarea ghidată pentru viitori clienți. Pregătește instanța fără clienți activi sau date operaționale reale înainte de aplicarea procedurii proporționale. O organizație demonstrativă persistentă, accesul self-service al prospectului și copierea datelor Client Production necesită o decizie separată. Un client nou primește o instanță separată, cu deploy, PostgreSQL, Storage, credențiale și domeniu proprii. [Registrul instanțelor](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines)

## Politică permanentă

- Autorizează și identifică exact testele și ținta. Creează strict datele QA necesare și inventariază identitățile, relațiile, cererile, Taskurile, Informările, atașamentele, Storage, Inbox, Push și sesiunile dependente. Separă datele QA curente, datele istorice și configurația permanentă.
- Finalizează acceptarea fizică înainte de curățarea fixture-urilor necesare dispozitivelor. Obține apoi autoritatea specifică, confirmă checkpointul recuperabil și revizuiește dependențele și retenția auditului. Simulează efectul și verifică exact identificatorii și numărul rândurilor. Reconciliază tranzacția PostgreSQL și ștergerile aprobate din Storage. O abatere de inventar oprește operațiunea dependentă.
- Păstrează administratorul permanent, configurarea, schema și ledgerul, backupurile, protecțiile și auditul obligatoriu. Exclude ștergerile globale, resetările improvizate și dezactivarea triggerelor sau a RLS. Confirmă zero date QA active în fluxurile operaționale și consemnează separat istoricul păstrat și orice excepție aprobată. [Controale de release](RELEASE-ROLLBACK.md#ux-v26-release-fără-migrare)

## Statutul UX v26

**COMMERCIAL PHYSICAL ACCEPTANCE: 14/14 PASS. COMMERCIAL UX v26 QA CLEANUP: PASS. COMMERCIAL OPERATIONAL CLEAN STATE: VERIFIED.**

Checkpointul pre-cleanup a restaurat 68/68 seturi de date și 6/6 obiecte. Simularea și tranzacția autorizată au identificat **80** de rânduri UX v26 eliminate, cu verificarea dependențelor și a auditului. Cele două obiecte asociate au fost reconciliate separat. Administratorul permanent, configurația, schema LEGACY v24, ledgerul 1–24 și auditul au fost păstrate. [Dovada recovery](BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points)

### Excepția istorică QA_FOTO_180805

**HISTORICAL QA EXCEPTION: ACCEPTED. FULL PHYSICAL QA PURGE: NOT PERFORMED.**

Product Owner și Instructor au acceptat istoricul inactiv. Nu există fluxuri operaționale QA active. Lotul păstrat include:

| Grup | Reziduu verificat |
| --- | --- |
| Conturi și structură | 2 conturi inactive, 1 locație, 1 divizie, 1 asociere, 1 membership și 2 management scopes, toate inactive |
| Lanț operațional | 1 Request, 1 Task, 1 ciclu de atribuire, 1 mesaj de conversație Task, 5 notificări manageriale și 14 evenimente outbox istorice |
| Fișiere și audit | 3 atașamente și 4 obiecte Storage referențiate, inclusiv fotografia publicată și thumbnailul. Auditul preexistent a rămas păstrat și dezactivările au produs propriile înregistrări. |
| Fluxuri QA curățate | 0 Informări ale lotului UX v26, 0 sesiuni QA rămase, 0 abonamente sau livrări QA eligibile în așteptare și 0 obiecte orfane |

Protecția `guard_conversation_photo_link` a păstrat legătura imutabilă a fotografiei publicate. Păstrarea ei și a auditului este intenționată. Inventarul pe identificatori rămâne în evidența privată a operațiunii. [Implementarea protecției](https://github.com/BogdanCruceru/barrels-hub/blob/ac182a3ddf51ae191ec8caf76da4b6d0f455be99/apps/api/src/database/schema-v22.ts#L17)

**Commercial Provisioning & Demo Reset** este o dezvoltare separată pentru o instanță demonstrativă nouă, cu onboarding ghidat și date inițiale curate. Excepția acceptată nu blochează UX v26. Orice reprovisionare, eliminare a istoricului sau resetare viitoare cere analiză și autorizare proprie.
