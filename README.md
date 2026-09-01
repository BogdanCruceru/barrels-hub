# Barrels Hub

Platformă operațională modulară pentru locațiile Barrels.

## Stadiul curent

Primul increment funcțional pentru modulul **Taskuri & sesizări** este implementat. Include autentificare prin nume de utilizator și PIN, acces limitat pe locație, cele trei tipuri de cerere confirmate, recomandarea unui responsabil, inboxul de aprobare, atribuirea directă pentru Executive/Division Manager, generarea taskului, alerte pentru executant, confirmarea preluării, lucru, blocare, reluare și rezolvare, notificări manageriale, confirmarea și închiderea sau redeschiderea rezolvării, audit și idempotency la creare.

Interfața este o aplicație React mobile-first instalabilă ca PWA, iar API-ul este un monolit modular NestJS. Sesizările, taskurile, notificările, auditul, evenimentele outbox și utilizatorii sunt persistate într-o schemă PostgreSQL creată automat. Dezvoltarea locală folosește PGlite, iar deploymentul poate folosi un server PostgreSQL prin `DATABASE_URL`.

Zona comună **Administrare → Utilizatori și acces** este disponibilă exclusiv pentru Executive Manager. Aceasta permite crearea conturilor, activarea/dezactivarea, stabilirea rolurilor și locațiilor accesibile, precum și resetarea PIN-ului. Dezactivarea și orice modificare de acces sunt auditate; un Executive Manager nu își poate dezactiva propriul cont și nu își poate elimina propriul rol administrativ.

## Rulare locală

Este necesar Node.js și pnpm.

La prima pornire se creează automat baza locală în `data/pglite`; datele rămân disponibile după repornirea API-ului.

```powershell
pnpm install
pnpm dev
```

Pentru un server PostgreSQL complet, pornește serviciul din `compose.yaml` și configurează:

```env
DATA_STORE=postgres
DATABASE_URL=postgresql://barrels:barrels_dev@localhost:5432/barrels_hub
```

`BLOCKAGE_INITIAL_REVIEW_HOURS` este o configurare non-secretă pentru termenul inițial de
reevaluare al unui blocaj. Valoarea implicită este `2`, exprimată în ore calendaristice/elapsed;
o valoare furnizată explicit trebuie să fie un număr pozitiv.

Aplicația web pornește implicit la `http://localhost:5173`, iar API-ul la `http://localhost:3000/api/v1`.

Conturile demo sunt dezactivate implicit. Ele pot fi activate numai explicit, cu
`DEMO_USERS_ENABLED` activat și `NODE_ENV` setat la `development` sau `test`. Orice încercare de
activare într-un alt mediu oprește pornirea API-ului înainte de inserarea conturilor.

Conturi demo exclusiv locale când această configurare este activă:

- Executive Manager: nume utilizator `executive.manager`, PIN `1357`;
- Division Manager: nume utilizator `division.manager`, PIN `1470`;
- Location Manager Barrels Pub: nume utilizator `manager.pub`, PIN `2580`;
- Location Manager Restaurant Nava: nume utilizator `manager.nava`, PIN `3690`;
- Staff: nume utilizator `staff.pub`, PIN `2468`;
- responsabil tehnic: nume utilizator `tehnic.pub`, PIN `3579`.

Aceste valori sunt date demo locale și nu sunt precompletate în interfața de autentificare.

`JWT_SECRET` este obligatoriu în afara mediilor `development` și `test`. Valoarea explicită trebuie
să aibă minimum 32 de octeți UTF-8 și nu poate conține spații la început/sfârșit sau caractere de
control. API-ul refuză pornirea când această configurare lipsește sau este invalidă.

Verificări disponibile:

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Testul de integrare pentru baza curată folosește exclusiv
`BH103_CLEAN_START_POSTGRES_URL`. Ținta trebuie să fie o bază locală, cu nume explicit de test;
testul creează și șterge numai o bază copil cu nume generat. Testul este omis când variabila dedicată
lipsește și nu folosește `DATABASE_URL` din mediul procesului.

## Ipoteze tehnice curente

- interfață angajat și manager: React, mobile-first, instalabilă ca PWA;
- API: NestJS/TypeScript, organizat ca monolit modular;
- bază de date: PostgreSQL;
- fișiere: storage compatibil S3;
- joburi asincrone și remindere: coadă de mesaje, inițial pe Redis;
- aplicația nativă și GPS-ul de fundal sunt etape ulterioare.

## Documente

1. [Scopul MVP](docs/01-mvp-scope.md)
2. [Domeniu și workflow-uri](docs/02-domain-and-workflows.md)
3. [Roluri și permisiuni](docs/03-roles-and-permissions.md)
4. [Arhitectura sistemului](docs/04-system-design.md)
5. [Ecrane și experiență utilizator](docs/05-ui-spec.md)
6. [Backlog de implementare](docs/06-mvp-backlog.md)
7. [Planul pilotului](docs/07-pilot-plan.md)
8. [Primul increment de cod](docs/08-first-code-increment.md)
9. [Decizii de business confirmate](docs/09-business-decisions.md)
10. [Publicare pentru testare externă](docs/10-external-test-deployment.md)
11. [Generic Web Push](docs/11-generic-web-push.md)

## Principii acceptate

- O sesizare descrie o problemă; un task descrie o acțiune de rezolvare.
- O sesizare poate genera zero, unul sau mai multe taskuri.
- Modulul primește trei tipuri de cerere: problemă, aprobare și sugestie; acestea au workflow-uri distincte.
- Orice schimbare importantă este auditabilă.
- Configurarea din administrare este controlată și versionată.
- Rolurile sunt completate de un scop: propriu, echipă, locație sau organizație.
- AI-ul recomandă în MVP; regulile de business și oamenii decid.
- Primul increment este un flux vertical complet, nu un set de ecrane neconectate.
