# Report & Track Commercial — UX v24

## Instalarea Web din 6 decembrie 2026

**SUCCESS — NAV-01–NAV-08.** Railway a confirmat replica Web la 18:00:29 Europe/Bucharest. Product Owner a confirmat acceptarea fizică simplificată **16/16 PASS**, Android 8/8 și iPhone 8/8, inclusiv limitele documentate pentru probele fără date eligibile.

| Element | Identitate verificată |
| --- | --- |
| Proiect și mediu | `report-track-commercial` · `e46cb947-e96d-4fbe-8812-cefb98b64425` · `05f0f479-ad4a-4594-a747-465f008784bb` |
| Serviciu Web | `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` |
| Web anterior | `785d3c958e4508307bda2c51384b5c5c7fee1361` · deployment `6797c470-32a8-4dc7-8b9e-86cb49e78a7b` |
| Web activ | `d34b25bf6e8a49a85b6e3dda02e07db03b41fa72` · deployment `a4b718ef-38d3-45a1-81ff-4da9e76c3a29` |
| Imagine Web activă | `sha256:b0b8c32c3097fcf5bbf5fda2e855e5c53250df09d481ea9459b035857178c986` |
| API activ | `785d3c958e4508307bda2c51384b5c5c7fee1361` · serviciu `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` · deployment `a15679d2-c4a3-4fca-baf6-cd055125ca48` |
| PostgreSQL | Proiectul Supabase `iejwixsxkesqyfrwscdr`, LEGACY v23, ledger 1–23 verificat înainte și după în tranzacție read-only |
| Branch publicat | `release/commercial-ux-v24`, push normal, SHA remote verificat |
| Sursa configurată Railway | `commercial/v20-tls-release-20261105` pe ambele servicii, zero trigger-e; watch paths `/apps/web/**` și `/apps/api/**` |

## Promovare și verificarea candidatului

Pachetul Development/Test acceptat este `bb54fa3e027689334461573e301315cb9e7aa626`, Web deployment `639b27a3-68e7-4703-aab0-eab52b998ca0`, API `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023`, LEGACY v23. Product Owner confirmă 44/44 probe fizice, cu 22/22 Android și 22/22 iPhone (ultimul lot NAV-07 și NAV-08, 8/8 pe fiecare). Se reutilizează acceptarea locală 9/9 și găzduită, PWA Chrome Manager, predarea în două taburi și protecția ciornei. Din NAV-08 se reutilizează 139/139 teste focalizate, 14/14 scenarii Inbox Chromium și 24/24 comparații înainte/după. Un tab Staff vechi în browserul integrat a rămas în amânare, fără cauză demonstrată. Aceste dovezi provin din Development/Test.

Istoricul Commercial diferă de Development/Test. Am aplicat patchul consolidat dintre `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9` și `bb54fa3e027689334461573e301315cb9e7aa626`, limitat la `apps/web/src`. Reperele de proveniență sunt `53125121f1f1bff11c0de45bcb88adaa1650e792` (NAV-01–04), `52dab7272bd0492a6bcd059e9f52bf032768604d` (review NAV-05/06 și detecția ciornei), `9b098cd1505ce782fd87983fb43ba4a512849f98` (NAV-07) și candidatul final Development/Test (NAV-08). Un singur commit în Commercial păstrează parent-ul Web anterior. Sunt aceleași 45 de căi Web și aceleași comportamente NAV. Comparația cu sursa acceptată a confirmat cinci diferențe legitime în setul de fișiere transferate. Acestea privesc textul la indisponibilitatea sesiunii, logo-ul transparent și contextul din antet, datele sintetice ale testului de acces la Task, marginea din Informări și stilurile Report & Track din CSS.

Buildul Web și testele au folosit arborele Git `eaa9045f276e13ab49912c76bb8b82cecb5128f1`, identic cu cel din commitul publicat. Au trecut **230/230** teste Vitest în zece suite, verificarea TypeScript și buildurile Vite/PWA cu profilul `report-track`. Rularea exactă locală a produs HTML, bundle, CSS, manifest și service worker. Review-ul celor 45 de fișiere, `git diff --check` și scanarea liniilor adăugate pentru secrete și date sensibile au trecut. Chromium a trecut zece probe noi pe serverul sintetic local.

- Logo Report & Track transparent, Acasă cu tastatura și aceeași sesiune, Înapoi din conversație cu filtrul Arhivate păstrat, iconițe și Workload conform rolului. Staff la 320 px și Manager la 1366 px.
- Inbox cu 0, 1 și 3 acțiuni, conversații și informări necitite, pe ambele dimensiuni. Verificate contoarele, ascunderea și afișarea acțiunilor condiționale, filtrele, accesul cu tastatura și lipsa depășirilor orizontale.
- Formularul „Intervenție suplimentară” în Inbox și Detalii task, inclusiv ciorna, confirmarea și reconcilierea unui răspuns incert.

GitHub a raportat zero execuții Actions pentru push-ul acestui SHA. Traseul Commercial nu avea un workflow obligatoriu aplicabil. După push, Railway a păstrat deploymentul anterior până la singura cerere nativă, fixată la SHA și la serviciul Web Commercial.

## Verificare găzduită

HTML, bundle `index-BPTMxiOi.js`, CSS `index-B2mClgLB.css`, `sw.js` și manifestul au răspuns HTTP 200. Workerul referă markerul `9b6e3e64-6eca-4849-b3dd-0b4e53637a04` și cele două resurse versionate. Manifestul și logo-ul transparent corespund buildului local. Readiness direct și prin proxy a confirmat aceleași protocoale v23; bundle-ul folosește ruta directă Commercial, iar preflight-ul CORS a trecut pentru originea Web exactă. A fost păstrată configurația Web, inclusiv profilul, proxy-ul, health check-ul, Dockerfile-ul și amprentele furnizorului. API-ul și configurația sa de serviciu au rămas la baseline. Verificarea read-only a confirmat TLS verify-full între clientul de verificare și session pooler pe ruta exactă Commercial. Startupul deploymentului API activ consemnează verificarea LEGACY v23.

După publicare au fost observate 54 de eșantioane sănătoase din 54 pentru HTML, readiness direct și readiness proxiat, la aproximativ 2–3 secunde între măsurători (17:58:13–18:00:42 Europe/Bucharest). Nu s-a observat indisponibilitate. Au existat cinci eșantioane consecutive cu markerul nou și toate sondele sănătoase. Logurile buildului arată pregătirea PWA, iar logurile de pornire Web nu conțin erori. Caddy a emis avertismente de configurare/transport fără impact observat asupra pornirii sau răspunsurilor HTTPS.

O sesiune Administrator a fost disponibilă în tabul dedicat Commercial. Probele de mai jos au fost executate în browserul integrat pe markerul nou, la lățimea de 663 px. Consola browserului a raportat zero erori în tabul verificat.

| Flux Commercial | Rezultat găzduit |
| --- | --- |
| NAV-01 Înapoi contextual | **PASS** din lista Informări în Inbox, cu `?read=READ` și „Citite · Toate” păstrate, și din Workload. Din interiorul unei conversații **NOT TESTED**. |
| NAV-02 iconițe, badge-uri și Workload | **PASS** pentru cele șase destinații cu iconițe și Workload managerial în sesiunea Administrator. Badge-ul cu valoare pozitivă **NOT TESTED**. |
| NAV-03 logo → Acasă | **PASS** din lista Informări cu Enter și logo-ul transparent Report & Track. În conversație **NOT TESTED**. |
| NAV-04 Inbox și Detalii task | **NOT TESTED** pe Commercial. Sesiunea nu are acces la o locație pentru cerere, iar lista Taskuri are zero rezultate. Ambele suprafețe au trecut în Chromium local. |
| NAV-05 contoare | **PASS** pentru contoarele la zero. Schimbarea după citirea unei conversații **NOT TESTED**. |
| NAV-06 confirmarea închiderii | **NOT TESTED** în Inbox și Detalii task. Nu a fost disponibil un task sintetic RESOLVED eligibil. |
| NAV-07 acțiuni condiționale | **PASS** pentru absența acțiunilor la zero în cardul Conversații, lista Informări și Informări operaționale. Cazul cu necitite eligibile **NOT TESTED**. |
| NAV-08 Inbox compact | **PASS** la zero pentru acțiuni, contorul aliniat, sumarul filtrului afișat o dată și lipsa depășirilor orizontale. Mesajul temporar după marcare **NOT TESTED**. |

Nu s-au creat sau modificat înregistrări QA. Aplicația a afișat „Nu ai acces la o locație pentru această cerere”, zero taskuri și nicio opțiune de destinatar la „Informare nouă”. Nu există ID-uri QA confirmate în aria sesiunii disponibile. Product Owner a confirmat că instanța este fără clienți și fără date operaționale reale. Datele sintetice pot fi pregătite prin fluxurile aplicației când există conturi și participanți eligibili în structura autorizată.

## PWA, revenire și izolare

**PWA AUTO HANDOFF — PASS în browserul integrat pe Windows.** Același tab autentificat Administrator avea markerul Web anterior `e3d99894-ec79-4636-b635-e97a81d1e803` pe ruta `/inbox`. A preluat automat markerul `9b6e3e64-6eca-4849-b3dd-0b4e53637a04` și a păstrat Inbox și sesiunea, fără reîncărcare manuală, resetare sau dezînregistrarea workerului. Navigarea autentificată a continuat după actualizare. Markerul reprezintă detectarea și preluarea noii versiuni, iar workerul publicat conține același marker și resursele sale. Logica aplicației condiționează predarea de confirmarea versiunii la workerul curent. Starea `activated` nu a fost citită direct în DevTools în această probă. Chrome nativ **NOT OBSERVED**. Nu s-a observat o amânare persistentă în tabul Commercial verificat.

Railway păstrează opțiunea de rollback pentru `6797c470-32a8-4dc7-8b9e-86cb49e78a7b`, snapshot `39a8eb60-95d4-49d4-a29d-b14419ea7df1`, digest `sha256:756c6f86a96ea9b8b747b2aa5883d17c54506245d5f0d1c6df6154b7e0a47e21`. Ținta a fost Web-ul funcțional pe același API și aceeași schemă v23. Într-un rollback autorizat pentru această țintă se selectează deploymentul Web anterior în Railway și se verifică imaginea completă, HTML, bundle, CSS, manifest, marker, service worker și readiness direct/proxiat. Se reconciliază starea Railway înainte de orice decizie dacă rezultatul este incert. Disponibilitatea rollbackului a fost verificată înainte și după. Execuția rollbackului, backupul și restore-ul nu au făcut parte din acest release WEB_ONLY.

Comparația read-only a metadatelor Railway înainte și după a confirmat configurațiile serviciilor, deploymenturile și replicile active pentru Development/Test și Client Production. Development/Test a păstrat Web `639b27a3-68e7-4703-aab0-eab52b998ca0` și API `7aef6566-0375-4653-9d29-4bf2aba20307`. Client Production a păstrat Web `e210f16f-1382-49b2-8c06-2a5d342fdf12` și API `a6419a97-382d-43da-a4ce-a1b6629eb39b`, ambele la `13c524828814c96efcdf08d3a1524c6ccb2b9e6b`. Zero deploymenturi API, migrații, schimbări de permisiuni, modificări ale Update Manager sau Recovery Engine. Registrul este local și separat de imaginea Web.

## Checklist Product Owner — Android și iPhone

Execută pe ambele dispozitive în Report & Track Commercial. Folosește sesiunea Administrator sau Manager pentru Workload și un cont Staff existent dacă este disponibil pentru navigarea de executant. Secvența consemnează checklistul folosit pentru acceptarea fizică simplificată.

1. **Vizual.** Redeschide PWA fără resetarea datelor. Sesiunea existentă rămâne activă. Pe un dispozitiv cu build anterior, urmărește predarea automată. Dacă dispozitivul avea deja versiunea nouă, marchează predarea N/A.
2. **Vizual.** În Inbox și dintr-o conversație disponibilă, testează Înapoi și logo → Acasă. Filtrul sau lista de origine se păstrează. Verifică iconițele, Workload la Manager, bara mobilă și câmpurile deasupra tastaturii.
3. **Vizual.** Deschide Inbox la zero. Contorul arată „0 de rezolvat” sau numărul real, Filtre afișează valorile într-un singur loc, iar Informări operaționale și contorul sunt compacte. La zero necitite lipsesc butoanele de marcare în masă.
4. **Cu date sintetice eligibile.** Ca Manager, verifică formularul „Intervenție suplimentară” restrâns implicit în Inbox și Detalii task, apoi deschide și restrânge păstrând textul. Pentru NAV-06 folosește un task sintetic RESOLVED distinct pe fiecare dispozitiv. După confirmare apare CLOSED și evenimentul rămâne în istoric.
5. **Cu date sintetice eligibile.** Citește o conversație sau o informare sintetică independentă pentru fiecare dispozitiv. Contorul aferent scade. La zero dispare acțiunea de marcare în masă. Mesajul de succes la marcarea în masă dispare după aproximativ opt secunde.

Identificatori QA Commercial confirmați la această verificare — niciunul. Pașii 4 și 5 au rămas NOT TESTED în absența datelor sintetice eligibile. Product Owner a acceptat această limită.
