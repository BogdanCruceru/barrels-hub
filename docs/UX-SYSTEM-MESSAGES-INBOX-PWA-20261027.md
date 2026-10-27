# Mesaje de sistem, Inbox compact și PWA — verificare locală 2026-10-27

Status la încheierea implementării: LOCALĂ, fără push/deployment. Publicarea ulterioară este consemnată separat în [raportul release-ului Development/Test](UX-SYSTEM-MESSAGES-PWA-DEVTEST-RELEASE-20261027.md); limitele și dovezile locale de mai jos sunt păstrate ca istoric.

Bază verificată: `3031f6bd4f74cd344ab1c509852c909646048d87` (documentație după sursa Inbox `05c305d5ea5c66b57b27bd591219e06cf270eb8c`). Branch: `work/ux-system-messages-pwa`. Niciun fișier API/backend, contract, schemă sau configurație de infrastructură nu este schimbat. `api.ts` este clientul **Web**, nu serviciul API.

## Audit și decizii

| Unde / când | Înainte | După / decizie | Dispariție și siguranță |
| --- | --- | --- | --- |
| PWA: versiune în așteptare | „Este disponibilă o versiune nouă…” | Păstrat; buton „Se pregătește…” în timpul operațiunii | Doar confirmarea utilizatorului declanșează pregătirea; fără retry automat |
| PWA: după click | „Actualizarea a fost solicitată fără reîncărcare automată…”; același „Actualizează” rămânea activ | „Actualizarea este pregătită.” numai după activare confirmată; butonul de activare dispare | „Închide mesajul” ascunde doar mesajul; nu reîncarcă aplicația și nu reexecută activarea |
| PWA: lipsă conexiune / formular / operațiune activă | Aceeași eroare lungă de stocare/reatribuire pentru toate cazurile | Mesaje distincte: reconectare; finalizarea operațiunilor; salvare și revenire la Acasă | Nu se activează din formular/editor/uploader, offline sau în timpul apelurilor urmărite; reverificare după obținerea gardului de recuperare |
| PWA: activare eșuată / vechi worker | Trimiterea mesajului putea fi prezentată drept solicitare reușită fără confirmarea activării | Lipsa workerului în așteptare, starea redundantă, eroarea de trimitere și timeout de 15 s rămân eșecuri neconfirmate | Nu declară versiunea instalată; retry numai explicit; listenerul și timerul sunt curățate |
| Banner global: conexiune / mentenanță | „Disponibilitatea serverului nu poate fi confirmată. Reatribuirile noi sunt oprite. Operațiunile neconfirmate sunt păstrate…” | „Conexiunea nu este disponibilă.” / „Serviciul este temporar indisponibil. Reatribuirile noi sunt oprite temporar.” | Nu inventează existența unor scrieri incerte. Avertismentul rămâne în timpul reverificării și dispare numai după readiness compatibil |
| Banner global: versiune incompatibilă | „Versiunea API nu este compatibilă cu reatribuirea sigură.” | „Aplicația și serverul trebuie actualizate.” + restricția de reatribuire | Păstrează gate-ul de compatibilitate și protocoalele existente |
| Sesiune neverificabilă | Explicație lungă despre conexiune și autentificarea neștearsă | „Conexiunea cu … este temporar indisponibilă. Sesiunea este păstrată. Reîncearcă după reconectare.” | Mecanismul existent de verificare/revenire este neschimbat; nu afișează principalul neverificat și nu șterge credentialele |
| Reatribuire cu rezultat incert | „Identitatea operațiunii este păstrată…” repetat în mesaje lungi | „Rezultatul nu este confirmat. Datele sunt păstrate. Verifică rezultatul înainte de a trimite o reatribuire nouă.” | Păstrează UUID, stocarea comună, reconcilierea, autorizarea și butoanele distincte de verificare/retry identic |
| Inbox: sus, orice număr de acțiuni | Titlu și număr în blocuri verticale separate | „Acțiuni de făcut · N de rezolvat” pe același rând când încape | Numărul rămâne exact `attention.actionCount`; nu este dedus din carduri sau mesaje |
| Inbox: zero acțiuni | Fără mesaj dedicat | „Nu ai acțiuni restante.” discret, fără container gol mare | Apare numai pentru snapshot confirmat cu `actionCount === 0`; eroarea/necunoscutul nu devine zero |
| Inbox: informații goale | „Nu ai elemente noi.” înaintea grupurilor | „Nu ai informări.” sub „Informări” | Păstrează condiția existentă de încărcare și inventar gol; filtrele își păstrează mesajul separat |
| Inbox: zero necitite | Buton mare, dezactivat | Buton ascuns; în cursul unei operațiuni rămâne vizibil și dezactivat | Citirea individuală, selecția explicită înghețată, loturile, rezultatele parțiale și istoricul rămân neschimbate |
| Inbox: rezultat parțial la citire | „… reîncearcă după refresh.” | „… reîncarcă lista înainte de a reîncerca.” | Păstrează numerele confirmate/neconfirmate; nu promite succes integral |
| Push: verificare eșuată | Eroarea era setată, apoi ascunsă deoarece starea devenea `disabled` | Eroare vizibilă cu `role=alert`, instrucțiune de reconectare/reîncărcare | Dispare la o verificare reușită; nu oferă activare când disponibilitatea nu este confirmată |
| Push: activare eșuată | Putea afișa mesajul brut al browserului | „Activarea notificărilor nu este confirmată. Verifică permisiunea din browser și conexiunea, apoi reîncearcă.” | Numai retry explicit; fără date de abonament/endpoint în interfață; înscrierea nu este schimbată; logurile păstrează doar categoria tehnică allowlistată, fără mesaje brute/stackuri/endpointuri |
| Instalare PWA | „Instalează aplicația” numai când browserul oferă prompt și aplicația nu este instalată | Păstrat | Evenimentul instalării și modul standalone ascund butonul existent |
| Taskuri / Cereri / Workload: gol și filtre | „Nu există taskuri vizibile.” / „Nu există cereri vizibile.” / „Nu există situații care necesită intervenție pentru filtrele curente.” | Păstrate: sunt scurte și diferențiază vizibilitatea de filtrare | Se actualizează prin fluxurile existente de încărcare și acces; fără schimbări de autorizare |
| Salvare/trimitere/confirmări | Validări specifice de locație, divizie, executant și termen; confirmarea cererii create și fotografiile eșuate separat | Păstrate; nu înlocuim erorile specifice cu o eroare universală | Succesul parțial rămâne distinct de succesul integral. Niciun retry de scriere nou introdus |

## Cauza fluxului PWA în doi pași și limita păstrată

În sursa anterioară, primul click chema `withSafePwaUpdate(() => updateServiceWorker(false))`, apoi afișa instrucțiunea de reîncărcare manuală, păstrând butonul „Actualizează”. Nu exista un al doilea buton dedicat de reload în componenta verificată. Fără captura telefonului nu atribuim alt buton observat unui flux presupus.

Inspecția versiunii instalate `vite-plugin-pwa 1.3.0` (`dist/client/build/register.js`) arată că argumentul `_reloadPage` nu este folosit. Biblioteca atașează un handler `controlling` care ar reîncărca pagina dacă nu există `onNeedReload`. Workerul propriu nu folosește `clients.claim()`, deci nu afirmăm că acel reload latent a fost cauza incidentului observat. Configurăm explicit callback-ul fără reload; nu schimbăm workerul de producție sau cache-ul său.

Pregătirea așteaptă acum `activated`, nu doar trimiterea `SKIP_WAITING`. Actualizarea rămâne **activare fără reload forțat**. Pasul final de salvare/verificare și închidere/redeschidere este păstrat intenționat: aplicația nu are un registru complet al formularelor și al tuturor scrierilor din toate ferestrele. Nu pretindem implementarea unui update automat complet cu un singur click. Confirmarea activării nu dovedește că JavaScript-ul noii versiuni rulează deja în pagina veche.

Gate-ul suplimentar este conservator: orice formular/input/select/editor/uploader existent în document blochează clickul, inclusiv filtre aparent curate; utilizatorul revine la Acasă după salvare. Apelurile clientului Web și uploadurile XHR sunt urmărite până la rezolvarea promisiunii. O eroare de scriere fără respingere definitivă cunoscută (inclusiv conflicte 409, erori de rețea/5xx/decodare) păstrează un indicator local de incertitudine. Un GET reușit nu îl șterge. Indicatorul nu păstrează payloaduri, secrete sau date personale și nu modifică retry-ul sau rezultatul operațiunii. Nu oferim un buton de ștergere/bypass; utilizatorul verifică rezultatul înainte de redeschidere. Acesta nu este un registru durabil de reconciliere pentru toate operațiunile; registrul durabil al reatribuirilor rămâne autoritatea existentă.

Nu reîncărcăm forțat alte ferestre și nu pretindem certificarea formularelor lor. Testul cu două ferestre confirmă păstrarea draftului celeilalte ferestre în timpul activării. Înainte de redeschiderea reală, utilizatorul trebuie să salveze și să închidă toate ferestrele aplicației.

## Disponibilitate și protecții

Readiness este verificat și la 30 s cât documentul este vizibil și starea nu este `ready`; pollingul se oprește logic după recuperare și timerul este eliminat de cleanup. Focus/pageshow/online/visibility rămân active. Răspunsurile vechi nu suprascriu verificările mai noi. Readiness neschimbat ca protocol; backend admission, DB protection și EAUTHPROTOCOL nu sunt modificate. Avertismentul global nu confirmă și nu reconciliază operațiuni.

## Verificare

- 167 teste unitare/montate direct relevante: PASS după actualizarea celor două așteptări pentru noul text gol. Cele 165 cazuri deja trecute au fost reutilizate; rerularea focalizată a confirmat cele două texte schimbate și toate cele 16 teste ale gate-ului PWA.
- 25 regresii Task/reassignment selectate: PASS; fără reluarea întregii suite Task.
- 6 cazuri Chromium Inbox, 0/1/3 acțiuni și necitite la 390×900 și 1280×900: PASS înaintea ultimei compactări; reverificarea finală și capturile sunt consemnate mai jos.
- 2 cazuri Chromium de protecție atomică / worker construit real: PASS înaintea buildului final; verificarea finală este consemnată mai jos. Testul păstrează recuperarea UNKNOWN, confirmă activarea, draftul altei ferestre și identifică noul worker după redeschidere controlată.
- Prima rulare simultană a celor două servere fixture a avut timeout-uri Inbox (6); rularea izolată a acelorași 6 cazuri a trecut. Nu s-au modificat timeout-urile sau codul de produs pentru a ascunde acele erori. Nu atribuim fără dovezi acest rezultat unei probleme a aplicației găzduite.
- Typecheck și build Web: PASS înaintea ultimelor detalii; verificarea finală se consemnează mai jos. Avertismentele existente Vite privind extensiile importurilor, dimensiunea bundle-ului și opțiunea `inlineDynamicImports` nu sunt remediate în acest scop.

## Review, risc și rollback

Risc: mic pentru texte/layout; mediu pentru ciclul PWA, limitat prin păstrarea activării fără reload și gate-uri conservatoare. Limita principală: anumite ecrane cu filtre sau o scriere neconfirmată vor amâna intenționat actualizarea până la verificare și redeschidere. Nu există migrare sau rollback DB. Revenirea ulterioară se face prin revertul commitului UX, numai în cadrul unui release autorizat; local se poate compara cu baza de mai sus, fără reset distructiv.

Documentele preexistente necomise `05-ui-spec.md`, `AI-PROJECT-CONTEXT.md`, `PROJECT-CURRENT-STATE.md` și `UX2-DEVTEST-RELEASE-20261023.md` au fost păstrate byte-identic (SHA-256 verificat); nu intră în commit. DOCUMENTATION UPDATE REQUIRED: realizată prin acest audit permanent, fără modificarea documentelor altui lucru. Project Sources sincronizate nu au fost editate și nu sunt declarate actualizate.

## Acceptare Android rămasă — PENDING

Pe PWA instalată fizic: promptul unei versiuni anterioare reale; update online/offline și reconectare; închiderea tuturor ferestrelor după salvare; confirmarea noii versiuni la redeschidere; formulare și fotografii active; Inbox 0/1/N, tastatura și navigarea inferioară; TalkBack/focus, permisiuni Push și erori de conexiune. Emularea Chromium nu înlocuiește acceptarea dispozitivului fizic.

Fără push/deployment/restart, modificări DB/configurație/secrete, notificări reale sau intervenții în Client Production / Commercial. Nu remediază permanent EAUTHPROTOCOL.

### Confirmare finală

- Sursa finală: typecheck și build Web PASS; 6/6 cazuri Chromium Inbox și 2/2 cazuri Chromium recuperare/PWA PASS în rulări succesive. Nu există cazuri eșuate rămase în verificările executate.
- Review vizual: capturi sintetice 0/1/3 pe mobil și desktop, fără scroll orizontal; sumar pe un rând când încape, filtre operabile de la tastatură și ținte de atingere de minimum 44 px.

## Fișiere incluse în commit

Producție Web (11): `App.tsx`, `PushNotificationsCard.tsx`, `RequestsPage.tsx`, `TasksPage.tsx`, `api.ts`, `attachments/attachment-upload.ts`, `attention-overview.tsx`, `main.tsx`, `pwa.tsx`, `pwa-update-safety.ts`, `styles.css`, toate sub `apps/web/src/`.

Teste (8), în același director: `RequestsPage.mounted.spec.tsx`, `attention-overview.mounted.spec.tsx`, `pwa.spec.ts`, `pwa.mounted.spec.tsx`, `pwa-update-safety.spec.ts`, `PushNotificationsCard.mounted.spec.tsx`, `reassignment-recovery.browser.spec.ts`, `workflow-ux.browser.spec.ts`. Acest document este singura modificare documentară inclusă.

Capturi sintetice finale, șase PNG, arhivate separat fără suprascriere:
`C:/Users/barte/.codex/visualizations/2026/10/22/01a162b2-ac48-7da1-a546-0b0265f19169/ux-system-messages-20261027/`.
