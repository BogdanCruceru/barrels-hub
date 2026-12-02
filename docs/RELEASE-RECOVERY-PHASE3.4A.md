# Release & Recovery Optimization · Phase 3.4A

Candidat local peste Phase 3.2–3.3, `fb254697a6824f42b0ac2f6a1792b73b7216b331`. Ținta pilotului viitor este Development/Test, exclusiv Web. Execuția reală prin catalog rămâne dezactivată. Launcherul Desktop operațional își păstrează traseul existent.

## Integrare pregătită

- Cititorul catalogului folosește clientul GitHub REST existent. Verifică identitatea repository-ului privat, ref-ul fix de catalog, commitul și conținutul Git fixat. Verifică ref-ul din nou înainte de a accepta inventarul. Demonstrația injectează numai transportul GitHub simulat. Conectarea printr-o credențială autorizată presupune o etapă separată.
- Catalogul păstrează manifestul v2, profilul TSX static și CSS pasiv, verificarea comparativă, dovada de compatibilitate și confirmarea pe sesiune. După restart confirmarea veche rămâne invalidă. Catalogul simulat nu acordă capabilități operaționale.
- Laboratorul reutilizează `DevtestApprovalStore` și schema core-v5. O singură operațiune folosește aceleași tabele pentru aprobare, baseline, înregistrarea înainte de trimitere, dovadă și reconciliere. Jurnalul temporar are `application_id` distinct. Cititorul standard respinge acest marcaj, iar laboratorul refuză un jurnal v5 standard. Nu există modificări ale tabelelor operaționale sau migrare implicită.
- Reconcilierea recitește operațiunea din SQLite. Un răspuns incert fără ID verificabil rămâne nerezolvat și blochează retry și rollback. Cazul cu răspuns identificat poate fi reconciliat cu observația separată a transportului simulat. Rollbackul local readuce artefactul Web de bază după o confirmare separată. Evenimentul de succes din jurnal rămâne istoric și citirea deploymentului activ decide dacă oferta este încă instalată.

## Verificări locale

Din rădăcina worktree-ului, cu API construit din aceeași sursă:

```powershell
node --test tools/update-manager-browser/catalog-restart.test.cjs
node tools/update-manager-browser/catalog-preview.cjs presentation
```

Testul de restart lansează procese Node separate, verifică PIDs diferite și aceeași operațiune pe disc. Cazurile acoperă oprirea normală, oprirea abruptă cu rezultat incert, o singură trimitere, invalidarea confirmării vechi, reconcilierea și revenirea la artefactul Web inițial. Jurnalul SQLite folosit în test se află sub directorul temporar al testului. Starea furnizorului este simulată separat de jurnal și răspunsurile rămân `authorizedToDeploy: false`.

Proba Web pornește dintr-o arhivă Git locală a sursei aplicației și a contractelor. Construiește TypeScript și Vite cu `VITE_BRAND_PROFILE=report-track` și `VITE_API_URL=/api/v1`. Montează aceeași componentă de laborator în ambele variante numai în copia temporară. Între variante se schimbă doar TSX-ul și CSS-ul din profilul testat. Chrome pe loopback verifică titlul, geometria cardului, manifestul, iconurile, workerul, cache-ul și revenirea locală. Endpointurile API din probă furnizează răspunsuri locale de fixture, iar cererile către alte origini sunt blocate. Această probă nu certifică autentificarea reală sau PWA pe dispozitive fizice.

```powershell
node tools/update-manager-browser/catalog-web-build-probe.cjs <calea-copiei-web-sursă>
```

Copia temporară se numește `web-source` și folosește versiunile din lockfile. Dacă artefactele au fost deja construite, argumentul `--probe-existing` acceptă directorul rezultat `report-track-build-…`.

Vite 8.2.1 a produs două manifeste, două variante de asset-uri și workeri cu amprente distincte, fiecare cu 15 intrări de precache. Traseul testat în Chrome este 8 px → 12 px → 8 px. În formularul deschis notificarea apare în ambele direcții, aplicarea rămâne blocată, iar textul nesalvat este păstrat. Închiderea și redeschiderea tabului afișează artefactul așteptat. Buildul raportează avertismentele existente pentru dimensiunea chunkului principal și pentru configurarea Vite la o viitoare versiune majoră.

## Pachetul Desktop și rollback

```powershell
./tools/update-manager-desktop/New-Phase34ReadinessPackage.ps1 -PackagePath <director-nou>
```

Scriptul compilează dintr-un checkout curat, arhivează sursa Git exactă și verifică fișierele prin `Verify-Package.ps1`. Include dependențele runtime folosite la încărcarea dashboardului comun, cu versiunile și rezoluția tranzitivă din instalarea locală fixată în lockfile. Pachetul local permite numai demonstrația directă. Arhiva internă de sursă păstrează launcherul operațional pentru o etapă ulterioară și are nevoie de dependențele fixate în lockfile. Inventarul SHA-256 verifică integritatea locală. O eventuală distribuție cere verificare independentă a provenienței și a artefactului exact.

Pentru verificare după extracția ZIP, rulează `Verify-Package.ps1 -PackagePath <directorul-extras>` din pachet. Cu versiunea Node declarată în manifest, `node tools/update-manager-browser/catalog-preview.cjs presentation` pornește numai preview-ul local și creează propriul jurnal temporar. Nu este necesară pornirea wrapperului Desktop.

Shortcutul existent indică locația Desktop `c7457df`. Fișierele selectate de launcher, transport, jurnal și lockfile corespund sursei `c7457dfa306d333f10793fc34141981e499a1292` după normalizarea terminatorilor de linie Windows. Launcherul, dependențele și executorul existent sunt compatibile la nivel de sursă și build. Candidatul adaugă catalogul de laborator și verificarea marcajului SQLite, fără a ridica versiunea schemei operaționale. O citire a jurnalului real și o pornire Desktop rămân în afara acestei verificări.

Dacă o instalare ulterioară este autorizată, păstrează directorul și destinația shortcutului anterior înainte de schimbare. Pentru rollback Desktop închide candidatul și redirecționează shortcutul la launcherul anterior, folosind jurnalul și DPAPI curente. Păstrează toate operațiunile nerezolvate și înregistrările de trimitere. Fișierele SQLite de laborator rămân în directoarele temporare. Revenirea launcherului și revenirea Web sunt operațiuni diferite, cu dovezi și autorizări proprii.

## Condiții pentru pilot real

1. Review independent pe SHA-ul exact al Phase 3.1, pe Phase 3.2–3.3 și pe candidatul Phase 3.4A. Metode disponibile după autorizare sunt o a doua persoană desemnată cu acces la un checkout local în citire sau un PR pe branch izolat, după autorizarea separată a publicării. Verifică limitele de autoritate, izolarea jurnalului, concurența, fluxul de restart și integritatea pachetului. Decizia Product Owner privind Daybreak rămâne în vigoare.
2. Verificare independentă, read-only și autorizată pentru ref-ul de catalog, commitul candidatului, baseline, observațiile Development/Test și dovada de compatibilitate autentificată. Verifică identitatea Web și API, configurația, candidatul/fallbackul exact, starea operațiunilor anterioare, eligibilitatea și disponibilitatea rollbackului.
3. Aprobare explicită separată pentru livrarea Desktop și apoi pentru pilotul Development/Test. Autorizează exact pachetul, ținta, operațiunea și fereastra. Politicile existente de confirmare, reconciliere și rollback rămân obligatorii. Recovery Engine Phase 2.1 rămâne separat și review-ul său independent rămâne neconfirmat.
