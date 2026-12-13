# PWA Share Target și import de fișiere

Candidat local **WEB_ONLY** pentru Barrels Hub și Report & Track, pe baza Web Development/Test `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c`. Calificarea pe instanță și acceptarea pe telefoane sunt etape ulterioare.

## Recepție și trimitere

Din Galerie, WhatsApp sau Files, distribuie fotografiile sau documentele PDF către PWA instalată. Ecranul de import afișează identitatea aplicației, fiecare fișier și totalul. Poți elimina fișiere sau anula lotul înainte de **Continuă**. Se acceptă JPEG, PNG, WebP, HEIC, HEIF și PDF, maximum 10 fișiere, 10 MiB per fișier și 40 MiB per lot. Fișierele invalide pot fi omise individual, cu mesaj în ecran. Limitele și verificarea conținutului la destinație rămân cele ale uploaderului și API-ului existent.

| Destinație | Acțiunea care autorizează transferul |
|---|---|
| Raportează o problemă | Formularul sesizării preselectează fișierele. După confirmarea creării, uploaderul existent le încarcă pentru Requestul confirmat. Formularul continuă să verifice procesarea după un răspuns intermediar, fără a repeta crearea sau încărcarea. |
| Informare nouă | Completează subiectul și destinatarii, apoi folosește butonul existent de trimitere. Acesta pregătește lotul și publică o singură dată. În caz de eroare la pregătire, poți reîncerca sau elimina fișierul afectat. |
| Informare existentă | Alege informarea activă ori arhivată. **Trimite** publică fișierele preselectate și textul opțional într-un răspuns. |
| Task existent | Caută Taskul. Aplicația verifică dreptul curent de publicare în conversație și disponibilitatea atașamentelor. **Încarcă fișierele** pregătește atașamentele, apoi **Trimite** publică mesajul. |

Când aplicația are deja o ciornă ori o operațiune în curs, notificarea locală de import așteaptă în acea fereastră. Poți salva sau închide formularul curent, apoi alege **Deschide importul**. Dacă închizi aplicația înainte să deschizi notificarea, redistribuie fișierele la nevoie. Un Task vizibil doar în istoric nu poate primi fișiere din import. În cazul în care se schimbă accesul, autorizarea existentă a destinației se aplică și la trimitere.

## Arhitectură și protecție

- Generatorul central publică `share_target` în manifestul ambelor mărci. `id`, `scope`, `start_url` și pictogramele păstrează valorile existente. Workerul preia navigarea multipart `POST /share-target` de la aceeași origine. Caddy folosește proxy-ul API numai pentru `/api` și `/api/*`. Proba locală cu workerul absent a returnat HTTP 405 pe Web.
- IndexedDB păstrează temporar maximum patru loturi, cu UUID-uri distincte. Fiecare lot este legat de contul verificat și de generația locală a sesiunii. După 15 minute lotul devine inaccesibil și este eliminat la următoarea folosire a mecanismului. Anularea și predarea în formular șterg copia din IndexedDB. Fișierele preselectate sunt păstrate în memoria formularului. URL-ul conține doar UUID-ul aleatoriu. Cache-ul static, logurile și Asistentul AI nu primesc fișierele.
- La redeschidere se aplică verificarea sesiunii existentă. O sesiune renewable poate continua pentru același cont confirmat. Un logout, un login explicit sau o schimbare de cont invalidează loturile anterioare. Dacă sesiunea nu mai poate fi stabilită, autentifică-te și distribuie fișierele din nou. Cât timp aplicația este offline, conectează-te din nou la rețea înainte de a continua importul.
- Importul, ciorna și operațiunile de atașare participă la protecția existentă împotriva actualizării în cursul lucrului. Publicarea folosește API-ul, stocarea privată și identificatorii de confirmare existenți. Livrarea Push și autorizarea backend păstrează fluxurile existente.

## Compatibilitate și activare Android

Chrome pentru Android oferă Web Share Target pentru PWA instalată. Samsung Internet figurează cu suport în tabelele publice. Apariția în meniul nativ și recepția multipart pe modelul și versiunea reale se confirmă separat. Safari pe iPhone nu oferă recepția echivalentă prin manifest. Pe iPhone se folosește selectorul de fotografii și documente din formular. [Chrome Web Share Target](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target) · [Compatibilitatea manifestului](https://caniuse.com/wf-app-share-targets)

Actualizarea workerului și a interfeței poate preceda actualizarea înregistrării native WebAPK. Pentru o instalare existentă, deschide PWA și lasă actualizarea Web să se termine după salvarea lucrului. Dacă ținta nu apare, închide toate ferestrele PWA și lasă telefonul conectat la Wi-Fi și la încărcător. Chrome verifică manifestul periodic. Dacă este disponibil, `about://webapks` → intrarea aplicației → **Update** permite programarea explicită a verificării. Redeschide PWA, închide-o din nou după salvare și verifică starea înainte de a reîncerca distribuirea. Reinstalarea este o ultimă opțiune pentru o instalare confirmată ca rămasă în urmă, după închiderea ciornelor și confirmarea accesului la cont. [Actualizarea manifestului în Chrome](https://web.dev/articles/manifest-updates#updates-on-chrome-for-android)

## Calificare fizică după o promovare Web aprobată în Development/Test

Rezervă aproximativ 25–35 de minute pentru Chrome Android, 15–20 de minute pentru Samsung Internet și 5–10 minute pentru verificarea selectorului iPhone. Folosește numai conturi, fișiere și obiecte sintetice Development/Test. Notează modelul, versiunea Android/iOS, versiunea browserului, SHA-ul Web, marca și tipul de instalare.

1. Verifică mai întâi instalarea deja existentă și așteaptă actualizarea normală Web și WebAPK. Pe o instalare de test separată, confirmă și instalarea directă a buildului nou.
2. Cu aplicația închisă, distribuie o fotografie din Galerie și publică o sesizare. Redeschide sesizarea și verifică dacă atașamentul apare o singură dată. Repetă cu mai multe fotografii din Galerie sau WhatsApp.
3. Din Files distribuie un PDF, apoi un lot mixt. Creează două Informări consecutive în aceeași sesiune. Verifică destinatarii, subiectele distincte, câte un mesaj publicat pentru fiecare și deschiderea PDF-urilor după redeschidere. Trimite apoi un lot ca răspuns într-o Informare existentă și verifică mesajul rezultat.
4. Distribuie către un Task cu acces de publicare. Verifică fișierele selectate, **Încarcă fișierele**, apoi **Trimite**. Redeschide conversația și verifică un singur mesaj și același status al Taskului. Repetă alegerea cu un Task vizibil exclusiv în istoric și verifică refuzul fără atașamente noi.
5. Lasă o ciornă deschisă, distribuie din nou către PWA și confirmă că textul și selecția anterioară rămân. Salvează ori închide ciorna, apoi deschide importul. Elimină un fișier individual și anulează lotul. Verifică și un fișier peste limită.
6. În ecranul cu fișiere primite, întrerupe conexiunea, verifică indisponibilitatea continuării, reconectează și confirmă selecția. După logout sau schimbarea contului, verifică refuzul lotului vechi. Când există o sesiune renewable expirată, verifică dacă reînnoirea normală permite aceluiași cont să continue.
7. Dacă este disponibil al doilea build aprobat, începe actualizarea cu importul sau formularul deschis. Verifică amânarea, finalizează ori anulează, apoi verifică predarea și păstrarea sesiunii. Testează și atingerea unei notificări Push sintetice către destinația corectă.
8. Repetă recepția foto, PDF și importul consecutiv în Samsung Internet. Pe iPhone alege manual o fotografie și un PDF într-un formular existent. Înregistrează rezultatele pe browser și explică orice scenariu fără date eligibile sau fără a doua versiune.

## Reproducere și rollback

Folosește [laboratorul Release B](../tools/release-b-lab/compose.yaml) într-un proiect Docker local separat, cu API, PostgreSQL și Object Storage sintetice pe loopback. Rulează [proba Chromium](../apps/web/scripts/test-share-target.mjs) cu două builduri Barrels Hub și un build Report & Track, `BH_BROWSER_PLAYWRIGHT_MODULE`, `BH_BROWSER_EXECUTABLE`, `BH_SHARE_LAB_DB_CONTAINER`, `BH_SHARE_ARTIFACTS` și PIN-ul sintetic transmis prin mecanismul local de custodie. Al doilea build Barrels Hub folosește `VITE_AUTH_RENEWABLE_SESSIONS_MODE=pilot` pentru proba locală cu răspuns de refresh simulat și verificarea `/me` în API-ul laboratorului. Proba folosește navigare multipart în Chrome la 390 px, persistă operațiunile numai în laborator și exportă capturi. Pe un laborator v23, publicarea PDF se verifică în Informări, iar Taskul și sesizarea se verifică integrat cu fotografii. Calificarea în meniul nativ necesită telefonul fizic.

La 13 decembrie 2026 au trecut typecheck, buildurile pentru ambele profiluri și 756 de teste Web focalizate. Două teste AI dependente de fixture-uri externe au rămas omise. În Chromium 158, laboratorul v23 a confirmat cele patru destinații, publicarea consecutivă și persistența fără duplicate. A mai confirmat integritatea PDF-ului din Informări, refuzul pentru Taskul vizibil doar în istoric, păstrarea ciornei, schimbarea contului și actualizarea în siguranță. Push a fost livrat prin DevTools, iar ruta a fost verificată prin mesajul workerului. Uploaderul sesizării și cel din conversația Task au verificări focalizate pentru selecția mixtă cu semnalul `pdf-v24` simulat. Publicarea PDF în aceste două destinații rămâne de calificat pe Development/Test v24.

Rollback local înseamnă revenirea la baseline-ul Git, cu worktree-ul candidat păstrat pentru review. După un release aprobat, rollback înseamnă revenirea la imaginea Web completă verificată anterior și predarea sigură a workerului. API-ul și baza păstrează versiunile existente. Dacă înregistrarea veche persistă pe Android, distribuirea temporar afișată poate primi 405 după revenirea la workerul anterior. Folosește selectorul manual până la actualizarea înregistrării WebAPK. Verifică buildul, ruta, sesiunea, selectorul manual și navigarea Push potrivit procedurii de [actualizare Web](PWA-AUTOMATIC-UPDATES.md).
