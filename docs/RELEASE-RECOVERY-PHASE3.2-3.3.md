# Release & Recovery Optimization · Phase 3.2–3.3

Phase 3.4A păstrează aceste dovezi istorice și extinde verificarea cu SQLite temporar, restart complet și build Web real. [Pregătirea operațională Phase 3.4A](RELEASE-RECOVERY-PHASE3.4A.md)

Laborator local pentru integrarea catalogului dinamic cu selectorul existent. Ținta simulată este Development/Test, serviciul Web. Cele patru scenarii Phase 3.1 își păstrează comportamentul de citire. Modul Desktop, executorul operațional și politicile live de eligibilitate folosesc traseul existent.

## Profilul UX de prezentare

Manifestul rămâne v2, cu `WEB_ONLY`, `WEB_REVIEW_V1` și `WEB_IMAGE_V1`. Adaptorul Git simulat declară acoperirea `PRESENTATION_ONLY_V1`. Backendul verifică inventarul de fișiere, SHA-ul exact al sursei aprobate, baseline-ul, paritatea API/inputs de build, dovada de compatibilitate și revenirea la baseline. Un TSX adăugat sau modificat este eligibil în profil doar sub `apps/web/src/components/presentation/` și trebuie să conțină o singură componentă declarativă, cu markup, text și atribute statice permise. Pentru modificări se verifică și sursa completă de la baseline. CSS-ul asociat trece prin filtrul de CSS pasiv. Schimbările cu logică, evenimente, formulare, rutare, PWA, autentificare, API, date, Storage, dependențe sau migrare rămân indisponibile în laborator.

Oferta `demo-presentation-card` schimbă ierarhia, textul și spațierea cardului sintetic. Baseline-ul Web `2222222222222222222222222222222222222222` afișează „Sinteză” cu 8 px. Candidatul `5555555555555555555555555555555555555555` afișează „Privire de ansamblu” cu 12 px. SHA-ul API sintetic și schema simulată (LEGACY v23) sunt identice în ambele artefacte.

## Rulare și observare locală

Cu dependențele lockfile-ului și contractele deja construite, construiește API-ul din worktree-ul Phase 3 și pornește serverul de demonstrație:

```powershell
Push-Location ./apps/api
try {
  node node_modules/@nestjs/cli/bin/nest.js build
  if ($LASTEXITCODE -ne 0) { throw 'Build API failed' }
} finally {
  Pop-Location
}
node tools/update-manager-browser/catalog-preview.cjs presentation
```

Deschide URL-ul loopback afișat. Autentifică-te cu `operator` și parola locală temporară generată în terminal. În selector, verifică oferta, apoi confirmă **Simulează instalarea**. Sesiunea emite o confirmare unică și scurtă, legată de oferta listată, digest, fișiere și deploymentul Web de bază. Backendul recitește catalogul și dovezile înaintea singurei cereri către transportul fals Web-only.

| Scenariu | Rezultat așteptat după „Verifică rezultatul simulat” |
| --- | --- |
| `presentation` | Rezultat verificat în laborator, cu Web candidat activ. |
| `presentation-timeout` | Timeout la trimiterea simulată. Citirea ulterioară confirmă candidatul activ fără o a doua trimitere. |
| `presentation-failure` | Eșec confirmat, cu baseline-ul activ și același artefact. |
| `presentation-uncertain` | Rezultatul rămâne nerezolvat. O nouă simulare și rollbackul rămân blocate. |

Doar un rezultat verificat permite **Simulează rollbackul Web**, cu confirmare separată. Laboratorul recitește identificatorul deploymentului, SHA-ul Web, digestul artefactului și identitatea simulată a API-ului și schemei. Testul Chrome citește artefactele de pe serverul loopback și verifică titlul și spațierea înainte de instalare, după reconciliere și după revenire. Reconcilierea nu repetă trimiterea. Reîncărcarea paginii păstrează operațiunea cât timp rulează același proces. Oprirea procesului cu **Ctrl+C** șterge starea sintetică din memorie.

## Verificare și limitări

Din `apps/api`:

```powershell
node node_modules/vitest/vitest.mjs run --no-cache src/update-manager/release-catalog.spec.ts src/update-manager/release-catalog-lab.spec.ts src/update-manager/local-status-server.spec.ts src/update-manager/update-choice-availability.spec.ts src/update-manager/release-evidence.spec.ts src/update-manager/devtest-web-behavior.spec.ts src/update-manager/web-only-shared.spec.ts src/update-manager/devtest-simulation.spec.ts src/update-manager/devtest-web-only-execution.spec.ts src/update-manager/devtest-recovery-plan.spec.ts
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit --incremental false
node node_modules/@nestjs/cli/bin/nest.js build
```

Testarea folosește un profil Chrome temporar. SHA-urile, sursa Git, artefactele Web, transportul, readiness-ul și jurnalul sunt sintetice. Browserul verifică efectiv schimbarea de artefact local. Bundle-ul real Vite/PWA, readiness-ul API-ului desfășurat, rollbackul Railway și recuperarea bazei de date sau a Storage rămân în afara dovezii. Răspunsurile operațiunilor păstrează `authorizedToDeploy: false`, `liveEligibility: NOT_EVALUATED` și `execution: NOT_EXECUTED`. Rollbackul codului local se face, dacă este necesar, prin `git revert <commitul consolidat Phase 3.2–3.3>` din worktree-ul Phase 3, după oprirea laboratorului.

Review-urile independente pentru Phase 3.1 și pentru candidatul consolidat rămân necesare înainte de orice integrare operațională. Phase 2.1 își păstrează review-ul independent neconfirmat și stadiul separat. Un pilot operațional ar necesita autorizare distinctă și dovezi reale, proaspete, pentru ref și SHA, compatibilitate, țintă exactă, reconciliere și disponibilitatea rollbackului.
