# AI v2.2 — Unified Chat & Mobile UX

Candidat local Web pe `codex/ai-v22-unified-chat`, peste checkpointul documentar `09c3c3d15db7f00dd6e765eb7ac87643c4e64034` și aplicația AI v2.1 `8c9bd36c82d02d5880ef53a95f651d493c5fa90a`. [Baseline Development/Test](AI-ASSISTANT-V21-DEVTEST-RELEASE.md)

## Interfață

Antetul afișează acțiunile în aceeași ordine pe mobil și desktop. Square Pen începe o conversație nouă, Bookmark salvează selecția, Bookmark Check actualizează salvarea curentă, iar History deschide lista privată. Acțiunile de salvare apar când catalogul confirmă capabilitatea existentă. Fiecare are etichetă accesibilă, tooltip nativ și o țintă de 44 × 44 px. Închiderea este separată, iar desktopul păstrează extinderea și restrângerea panoului. Preferințele, sugestiile și ghidurile se deschid în secțiuni extensibile.

Composerul folosește pictograma de trimitere din Informări. Mesajele utilizatorului sunt aliniate la dreapta. Antetul și composerul rămân la marginea panoului când se derulează conversația. Pe mobil se păstrează adaptarea la `visualViewport`, safe-area și zoomul manual. Lista sau formularul de salvare preia zona centrală de derulare cât timp este deschis. Tabelele pot derula orizontal în zona lor, cu indicatorii, limitele și sursele disponibile în formatul ales.

Lista păstrează redeschiderea, redenumirea și ștergerea. O întrebare netrimisă sau un schimb care lipsește din selecția confirmată declanșează confirmarea înainte de a porni o conversație nouă ori de a face cererea de redeschidere. Refuzul păstrează ciorna și schimburile. Închiderea panoului păstrează conversația în sesiune, sub rezerva revalidării existente la revenire.

## Verificare locală

| Probă | Rezultat |
| --- | --- |
| Chrome cu profil Android 320 și 390 px, WebKit cu profil iPhone 13 la 390 px, Chrome desktop 1280 px | Ambele branduri. Antet de 53 px pe mobil, toate controalele din antet de 44 × 44 px, un rând și zero suprapuneri. Composerul rămâne accesibil în proba cu viewport micșorat. |
| Fluxuri de browser la 390 și 1280 px | Păstrarea derulării, confirmarea și refuzul, salvarea selecției, redeschiderea, preferințele, Copy, Feedback, indicatorii, tabelele și reformatarea cu revalidare. Desktopul se extinde și se restrânge. Ambele branduri. |
| Builduri Web și PWA | Typecheck și builduri pentru ambele branduri. În Chrome cu profil Android, aplicația din build a fost deschisă prin workerul activ după reload. Manifestul și rutele AI de probă au răspuns. Resursele API au rămas în afara cache-ului. |
| Teste Web focalizate | 123 de teste trecute pe asistent, rezultate, PWA, navigare și regresiile relevante pentru Informări și Taskuri. Două probe istorice au rămas omise deoarece fixture-urile lor lipsesc. |

Capturile BEFORE/AFTER însoțesc raportul de lucru pentru ambele branduri. Datele și serviciile de probă sunt sintetice și rulează local. Capturile cu viewport micșorat simulează geometria tastaturii. Acceptarea pe dispozitive fizice rămâne etapă distinctă.

## Compatibilitate și revenire

Modificarea este limitată la Web și la documentație. `ChatIcon` oferă pictogramele, iar confirmarea reutilizează `confirmDiscardDraft`. Taskuri și Informări își păstrează interfețele. Contractele API, H1, H2, M1, Executive-only, LEGACY v24, criptarea și retenția salvărilor, registrul financiar, modelul și plafoanele rămân aceleași. Sunt zero tabele, migrări, endpointuri sau apeluri GPT suplimentare. Rule 13, Rule 14 și izolarea instanțelor rămân aplicabile.

Pentru revenirea locală folosește checkpointul AI v2.1. După o eventuală promovare, fallback-ul Development/Test este buildul Web verificat la `8c9bd36c82d02d5880ef53a95f651d493c5fa90a`. Revino doar cu Web și verifică catalogul și actualizarea PWA. Datele salvate și API-ul rămân compatibile. Orice promovare sau rollback hosted urmează autorizarea explicită pentru instanța respectivă.

## Fișiere

- [Panou, composer și ciornă](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/web/src/AiHelpAssistant.tsx) · [Antet și gestionarea salvărilor](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/web/src/AiHelpSavedControls.tsx) · [Stiluri AI](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/web/src/ai-help.css)
- [Pictograme](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/web/src/communications/ChatIcon.tsx) · [Confirmare partajată](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/web/src/NavigationLeaveGuard.tsx) · [Probe UI](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/web/src/AiHelpAssistant.mounted.spec.tsx)
- [Orientare proiect](AI-PROJECT-CONTEXT.md) · [Baseline AI v2.1](AI-ASSISTANT-V21-DEVTEST-RELEASE.md) · [Saved Conversations](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md)
