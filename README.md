# Barrels Hub

Platformă operațională React/PWA + NestJS pentru Taskuri, Cereri și administrarea organizației, cu PostgreSQL și schema v17. Slice 5: IMPLEMENTED / DEVELOPMENT/TEST PASS (origine LEGACY, profil implicit Barrel Hub); Commercial Clean nu este încă deployat.

## Slice 5 — profiluri de brand

[Report & Track Branding Profiles](docs/SLICE-5-BRANDING-PROFILES.md): **IMPLEMENTED / DEVELOPMENT/TEST PASS**. Web și API au SUCCESS la aplicația `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`, cu ambii selectori absenți: fallback-ul real la `barrel-hub` a trecut. Product Owner a confirmat vizual logo-ul, OPERATIONS HUB, culorile și layout-ul existente, fără branding Report & Track accidental. Baza LEGACY v17 și datele reprezentative au rămas neschimbate; fără migrare, bootstrap sau modificări ale valorilor de mediu. [Dovezi și limite](docs/INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out).

`VITE_BRAND_PROFILE` selectează build-ul Web; `BRAND_PROFILE` selectează exclusiv prefixul fișierelor XLSX din API. Ambii sunt non-secreți: valorile exacte sunt `barrel-hub` și `report-track`; lipsa păstrează Barrel Hub, iar valorile explicite invalide opresc build-ul/pornirea. Report & Track are logo-ul aprobat, iconuri separate și paleta navy/albastru/verde, validate prin build/test local explicit. Profilul găzduit Report & Track nu este încă deployat; acceptanța sa vizuală aparține etapei comerciale izolate, nu reprezintă un eșec Slice 5 Development/Test. Commercial Clean nu este încă deployat.

## Slice 5 — profiluri de brand

[Report & Track Branding Profiles](docs/SLICE-5-BRANDING-PROFILES.md): implementat local, în așteptarea review-ului Product Owner și acceptanței găzduite. `VITE_BRAND_PROFILE` selectează build-ul Web; `BRAND_PROFILE` selectează exclusiv prefixul fișierelor XLSX din API. Valorile exacte sunt `barrel-hub` și `report-track`; lipsa păstrează Barrel Hub, iar valorile explicite invalide opresc build-ul/pornirea. Report & Track are logo-ul aprobat, iconuri separate și paleta navy/albastru/verde; aspectul Barrel Hub rămâne neschimbat. Fără migrare, modificare de autorizare, push sau deployment. Commercial Clean nu este încă deployat.

## Începe aici

[Contextul proiectului](docs/AI-PROJECT-CONTEXT.md) descrie candidatul comercial simplu, bazat pe produsul pre-CLEAN. [Ghidajul organizației și reîncărcarea accesului](docs/SLICE-4-CLEAN-START-UX.md) sunt îmbunătățiri Web independente de inițializarea bazei de date. Dovezile istorice de deployment rămân separate în [registrul instanțelor](docs/INSTANCE-REGISTRY.md).

[Slice 4 — Commercial Clean Start UX](docs/SLICE-4-CLEAN-START-UX.md): IMPLEMENTED / DEVELOPMENT/TEST PASS. Product Owner a confirmat Web SUCCESS la `ebccb796ec3f26186ed15fb620f5fb404cd9f0df`, API SKIPPED, baza de date neschimbată și acceptanța desktop/telefon fizic pe dispozitivul testat. Lățimile exacte 320/360/390 nu au fost certificate separat și nu s-a efectuat o matrice exhaustivă de dispozitive; [limitele acceptanței](docs/SLICE-4-CLEAN-START-UX.md#hosted-acceptance-and-limits) sunt consemnate. Ghidaj contextual în ecranele existente, fără wizard sau modificări API/bază de date.

[Contextul proiectului](docs/AI-PROJECT-CONTEXT.md) și [registrul instanțelor](docs/INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out) descriu implementarea și verificarea Development/Test. [Checkpoint-ul anterior de stabilizare](docs/PROJECT-CURRENT-STATE.md) păstrează dovezile istorice. Codul și starea infrastructurii verificate au prioritate față de documentele istorice.

- [Arhitectura implementată](docs/ARCHITECTURE.md)
- [Permisiuni: roluri, acces, memberships și Management Scopes](docs/PERMISSIONS.md)
- [Medii și ținte protejate](docs/ENVIRONMENTS.md)
- [Inventarul variabilelor — fără valori secrete](docs/ENVIRONMENT-VARIABLES.md)
- [Release și rollback](docs/RELEASE-ROLLBACK.md)
- [Backup PostgreSQL, obiecte și restore izolat](docs/BACKUP-RESTORE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Gate tehnic MVP reproductibil](docs/MVP-TEST-GATE.md)

## Rulare locală

Din rădăcina repository-ului, cu Node compatibil cu proiectul și versiunea pnpm din `package.json`:

```powershell
pnpm install --frozen-lockfile
# Exclusiv în terminalul LOCAL; nu seta acest mod în Railway.
$env:NODE_ENV = 'development'
pnpm dev
```

Nu folosi în acest terminal credențiale/URL-uri de baze de date sau storage live. Configurarea locală implicită este PGlite; directorul implicit `./data/pglite` se rezolvă față de cwd-ul procesului API, nu neapărat rădăcina repository-ului. Datele persistă între porniri. `compose.yaml` este o opțiune locală PostgreSQL persistentă, **nu** ținta disposable a testelor.

Web: `http://localhost:5173`. API: `http://localhost:3000/api/v1`. Prima pornire aplică schema prin DatabaseService. Conturile demo sunt dezactivate implicit; pornirea fără demo nu inventează un cont persistent. Provisionarea utilizatorilor/credențialelor este un pas separat autorizat. Nu publica PIN-uri sau secrete în documentație.

În afara modurilor explicite development/test, `JWT_SECRET` valid este obligatoriu. Nu seta `NODE_ENV=development` într-un deployment pentru a evita validarea. Renewable sessions și funcțiile de storage/push au configurări separate; vezi inventarul și documentele de subsistem.

## Primul Administrator pe o instalare CLEAN

Slice 3 implementează un [CLI explicit de operator](docs/SLICE-3-FIRST-ADMINISTRATOR.md) pentru o bază CLEAN v17 deja inițializată și verificată. Creează un Executive activ, cu acces la Locații gol, și un audit tehnic, într-o singură tranzacție. PIN-ul numeric de 4 cifre este modelul final aprobat; introducerea și confirmarea sunt interactive, fără afișarea caracterelor. Regulile normale de autentificare și administrare rămân neschimbate.

Status: **IMPLEMENTED / DEVELOPMENT/TEST PASS**, verificat independent de Product Owner pe 2026-09-10 pentru aplicația `5862d7dec85d6e678f9ba37aaf450f7e9f935636`. API SUCCESS, pornire normală PASS, baza a rămas LEGACY v17; Web SKIPPED, cu deployment-ul existent SUCCESS. Nu a avut loc nicio migrare sau execuție bootstrap și nu a fost creat niciun Administrator. Numărul de audituri bootstrap este zero, iar numerele reprezentative de înregistrări au rămas neschimbate; [dovezi complete](docs/INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out).

Development/Test nu este o țintă validă pentru bootstrap. Execuția CLEAN reușită este demonstrată numai pe ținte disposable PostgreSQL 17.6 / PGlite. Comanda nu pornește API-ul, workers, migrări sau inițializatorul CLEAN; execuția reală necesită autorizare separată și provisionare exclusivă, fără alți writeri sau porniri ale aplicației pe ținta respectivă.

## Verificare și recuperare

Comenzile de test/typecheck/build și provisioning-ul PostgreSQL sigur sunt în [MVP test gate](docs/MVP-TEST-GATE.md). Testele PostgreSQL nu se rulează pe baze live. HTTP health este disponibilitate, nu dovadă completă de autorizare sau integritate.

[Drill-ul de restore](docs/BACKUP-RESTORE.md) este sintetic, local și disposable. Nu dovedește că există un backup al datelor live. Backup-ul DB nu include bytes-urile attachmenturilor din Supabase Storage S3.

Railway `talented-wisdom / production` este logic **Development/Test**, nu Client Production. Client Production este separat și protejat; orice operație necesită autorizare explicită.

## Referințe de subsistem și istoric

- [Generic Web Push](docs/11-generic-web-push.md)
- [Renewable Web auth — activare separată](docs/12-renewable-web-auth-dormant.md)
- Planuri/decizii istorice: [MVP](docs/01-mvp-scope.md), [workflow-uri](docs/02-domain-and-workflows.md), [roluri inițiale](docs/03-roles-and-permissions.md), [design inițial](docs/04-system-design.md), [UI](docs/05-ui-spec.md), [backlog](docs/06-mvp-backlog.md), [pilot](docs/07-pilot-plan.md), [primul increment](docs/08-first-code-increment.md), [decizii business](docs/09-business-decisions.md), [deployment inițial](docs/10-external-test-deployment.md).

Istoricul este păstrat pentru context. Afirmațiile vechi despre acces managerial larg, Redis/Resend planificat sau primul increment nu descriu automat implementarea actuală.
