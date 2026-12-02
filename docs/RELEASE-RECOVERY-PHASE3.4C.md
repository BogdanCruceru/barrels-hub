# Release & Recovery Optimization · Phase 3.4C

Candidatul local pornește de la `f041af4c21fda1072d745714815a69984b0d6930`. Catalogul poate prezenta și verifica oferte Development/Test Web-only pentru CSS pasiv. Execuția reală prin catalog este dezactivată în cod. Căile deja existente pentru candidații operaționali păstrează autorizările proprii.

## Integrare

- Dashboardul existent afișează ofertele în selectorul Development/Test. Browserul trimite un ID opac de sesiune. Serverul rezolvă manifestul v2 și verifică revizia ref-ului catalogului și digestul manifestului la selecție și de fiecare dată când fluxul Web-only cere dovezi proaspete. Catalogul rămâne la `refs/heads/codex/update-manager-web-catalog`, fișierul `releases/web/development-test.json`. Sursa deployabilă folosește ref-ul DevTest deja aprobat, `refs/heads/codex/approval-no-self-20261030`. Head-ul acelui ref trebuie să fie SHA-ul ofertei la verificare.
- Verificarea reutilizează cititorul GitHub REST și mecanismul de credențiale locale existent. Citirea catalogului nu acordă autoritate. Atestarea de compatibilitate vine independent din GitHub Actions. Manifestul declară referința `github-actions-<runId>`, care trebuie să corespundă exact raportului verificat pentru perechea Web/API. Diff-ul autentificat trebuie să conțină exclusiv CSS pasiv, cu build inputs și sursa API identice. Coordinatorul continuă să ceară configurație Railway proaspătă, identitățile deploymenturilor, recuperare, fallback Web și jurnal disponibil. Egalitatea schemelor din manifest este o verificare de consistență. Ledgerul real se verifică separat înaintea pilotului.
- În fluxul operațional se afișează verdictul de verificare, cu instalarea dezactivată. Doar simulatorul cu transportul sigilat și jurnalul SQLite v5 temporar marcat poate intra în confirmarea existentă. Digestul manifestului devine parte din hashul de aprobare din jurnal. Același coordinator păstrează înregistrarea înainte de trimitere, verificarea rezultatului și blocarea unei operațiuni incerte. Rollbackul Web păstrează gate-ul de disponibilitate și autorizarea separată. Laboratorul anterior rămâne disponibil pentru demonstrarea locală a rollbackului.

## Pachet și rollback

```powershell
./tools/update-manager-desktop/New-Phase34ReadinessPackage.ps1 -OperationalCandidate -PackagePath <director-nou>
```

Pachetul declară `CANDIDATE_OPERATIONAL_CATALOG_READ_ONLY` și `authorizedToDeploy: false`. Include dashboardul operațional compilat, launcherul grafic existent și dependențele Playwright fixate în lockfile. Modul implicit al scriptului continuă să genereze pachetul `CANDIDATE_PREVIEW_ONLY`. După o aprobare Desktop separată, intrarea candidatului este `node tools/update-manager-browser/launcher-graphical.cjs --candidate-bundle`, din directorul extras. Validarea pachetului folosește `Verify-Package.ps1` și nu pornește launcherul operațional.

Pentru revenirea codului local după commit, folosește `git revert` pe branch-ul Phase 3. După o instalare Desktop autorizată, închide candidatul și revino la launcherul anterior, folosind jurnalul și DPAPI curente. Pentru Web se autorizează separat fallbackul exact observat în istoric și se verifică Web, API și PWA după revenire. O operațiune incertă rămâne de reconciliat.

## Condiții pentru primul pilot real

1. Review independent al diff-ului și al ZIP-ului exacte, cu verificări ale limitei de execuție, lease-ului de confirmare, concurenței, restartului și inventarului. Review-urile independente anterioare rămân neconfirmate.
2. Autorizare distinctă pentru fixarea și citirea ref-ului de catalog în repository-ul privat. Verifică manifestul și baseline-ul exacte, head-ul ref-ului deployabil și diferența față de branch-ul urmărit în acel moment de serviciul Railway. Orice drift rămâne blocant.
3. Dovadă de compatibilitate autentificată, proaspătă, pentru CSS pasiv și perechea Web/API. Confirmă proiectul, mediul și serviciile Development/Test, deploymenturile active, ledgerul, configurația Railway efectivă și disponibilitatea artefactului Web de revenire. Respectă gate-ul existent pentru configurația nativă, inclusiv cutoff-ul configurației vechi. Verifică lipsa operațiunilor nerezolvate și a scriitorilor sau deploymenturilor concurente.
4. Autorizări distincte pentru instalarea Desktop și pentru activarea exactă a fluxului catalogului pe Development/Test. Candidatul de aici blochează execuția reală, inclusiv cu executorul existent configurat. Pilotul trebuie să fixeze candidatul, baseline-ul, fallbackul, fereastra și verificările Web/API/PWA, plus responsabilul pentru reconciliere. Revalidarea și confirmarea explicită rămân obligatorii.
