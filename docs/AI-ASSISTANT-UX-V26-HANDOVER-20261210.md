# Handover AI Assistant — UX v26 · 10 decembrie 2026

AI Assistant continuă pe `codex/report-track-ai-assistant`, HEAD observat `d6b566172a04a2c3b15416716ab5a418bd570a2e`, worktree separat `report-track-ai-assistant/barrels-hub`, laborator propriu pe `127.0.0.1:55320`. Inventarul a observat șase modificări necomise în componentele AI și runnerul propriu, păstrate intacte. Prezentul close-out nu integrează branch-urile.

| Țintă de referință | Baseline acceptat Web/API |
| --- | --- |
| Development/Test, baza recomandată pentru viitoare calificări | `bf0b346a54305fd3e0c5c183a7e4082c7f683040` |
| Commercial | `ac182a3ddf51ae191ec8caf76da4b6d0f455be99` |
| Client Production | `deda110a861dbb46115435090d527bb86e252859` |

Păstrează LEGACY v24, ledger 1–24, diferențele de profil ale instanței și fallbackurile lor separate. [Registrul complet](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines)

## Contracte și date

- Folosește autorizarea backend per operație și entitate. Backendul verifică utilizatorul activ, accesul explicit la locație, rolurile, memberships și management scopes curente. Filtrează datele autorizate înaintea transmiterii oricărui conținut către furnizorul AI. Păstrează caracterul privat al Informărilor pe bază de participare, autorizarea atașamentelor, separarea ciornelor și aplicarea revocărilor în sesiuni deschise.
- `problemAssignmentOptionsSchema`, opțiunile de executanți, `submissionMode`, `triageDivisionId`, `problemTriageCommandSchema`, `includeAuthority=1` pentru proiecția administrativă și capabilitățile `scoped-report-assignment-v1` și `routed-problems-v1` sunt contracte explicite. Păstrează separarea raportare/atribuire, validarea executorului și termenului și reconcilierea identică pe idempotency. Pentru redirecționare, verifică autoritatea sursei și accesul din noua rută. Rezumatele AI trebuie să folosească exact același filtru de Request și atașament.
- Păstrează autorizarea curentă a RESOLVE, restul regulilor Task, aprobările și self-review. Respectă Inbox/outbox, eligibilitatea Push și deduplicarea. Un răspuns AI sau o proiecție administrativă nu reprezintă un grant. Păstrează limitele Executive-only, explică rezultatele incerte și lasă comenzile de scriere pe fluxurile autorizate. [Autorizare UX v26](03-roles-and-permissions.md#ux-v26--autoritate-managerială)

## Fișiere comune divergente

Baza comună a branch-urilor Development/Test UX v26 și AI este `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d`. Intersecția căilor modificate în commiturile de după această bază are **șase fișiere** la HEAD-urile observate. Inventarul anterior de 24 a rămas un reper istoric. O comparație cu portările Commercial sau Client folosește o bază mai veche și include divergența de istoric. Recalculează setul exact la integrare.

| Fișier | Control pentru integrare |
| --- | --- |
| `apps/api/src/work-requests/attention-overview.service.ts` | Menține filtrarea, numărătoarea și deduplicarea Inbox. |
| `apps/api/src/work-requests/work-requests.repository.ts` | Menține predicatul de autorizare, revocarea și PERF-01. |
| `apps/api/src/work-requests/work-requests.service.ts` | Păstrează asignarea și triajul tranzacțional, idempotency și RESOLVE. |
| `apps/web/src/api.ts` | Păstrează capabilitățile și reconcilierea Web/API cu sesiune regenerabilă. |
| `apps/web/src/AppShell.tsx` | Păstrează navigarea, Admin, Informări și PWA. |
| `packages/contracts/src/index.ts` | Menține validarea și enum-urile fără extinderea implicită a drepturilor. |

## Strategie pentru etapa separată

1. Reconfirmă starea ambelor branch-uri și compară din baza comună exactă. Păstrează lucrările necomise în worktree-urile lor. Pregătește un branch de integrare separat după autorizare, pornind de la baseline-ul operațional verificat.
2. Integrează explicit contractele și predicatele comune, cu review pentru fiecare coliziune. Reutilizează capabilitățile și serviciile backend pentru datele folosite de AI. Testează sintetic revocarea, expunerea între locații, granturile suprapuse, documentele, participanții, lipsa unui grant și volumele/pollingul.
3. Reutilizează dovezile Slice 1–4 pentru comportamentul neschimbat, checkpointurile și fallbackurile pentru compatibilitate. Testează separat interacțiunea AI cu autorizarea, providerul, retenția și datele transmise. Orice nevoie de migrare sau de schimbare a autorității are evaluare proprie. [Dovezi reutilizabile](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md) · [Compatibilitate](RELEASE-ROLLBACK.md#ux-v26-release-fără-migrare)
