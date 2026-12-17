# Release B · Development/Test · Barrels DEV

**Acceptat fizic de Product Owner la 17 decembrie 2026.** Android 9/9 și iPhone 9/9, total 18/18 PASS. Fără observații. [Bilanțul din 17 decembrie](RELEASE-CLOSEOUT-20261217.md) păstrează rezultatele ambelor lansări și limitele testelor. [Aplicație](https://barrelsweb-production.up.railway.app/). Lansare exclusiv Web, profil de build `VITE_BRAND_PROFILE=barrel-hub-dev`. Aplicația și workerul păstrează intern profilul `barrel-hub`. Numele de instalare complet și scurt este **Barrels DEV**.

Pe ambele telefoane Product Owner a confirmat deschiderea normală, autentificarea, interfața Barrels Hub neschimbată, Inbox și Taskuri, numele, pictograma DEV distinctă, notificările Push, Share Target unde este suportat și absența duplicatelor neintenționate. Acceptarea nu atribuie suport de primire prin Web Share Target platformei iOS Safari. Importul manual rămâne alternativa. Aceste rezultate nu acoperă Commercial.

## Sursă și artefact

| Rol | SHA | ID Railway |
|---|---|---|
| Web anterior | `c9927d79e4215616d2983e845c68196ecde9c445` | `30e89bef-ebac-4529-b417-913c189af754` |
| Web acceptat | `d405938c1dd534a96cf27a1ed7f637c1988928ba` | `6b593c70-129e-43ea-9fd4-ce18b948ab98` |
| API existent, păstrat | `2e0a47da8849cd07a2f1415a9368b4d47400aebf` | `b4d993e0-f98c-422d-9f55-58ca8c5fa914` |

[Comparația cumulativă](https://github.com/BogdanCruceru/barrels-hub/compare/c9927d79...d405938c) cuprinde șapte commituri și 29 fișiere. Cele șase commituri până la `2e0a47da` includ politica AI v3, hotfixul AI v3.1 și documentație. În diff-ul total apar 10 fișiere API AI, 9 fișiere Web, AGENTS.md și 9 documente. Între `c9927d79` și `2e0a47da` nu există diferențe Web, de contracte sau de lockfile.

[Patchul PWA propriu-zis](https://github.com/BogdanCruceru/barrels-hub/commit/d405938c1dd534a96cf27a1ed7f637c1988928ba) este numai ultimul commit, de la `2e0a47da` la `d405938c`. Cele 13 fișiere reprezintă cinci PNG, selecția de instalare, testul acesteia, configurațiile TypeScript și Vite și patru documente. Zero schimbări API în acest patch. S-a construit și livrat numai Web din ramura `work/devtest-pwa-identity` la SHA exact. Deploymentul API a rămas identic, inclusiv după acceptare. Nu s-au rulat migrări.

## Verificare și recuperare

PWA build `351b4057-2a3b-4f77-9691-6c538e94316d`. Manifest SHA-256 `6a7b35f25554e87dc319407c9903cc41487f819a94717033dc45214a1e6ebadd`. Pe aceeași origine, id, start și scope rămân `/`, worker `/sw.js`. CSS identic și JS identic după normalizarea identificatorului de build. 93 runde, 279 răspunsuri HTTP 200. Probe locale ale actualizării cu schiță și sesiune, rolurilor și importului fără upload.

170/170 teste focalizate inițiale. Rularea funcțională suplimentară a dat 134/135. Fixture-ul Inbox istoric omite confirmarea transmisă deja de baza Web. Verificarea separată cu cele trei argumente a trecut 11/11. Nu s-a modificat candidatul. Revizuirea automată a refuzat execuția Railway Cloud Agent din cauza accesului la date runtime. Verificările directe nu reprezintă un aviz independent.

Dovezile locale rămân în `data/release-b-d405938c` din worktree-ul Development/Test, inclusiv RECOVERY.md, baseline.json și railway.json. La o revenire autorizată la Web anterior, restabiliți absența selectorului DEV fără redeploy intermediar, apoi folosiți imaginea Web anterioară din tabel. Nu reconstruiți o sursă incompatibilă cu selectorul DEV. Nu modificați API sau date. [Checkpointuri și limite](BACKUP-RESTORE.md). Copia externă independentă a checkpointului financiar Development/Test rămâne neverificată.
