# Barrels DEV · exclusiv instalarea PWA Development/Test

17 decembrie 2026 · candidat Web local · nicio variabilă găzduită schimbată

Baza Web verificată este `c9927d79e4215616d2983e845c68196ecde9c445`. Ramura izolată `work/devtest-pwa-identity` pornește din `2e0a47da8849cd07a2f1415a9368b4d47400aebf`, sursa API actuală, care o include și are același Web, contracte și lockfile. Candidatul nu include C+. Este o schimbare partajabilă în sistemul existent de branding, fără o aplicație separată.

## Configurare pentru o lansare viitoare

- Numai la buildul Web Development/Test se va selecta explicit `VITE_BRAND_PROFILE=barrel-hub-dev` prin argumentul deja consumat de Dockerfile.web. Astăzi variabila lipsește. Nu schimbați selectorul API. [Rezolvarea de build](../apps/web/src/web-installation.ts) mapează varianta la `barrel-hub` pentru aplicație și worker. Identitatea vizuală internă, titlul filei, favicon, notificările și exporturile rămân cele originale. Fără detectare după adresă sau date.
- Numai manifestul de instalare și etichetele Apple primesc **Barrels DEV** și pictogramele [dedicate](../apps/web/pwa/devtest/) pe baza `barrels-logo-white.png`. Standard 192 și 512 cu bandă galbenă și DEV albastru, Apple standard 192, maskable 192 și 512 opace, siluetă monocromă 512 cu DEV inclus. Vite poate amprenta fișierul Apple. Pictogramele sunt emise doar la selecția explicită.
- Absența sau `barrel-hub` explicit păstrează Barrels Hub / Barrels. Client Production rămâne intact. Nu se propagă selecția DEV. Un selector invalid continuă să oprească buildul. Pentru revenire se restaurează exact artefactul Web anterior și absența selectorului înaintea oricărei reconstruiri cu sursa anterioară.
- La o integrare ulterioară în codul comun, păstrați alegerea Apple aferentă fiecărui profil și validarea implicită, fără activarea C+ în acest mediu.

## Probe

TypeScript și 170/170 teste focalizate în 9 suite. Buildurile reale se găsesc local în `data/before`, `data/dev`, `data/default`, `data/explicit` și `data/report`. CSS coincide cu baza și JS coincide după normalizarea identificatorului aleatoriu de build. Login coincide pixel cu pixel cu referința la 320, 390, 768 și 1440 px, atât cu DEV, cât și cu cele două selecții legacy. Niciun fișier DEV în precache-ul implicit. Marca și literele contrastante încap în raza sigură de 40% în ambele maskable, maxim măsurat 38,8%.

Manifestul implicit și cel explicit legacy coincid octet cu octet cu baza și cu buildul local din sursa Client `b7c985693b5d104fe18ed4701637bf0cb5d6e559`. SHA-256 `f5a7a6ce9452a67bb02f7fcedda547d3cc44b1a73eaf81b9dd0cde46e65b8831`. Cele patru imagini Client au fost verificate direct față de fișierele Git originale. Comparația locală la http://127.0.0.1:43183/ și amprentele din `data/identity-checks/artifacts.json` și `login-pixels.json` se păstrează separat în worktree-ul Commercial de evaluare.

## Ce rămâne stabil

Originea HTTPS rămâne cea a instanței. `id`, `start_url` și `scope` rămân `/` pe acea origine. Se păstrează înregistrarea `/sw.js` cu domeniul de aplicare `/` și `POST multipart/form-data /share-target` cu aceleași câmpuri. Nicio schimbare de rutare, autentificare, sesiuni, drepturi, abonamente Push, navigare din notificări, stocare sau contracte. Se păstrează separarea datelor și protecțiile pentru schițe și operații în curs. Activarea unui worker nou nu dovedește schimbarea pictogramei în sistemul de operare.

În Chrome local, pe aceeași origine temporară per candidat, prima versiune a preluat pagina. Următoarea a așteptat pe schiță, s-a activat coordonat după eliberare și a servit autentificarea, manifestul și pictogramele offline. Revenirea la versiunea inițială a reușit cu aceeași înregistrare. Proba este în `data/identity-checks/pwa.json` în worktree-ul respectiv. Nu s-au trimis notificări reale. Păstrarea sesiunii și a abonamentului pe un telefon rămâne de verificat.

**Regresii.** REG-01 a acoperit selecția explicită și comportamentul implicit. REG-02 nu introduce o nouă probă de creare, deoarece formularele și navigarea rămân aceleași. Au fost testate schimbări succesive de versiune. REG-03 a inclus fișierele reale și recitirea offline prin worker. Nu s-a schimbat persistența de business. Regula 14 a limitat verificarea Client la metadate de lansare și comparații locale. Nicio restricție nouă de utilizare conform regulii 15.

## Acceptare pe dispozitive și actualizare manuală

1. După o lansare autorizată separat, pe Android și iPhone verificați instalarea existentă și una nouă într-un mediu de test separat. Notați versiunea sistemului, browserul, originea, numele și pictograma înainte și după. Verificați pe fundaluri deschise și închise, la dimensiune mică, cu decupare și mod tematic unde există. [Masca monocromă](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/icons) folosește transparența. Suportul și nuanța depind de platformă.
2. Confirmați originea, contul și drepturile, deschiderea standalone, autentificarea după relansare, reluarea online, protecția schiței, apoi sincronizarea. Verificați navigarea dintr-o notificare autorizată și Share Target la destinatarii compatibili cu o imagine sintetică anulată înainte de trimitere. Marcați separat opțiunile nesuportate. Nu folosiți date Client.
3. **Android Chrome.** Deschideți instalarea corectă online. Verificați orice cerere de confirmare a numelui sau a imaginii. Salvați schițele și așteptați finalizarea operațiilor, apoi închideți ferestrele aplicației. Lăsați telefonul conectat la alimentare și Wi-Fi, redeschideți ulterior. WebAPK poate fi actualizat cu întârziere. [Actualizări Chrome](https://developer.chrome.com/blog/improvements-to-web-app-updates?hl=en) · [Ciclul WebAPK](https://web.dev/articles/manifest-updates).
4. **iPhone.** Safari poate păstra metadatele vechi. Verificați în Safari originea exactă, apoi Partajare → Adăugați pe ecranul principal → Deschideți ca aplicație web, dacă apare. Inspectați previzualizarea înainte de a confirma. Numele ales și pictograma Apple pot influența rezultatul. [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) · [Actualizarea metadatelor](https://web.dev/learn/pwa/update) · [Pașii Apple](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26).
5. Dacă numele sau pictograma rămân vechi, păstrați instalarea funcțională. Reinstalarea sau readăugarea se decide manual numai după confirmarea accesului, salvarea datelor locale și sincronizare. Evitați duplicatele și reverificați sesiunea, permisiunile și notificările. Dacă există risc de pierdere, opriți procedura. Fără ștergere de date, dezinstalare automată, dezînregistrare a workerului sau modificare de identitate. Nicio garanție de reîmprospătare pe dispozitive fizice.
