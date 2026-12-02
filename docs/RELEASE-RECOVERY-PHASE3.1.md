# Release & Recovery Optimization · Phase 3.1

Pentru profilul UX de prezentare și instalarea simulată vezi [laboratorul Phase 3.2–3.3](RELEASE-RECOVERY-PHASE3.2-3.3.md). Scenariile Phase 3.1 rămân disponibile pentru verificarea catalogului în citire.

Previzualizarea locală folosește selectorul existent din Update Manager. MVP-ul acceptă oferte Web-only cu CSS pasiv pentru Development/Test și folosește exclusiv observații și dovezi sintetice. Indicatorul „Catalog sintetic · instalare dezactivată” identifică sesiunea. Rezultatul afișează SHA-ul Web și digestul canonic al manifestului v2. „Verifică oferta” verifică datele simulării. Răspunsurile păstrează `liveEligibility: NOT_EVALUATED`, `authorizedToDeploy: false` și `execution: NOT_EXECUTED`.

## Deschidere locală pentru review

Din rădăcina worktree-ului Phase 3, cu dependențele lockfile-ului și contractele deja construite, rulează în PowerShell:

```powershell
Push-Location ./apps/api
try {
  node node_modules/@nestjs/cli/bin/nest.js build
  if ($LASTEXITCODE -ne 0) { throw 'Build API failed' }
} finally {
  Pop-Location
}
node tools/update-manager-browser/catalog-preview.cjs first
```

Deschide în browser adresa `http://127.0.0.1:<port>/` afișată în terminal și folosește utilizatorul `operator` și parola locală temporară generată de demonstrație. Alege oferta și apasă **Verifică oferta**. Oprește procesul cu **Ctrl+C** și rulează aceeași comandă cu `second`. Pornește scenariile `installed` și `uncertain` pentru mesajul de ofertă instalată și, respectiv, pentru blocarea selectorului din cauza unei operațiuni care necesită reconciliere. Deschide adresa nou afișată la fiecare pornire. Datele simulate expiră. Repornește demonstrația pentru dovezi proaspete.

| Scenariu | ID ofertă | Modificare sintetică | SHA Web |
| --- | --- | --- | --- |
| `first` | `demo-card-spacing` | Spațierea cardului de la 8 la 12 px | `3333333333333333333333333333333333333333` |
| `second` | `demo-label-contrast` | Culoarea de text a unei etichete | `4444444444444444444444444444444444444444` |

## Catalog și verificare

- Adaptorul Git simulat citește `releases/web/development-test.json` din catalogul `BogdanCruceru/barrels-hub`, ref `refs/heads/codex/update-manager-web-catalog`. Adaptorul răspunde cu revizia fixă a catalogului. Aceste coordonate sunt folosite exclusiv în simulare. Formatul catalogului este `{"version":1,"offers":[{"id":"…","manifest":{…}}]}`. Manifestul inclus are în continuare versiunea 2.
- Sursa candidatului este modelată separat prin ref-ul Development/Test aprobat deja de Update Manager. Cele două scenarii folosesc două instantanee succesive ale catalogului și ale ref-ului sursă. Fiecare instantaneu verifică SHA-ul exact al vârfului sursei prin același adaptor.
- Browserul cere detalii prin ID-ul ofertei și trimite în antetul `If-Match` identificatorul temporar al listei, emis de server. Backendul păstrează în sesiunea locală revizia catalogului și digestul manifestului listat. La verificare recitește catalogul, reevaluează ținta, baseline-ul, comparația de fișiere și dovezile, apoi confirmă că revizia și digestul au rămas identice. La o schimbare a catalogului sau după o listare mai nouă în alt tab, reîncarcă pagina și selectează din nou oferta.
- Compatibilitatea folosește validatorul și mecanismul de dovezi Phase 1.1, clasificatorul DevTest și verificarea CSS pasiv. Simularea acoperă Web-only cu API și schemă identice și rollback la baseline. Dovezile din fixture păstrează proveniența declarată. O ofertă deja activă este considerată instalată numai dacă jurnalul simulat confirmă același SHA și același deployment Web.
- Modul catalog acceptă numai citirea locală a selectorului, a unei oferte după ID și a operațiunilor simulate. Jurnalul din demonstrație este în memorie. Fluxul Desktop și politica live existentă se aplică separat.

## Teste și rollback

Din `apps/api`:

```powershell
node node_modules/vitest/vitest.mjs run --no-cache src/update-manager/release-catalog.spec.ts src/update-manager/local-status-server.spec.ts src/update-manager/update-choice-availability.spec.ts src/update-manager/release-evidence.spec.ts src/update-manager/devtest-web-behavior.spec.ts src/update-manager/web-only-shared.spec.ts
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit --incremental false
node node_modules/@nestjs/cli/bin/nest.js build
```

Testul selectorului deschide Chrome headless cu profil temporar și transport restrâns la serverul loopback. Pentru rollback local, oprește demonstrația și folosește `git revert <SHA-ul commitului Phase 3.1>` pe branch-ul Phase 3 dacă trebuie anulat și codul.
