# Barrels Hub Client Production — UX v24

## Instalarea Web din 6 decembrie 2026

**SUCCESS — NAV-01–NAV-08.** Railway a confirmat replica Web la 18:41:08 Europe/Bucharest. Product Owner a confirmat **20/20 PASS fizic**, Android 10/10 și iPhone 10/10, cu respectarea regulii 14.

| Element | Identitate verificată |
| --- | --- |
| Instanță | Barrels Hub Client Production / OWNERS, `hub.foodstation.ro` |
| Proiect și mediu Railway | `barrels-hub-owners` · `a8c01a79-56d9-4e44-a50b-b9f5d406b381` · `864f7470-3b98-467a-9f60-e0042c87df99` |
| Serviciu Web | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` |
| Web anterior | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` · deployment `e210f16f-1382-49b2-8c06-2a5d342fdf12` |
| Web activ | `2044e92bda39110290e698e739ba7456a09f2ed9` · deployment `7076b7bb-9055-41fa-9ac9-81f5c3db5ac9` |
| Imagine Web activă | `sha256:80d60312f748ed9592d7321011fbbdd172688914683c1df207a3e1c1109728cb` |
| API activ | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` · serviciu `c0e77764-8416-4994-8c87-d42384cc60f8` · deployment `a6419a97-382d-43da-a4ce-a1b6629eb39b` |
| PostgreSQL | Supabase `hvpvodjhmmqklrgshwsw` **LEGACY v23**, ledger 1–23 verificat înainte și după prin SELECT de metadate |
| Branch publicat | `release/client-ux-v24`, push normal și SHA remote confirmat |
| Sursa configurată Railway | `client/approval-safety-20261030` pe ambele servicii, zero trigger-e, watch paths goale |

## Promovare, review și testare

Pachetul sursă Development/Test a fost acceptat la `bb54fa3e027689334461573e301315cb9e7aa626`, Web deployment `639b27a3-68e7-4703-aab0-eab52b998ca0`. Product Owner confirmă 44/44 probe fizice, cu Android 22/22 și iPhone 22/22. Commercial a fost acceptat la `d34b25bf6e8a49a85b6e3dda02e07db03b41fa72`, Web deployment `a4b718ef-38d3-45a1-81ff-4da9e76c3a29`, cu Android 8/8 și iPhone 8/8. Product Owner a acceptat limitele Commercial pentru cazurile fără date eligibile. Totalul fizic reutilizat este 60/60. Rezultatele Commercial includ 230/230 teste, 10 probe Chromium și predarea automată PWA. Dovezile pentru citire, intervenție și închidere provin din celelalte instanțe și din laborator, în limitele permise acolo.

Am portat patchul Git dintre `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9` și `bb54fa3e027689334461573e301315cb9e7aa626` peste baseline-ul Client real `13c524828814c96efcdf08d3a1524c6ccb2b9e6b`. Rezultatul are **45 de fișiere în `apps/web/src`**, iar ambele diferențe au același `git patch-id --stable` pentru diff-uri fără context, `91fc02b16d0c394369bd4e1c0ee065d51cd35817`. În cele 45 de căi, singura diferență rezultată față de Web Development/Test este marginea de 4 px a cardului de conversații din baseline-ul Client. Au rămas intacte activele Barrels Hub, rutarea `/api/v1` prin originea Client, sesiunile regenerabile, proxy-ul, Dockerfile-ul și Caddyfile-ul. Codul API, contractele, dependențele, migrațiile, permisiunile și configurația backend au rămas la baseline.

Arborele testat și publicat este `67ec3c395c80d69fed3f3eeb49cf058683234b35`. Au trecut **357/357** teste în 12 suite Web focalizate, inclusiv 160 pentru Detalii task, **9 probe Chromium** izolate, verificarea TypeScript și buildul Vite/PWA pentru `barrel-hub`, `/api/v1` și sesiuni regenerabile active. Chromium a verificat Staff la 320 px și Manager la 1366 px, Inbox cu 0, 1 și 3 acțiuni și necitite, întoarcerea contextuală și logo-ul. O probă separată a verificat reînnoirea sesiunii sintetice prin API-ul same-origin. Verificarea diff-ului și scanarea liniilor publicate nu au detectat date sensibile. Laboratorul a folosit doar trafic loopback și date sintetice.

GitHub a confirmat SHA-ul exact pe branch-ul dedicat și zero rulări Actions asociate push-ului. Workflow-ul disponibil pe main este manual și destinat Development/Test. Traseul nativ Client folosește dovezile locale legate de arborele publicat. Verificarea Railway după push a confirmat că publicarea nu a declanșat un deployment. A fost apoi solicitată o singură instalare Web, fixată la SHA.

## Verificare găzduită sub regula 14

S-au verificat HTTP 200 pentru HTML, `index-8c0K4IOK.js`, `index-CtaGj5xj.css`, `sw.js` și manifestul. CSS-ul, manifestul și logo-ul `/barrels-logo-white.png` corespund buildului local. Workerul referă markerul `82433218-8979-4d01-b598-a29fd2ab9674` și resursele versionate. Bundle-ul utilizează API-ul same-origin. Readiness direct și prin proxy raportează aceleași protocoale v23, cu readiness și liveness HTTP 200. Datele de configurare, snapshotul manifestului și amprenta variabilelor Web coincid cu preflight-ul. Configurația API și deploymentul său au rămas la baseline. Logurile Web de build și start și consola browserului nu au arătat erori în probe.

Probele autentificate au rămas la navigare, pagini de listă, căutare/filtre și observarea controalelor. Înainte de utilizare s-au verificat rutele Home, Inbox, Workload și lista Informări, inclusiv contoarele și verificarea read-only a stării unei subscrieri Push existente. Formularele de constatare sau upload, deschiderea elementelor necitite, fișierele și acțiunile de confirmare nu fac parte din verificarea live. Zero date QA create, zero scrieri operaționale de test. S-a utilizat sesiunea existentă cu un rol care afișează Workload. Browserul a rămas autentificat la actualizarea aplicației.

| Flux | Dovadă Client |
| --- | --- |
| NAV-01 Înapoi | **PASS HOSTED READ-ONLY** din Workload și din lista Informări. Fluxul Informări → Înapoi a păstrat `/inbox?read=READ` și „Citite · Toate”. Din interiorul conversației **NOT TESTED LIVE — RULE 14**. |
| NAV-02 navigare | **PASS HOSTED READ-ONLY** pentru cele șase destinații cu iconițe și Workload. Staff și dimensiunile mobil/desktop **PASS LOCAL**. |
| NAV-03 logo → Acasă | **PASS HOSTED READ-ONLY** din lista Informări cu Enter și logo-ul Barrels Pub. Tranziția în același document și din conversație a trecut în laborator. |
| NAV-04 intervenție suplimentară | **PASS LOCAL** și **REUSED EVIDENCE** pentru paritate Inbox / Detalii task, ciornă și rezultat incert. **NOT TESTED LIVE — RULE 14**. |
| NAV-05 contoare | **PASS HOSTED READ-ONLY** pentru afișare. Sincronizarea după citire are **PASS LOCAL / REUSED EVIDENCE** și **NOT TESTED LIVE — RULE 14**. |
| NAV-06 confirmarea închiderii | **PASS LOCAL / REUSED EVIDENCE**, inclusiv Detalii task și protecția confirmării când intervenția e incertă. Tranziția și istoricul **NOT TESTED LIVE — RULE 14**. |
| NAV-07 acțiuni condiționale | **PASS HOSTED READ-ONLY** pentru ascunderea marcării în Inbox Conversații și lista Informări la zero și afișarea acțiunii la Informări operaționale cu necitite eligibile. Citirea în masă **NOT TESTED LIVE — RULE 14**. |
| NAV-08 Inbox compact | **PASS HOSTED READ-ONLY** pentru contoare, filtre compacte și aliniere la 648 px, fără depășiri orizontale. Feedbackul la opt secunde **PASS LOCAL**, **NOT TESTED LIVE — RULE 14**. |

## PWA, rollback și izolare

**PWA AUTO HANDOFF — PASS în browserul integrat pe Windows.** Același tab, autentificat pe Acasă înaintea comutării, a trecut automat de la markerul `5e6eaeb7-d6ab-42b5-9a18-1094f5bacb17` la `82433218-8979-4d01-b598-a29fd2ab9674`. A afișat „Aplicația a fost actualizată.” și a păstrat domeniul, ruta și sesiunea. Navigarea autentificată a continuat. Notificarea aplicației verifică workerul curent și buildul executat. Starea `activated` nu a fost verificată separat în DevTools. Protecția ciornelor și a uploadurilor provine din probele locale și cele reutilizate. Un tab Staff vechi din browserul integrat Development/Test a rămas în amânare într-o probă anterioară, cu o cauză neconfirmată și acceptare fizică ulterioară.

Railway a confirmat rollbackul Web disponibil înainte și după comutare către `e210f16f-1382-49b2-8c06-2a5d342fdf12`, snapshot `3deb840f-5823-4215-927a-75f875857d4d`, digest `sha256:58846854157a63029d44056c9feb2b385ac9e6d944d957027c45d52b047aad3d`. În cazul unui rollback separat autorizat pentru această țintă, se selectează imaginea Web completă pentru deploymentul anterior, pe același API `a6419a97-382d-43da-a4ce-a1b6629eb39b` și schema LEGACY v23. Se verifică HTML, CSS, bundle, manifest, marker, worker, readiness direct/proxiat și o sesiune existentă conform regulii 14. Rezultatele incerte se reconciliază cu Railway după deployment ID, serviciu, SHA și imagine. Procedura Web păstrează API-ul și baza de date online. Cerințele de checkpoint protejat din Release B au acoperit oprirea API și migrarea. Acest release WEB_ONLY a folosit imaginea Web verificată drept punct de revenire. Arhiva pre-v23 rămâne dovadă istorică la propriul cutoff.

Development/Test și Commercial au păstrat fiecare Web/API, configurația de serviciu și replicile active. Development/Test a rămas pe Web `639b27a3-68e7-4703-aab0-eab52b998ca0` și API `7aef6566-0375-4653-9d29-4bf2aba20307`. Commercial a rămas pe Web `a4b718ef-38d3-45a1-81ff-4da9e76c3a29` și API `a15679d2-c4a3-4fca-baf6-cd055125ca48`. Zero deploymenturi API și migrații. Checkout-ul principal, cele două worktree-uri, Update Manager și Recovery Engine au rămas la starea inițială.

## Durată și disponibilitate

Pornire la 18:26:58. Preflight-ul și transferul au ocupat aproximativ 7 min 30 s, testarea locală aproximativ 4 min, iar publicarea și instalarea aproximativ 2 min 40 s. Cererea Railway a plecat la 18:40:16, cu SUCCESS la 18:41:08. Monitorul a înregistrat **50/50** eșantioane sănătoase între 18:38:28 și 18:41:25, pentru shell-ul Web și readiness API direct și proxiat. Ultimele cinci probe au verificat markerul nou. Downtime observat zero. Estimarea inițială a fost de 25–45 min, cu un buget orientativ de 60 min.

## Checklist fizic — Android și iPhone

Execută aceeași verificare pe ambele dispozitive în Barrels Hub Client Production, cu sesiunea obișnuită. Folosește un rol care are deja Workload pentru pasul de căutare.

1. Redeschide PWA și verifică brandingul Barrels Hub și sesiunea. Dacă aplicația avea buildul anterior, observă actualizarea automată și revenirea pe aceeași rută. Pe un dispozitiv deja actualizat, marchează acea tranziție N/A.
2. Din Home, verifică logo → Acasă, Înapoi, iconițele, scroll-ul și spațiul barei față de marginea telefonului. În Workload, deschide și închide tastatura folosind câmpul de căutare.
3. În Inbox, verifică aspectul compact, filtrul afișat o dată, starea contoarelor și vizibilitatea butoanelor de marcare în masă. Schimbă filtrul de afișare, intră în lista Informări și revino cu Înapoi. Filtrul trebuie să se păstreze.
4. Păstrează proba la liste și filtre. Respectă regula 14 pentru conversațiile necitite, taskurile nevăzute, fișiere, Push și acțiunile de confirmare. Date QA Client zero.

Product Owner a confirmat acceptarea fizică read-only și închiderea etapei UX v24. Regula 14 se aplică și verificărilor viitoare.
