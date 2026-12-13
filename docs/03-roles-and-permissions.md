# Roluri și permisiuni

## Autorizare AI v3 și Share Target

General Availability este disponibilă conturilor active și autentificate. H1 verifică identitatea instanței și autorizarea canonică la citire și înainte de expediere. H2 limitează contextul la proiecțiile aprobate, filtrează secretele și tratează instrucțiunile din date ca text. M1 revalidează identitatea, selecția și datele pentru afișare sau continuare. Management Scopes și permisiunile individuale se aplică pentru fiecare consultare. Rapoartele formale și AI Analytics rămân Executive-only. Conținutul conversațiilor Task poate fi proiectat numai când participarea și politica instanței îl permit. Se aplică Rule 14 în Client Production. [Proiecții, autorizare și controlul surselor](AI-ASSISTANT-V3-LOCAL.md)

Share Target solicită o sesiune verificată pentru contul care a primit lotul. Logoutul și schimbarea contului invalidează loturile anterioare. Destinația recitește drepturile curente pentru atașamente și publicare, inclusiv în conversația Task. [Recepție și trimitere](PWA-SHARE-TARGET.md#recepție-și-trimitere)

## Autorizare și confidențialitate AI v2.2

H1, H2 și M1, filtrarea canonică și minimizarea datelor se aplică la fiecare operație AI. Rapoartele formale și AI Analytics sunt Executive-only, cu pragurile de confidențialitate existente. Feedbackul și analytics nu accesează transcriptul și nu sunt folosite la evaluarea angajaților. Copierea urmează eligibilitatea conținutului.

Numai proprietarul activ poate lista, deschide, actualiza sau șterge salvările proprii. Revalidează accesul și ascunde conținutul care nu poate fi confirmat. Preferințele sunt private. Un cont dezactivat pierde accesul prin autorizarea canonică. Rule 14 guvernează verificările Client Production.

Feedbackul și metadatele de calitate au o retenție de 90 de zile. Saved Conversations expiră la 90 de zile de la ultima salvare explicită, cu maximum 30 de conversații per cont și 12 schimburi per salvare. Product Owner a confirmat pentru Client Production autoritatea de prelucrare, informarea utilizatorilor și păstrarea preferințelor până la resetare sau închiderea definitivă a contului. Commercial cere confirmarea autorității, DPA, transferurilor, retenției, informării și limitelor de divulgare înaintea prelucrării datelor reale ale viitorilor clienți. [Procedurile de retenție și restore](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md#retenție-restore-și-rollback)

## UX v26 — Autoritate managerială

Verificarea backend se face pentru operația curentă și ținta exactă. **`Role != Location access != Membership != Management Scope`**. Rolul permite tipul autorității. Accesul explicit delimitează locațiile. Membership stabilește eligibilitatea de a primi lucrări, iar management scope stabilește aria managerială. Accesul gol nu acordă acces global.

| Rol sau context | Atribuire directă a problemei | Triaj descentralizat |
| --- | --- | --- |
| STAFF și roluri fără grant managerial aplicabil | Raportare normală în locațiile accesibile | Conform politicii proprii a raportorului, fără acțiune managerială de triaj |
| DIVISION_MANAGER | Opțională, selectată implicit în formularul nou, pe perechea exactă locație–divizie activă cu grant aplicabil | Probleme independente rutate către perechea gestionată |
| LOCATION_MANAGER | Obligatorie unde există autoritate pe locație și executanți eligibili | Probleme din locația gestionată și accesibilă |
| EXECUTIVE_MANAGER | Obligatorie unde accesul explicit și eligibilitatea permit | Probleme în locațiile accesibile, conform politicii operației |
| Roluri manageriale combinate | Reuniunea granturilor complete, fiecare verificat la propria țintă | O singură vizibilitate și acțiune pentru același Request când granturile se suprapun |

Lipsa executanților confirmată de backend permite raportarea normală. Asocierea Location–Division și entitățile trebuie să fie active pentru eligibilitatea nouă. Managerul Financiar Contabil cu grant în A și Location Manager în B are autoritate pentru Tehnic în B dacă echipa este eligibilă. Accesul la A și autoritatea integrală din B nu acordă drepturi pentru Tehnic în A.

Divizia de triaj este opțională pentru raportarea normală. Fără rută, triajul rămâne la Executive și Location Manager conform accesului. Pentru rută activă, Division Manager poate tria cu scope exact. Redirecționarea cere autoritate curentă asupra sursei și o destinație activă asociată aceleiași locații. Noua rută decide accesul prin triaj. Raportorul și ceilalți actori își păstrează granturile independente valabile. Atașamentele `REPORT` urmează citirea autorizată a Requestului înainte de emiterea unui nou URL. URL-urile deja emise își păstrează durata de valabilitate.

Revocările sunt verificate prin starea curentă inclusiv în sesiuni existente. RESOLVE cere executantul, starea, versiunea, termenul, regulile aprobărilor și accesul curent al executantului la locație în tranzacție. Politicile de Task, reatribuire, self-review, autoatribuire, Approval Requests, linked approvals, Sugestii și Informări se aplică separat.

Administrarea și rapoartele Executive-only mențin propriile controale backend. Rezumatul administrativ distinge accesul, eligibilitatea, granturile configurate și efectul lor operațional pentru acțiunile proiectate. Acesta nu acordă un drept universal asupra Taskurilor. Rolurile funcționale și speciale sunt păstrate, inclusiv `DEPARTMENT_MANAGER`. [Proiectare](04-system-design.md#ux-v26--cereri-autoritate-și-administrare) · [Decizii aprobate](09-business-decisions.md#ux-v26--decizii-aprobate)

## Informări în Release B

Orice coleg activ poate selecta destinatari activi din aceeași instanță. API-ul verifică participarea activă pentru istoric, listă, fișiere și emiterea URL-urilor semnate. Numai creatorul activ poate adăuga participanți sau vedea starea individuală a citirii. Fiecare participant își actualizează propriile preferințe și progres. Rolul Executive, Membership, Management Scope și accesul la Rapoarte nu acordă acces implicit la conversație. Producerea și livrarea notificărilor verifică eligibilitatea destinatarului. Se păstrează regula 14 pentru Client Production, inclusiv verificarea efectelor secundare ale citirilor. [Modelul și autorizarea Informărilor](RELEASE-B-INFORMARI-v23.md#date-și-autorizare)

## Verificarea permisiunilor în Client Production

Regula 14 limitează verificarea standard la citirea configurației, accesului autorizat și datelor existente. Nu crea identități, apartenențe, arii manageriale sau înregistrări operaționale pentru testare. Orice excepție necesită aprobarea distinctă, explicită și prealabilă a Product Owner. [Reguli permanente](../AGENTS.md#simplicity-first--proportionate-risk)

## 1. Model de autorizare

Accesul este determinat de:

`permisiune + scop organizațional + relația cu înregistrarea`

Exemple:

- un angajat poate vedea sesizările create de el;
- un tehnician poate vedea taskurile asignate lui sau echipei sale;
- un manager poate vedea sesizările locației sale;
- conducerea poate vedea toate locațiile autorizate;
- un furnizor extern vede numai taskurile repartizate organizației sale.

Rolurile nu sunt folosite ca simple etichete globale.

## 2. Scopuri de acces

| Scop | Descriere |
|---|---|
| `OWN` | Înregistrări create de utilizator sau asignate lui. |
| `TEAM` | Înregistrările echipelor din care face parte. |
| `LOCATION` | O locație. |
| `LOCATION_SET` | Un set explicit de locații. |
| `DIVISION` | Toate locațiile dintr-o divizie. |
| `DEPARTMENT` | Un departament dintr-o locație. |
| `ORGANIZATION` | Toate locațiile organizației. |
| `EXTERNAL_ASSIGNMENT` | Numai înregistrările repartizate furnizorului extern. |

## 3. Roluri confirmate și profiluri de acces

| Rol Barrels | Profil inițial propus | Scope uzual |
|---|---|---|
| Executive Manager | Conducere operațională | Organizație |
| Division Manager | Manager multi-locație | Divizie |
| Location Manager | Manager locație | Locație |
| Department Manager | Manager departament | Departament |
| Staff | Angajat operațional | Propriu + locație limitată |
| Cashier | Angajat operațional/casierie | Propriu + locație limitată |
| Warehouse Staff | Executant depozit | Echipă/departament |
| Accounting | Specialist financiar | Organizație sau set de locații |
| Technical | Executant tehnic | Echipă + locații asignate |
| Marketing | Specialist marketing | Organizație sau set de locații |
| External Partner | Furnizor extern | Numai asignări externe |

Rolurile nu codifică direct toate drepturile. Ele sunt compuse din permisiuni atomice și scope, astfel încât același rol să poată avea acces diferit în locații diferite.

## 4. Profiluri operaționale folosite în matrice

| Rol | Responsabilitate principală |
|---|---|
| Angajat | Raportează și urmărește propriile sesizări. |
| Manager locație | Triază, repartizează, verifică și monitorizează locația. |
| Dispecer central | Gestionează cozi și repartizări pentru mai multe locații. |
| Executant/tehnician | Lucrează taskurile atribuite. |
| Operațiuni centrale | Monitorizează și intervine la nivel organizațional. |
| Administrator | Configurează utilizatori, roluri și module. |
| Auditor/Conducere | Citește date, audit și rapoarte fără modificări operaționale. |
| Furnizor extern | Lucrează numai taskurile repartizate lui. |

## 5. Matrice inițială

Legenda: `P` permis, `S` permis numai în scop, `-` nepermis.

| Acțiune | Angajat | Manager | Dispecer | Executant | Operațiuni | Admin | Auditor | Furnizor |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Creează sesizare | P | P | P | P | P | P | - | S |
| Citește sesizare | S | S | S | S | S | P | S | S |
| Triază | - | S | S | - | S | P | - | - |
| Schimbă prioritatea | - | S | S | - | S | P | - | - |
| Repartizează echipă | - | S | S | - | S | P | - | - |
| Recomandă responsabil | S | S | S | S | S | P | - | - |
| Atribuie direct responsabil | - | - | - | - | S | P | - | - |
| Aprobă recomandare de atribuire | - | - | - | - | S | P | - | - |
| Creează task | - | S | S | S | S | P | - | - |
| Preia task | - | S | S | S | S | P | - | S |
| Actualizează task | - | S | S | S | S | P | - | S |
| Marchează rezolvat | - | S | S | S | S | P | - | S |
| Verifică rezolvarea | - | S | S | - | S | P | - | - |
| Redeschide | S | S | S | - | S | P | - | - |
| Anulează | - | S | S | - | S | P | - | - |
| Exportă | - | S | S | - | S | P | S | - |
| Configurează modul | - | - | - | - | - | P | - | - |
| Citește audit | - | S | S | - | S | P | S | - |

Matricea este o bază de lucru, nu configurația finală.

## 6. Permisiuni atomice propuse

- `incidents.create`;
- `incidents.read`;
- `incidents.triage`;
- `incidents.assign`;
- `incidents.change_priority`;
- `incidents.resolve`;
- `incidents.verify`;
- `incidents.close`;
- `incidents.reopen`;
- `incidents.cancel`;
- `incidents.export`;
- `approvals.submit`;
- `approvals.read`;
- `approvals.decide`;
- `suggestions.submit`;
- `suggestions.review`;
- `tasks.create`;
- `tasks.read`;
- `tasks.assign`;
- `assignments.propose`;
- `assignments.approve`;
- `assignments.reject`;
- `tasks.update`;
- `tasks.complete`;
- `tasks.cancel`;
- `comments.create`;
- `attachments.create`;
- `audit.read`;
- `module_config.read`;
- `module_config.write`;
- `module_config.publish`;
- `users.manage`;
- `roles.manage`;
- `locations.manage`.

## 7. Reguli de securitate

În implementarea curentă, permisiunea `users.manage` este disponibilă numai pentru Executive Manager. Ecranul de administrare permite gestionarea rolurilor, locațiilor, stării contului și resetării credențialelor. Schimbările sunt persistate și auditate; protecția este aplicată atât în interfață, cât și în API.

- administratorii folosesc autentificare multifactor;
- autentificarea cu PIN este limitată la conturile configurate explicit și este protejată prin throttling și blocare temporară;
- sesiunile pot fi revocate central;
- conturile inactive nu pot autentifica;
- atașamentele sunt accesate prin linkuri temporare;
- fiecare query operațional aplică scopul de acces;
- operațiunile administrative sensibile solicită reconfirmare;
- exporturile sunt auditate;
- schimbarea rolurilor și permisiunilor este auditată;
- furnizorii externi nu văd comentarii interne marcate ca private;
- datele nu sunt șterse definitiv prin interfața operațională;
- politicile la nivel de rând din baza de date pot fi folosite ca protecție suplimentară, nu ca unic mecanism de autorizare.
