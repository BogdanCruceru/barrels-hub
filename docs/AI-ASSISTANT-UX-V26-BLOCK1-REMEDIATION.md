# AI Assistant și UX v26 · Blocul 1

Domeniul este calificarea locală, cu date sintetice și transport simulat. Candidatul de pornire și fallbackul sunt `5761f49008f4684ab3e86bcfbe31aed280ebd36b`, arbore `626402050f9dfb8783aa010d99912d047bcf2bae`. Raportul independent aferent baseline-ului furnizează dovezile H1–H3, M1–M4 și L1. Candidatul remediat se identifică prin commitul și arborele din manifestul incremental. Verdictul independent și calificarea găzduită au propriile dovezi. FINAL-05 rămâne `UNKNOWN`.

## Matricea constatărilor

| ID | Cauză și remediere | Verificare locală | Limită rămasă |
| --- | --- | --- | --- |
| H1 | O revendicare putea întârzia expedierea după un control de acces anterior. Ambele adaptoare așteaptă dovada proaspătă de acces și comutatorul registrului după revendicare și pregătirea transportului. [Serviciul operațional](../apps/api/src/ai-help/operational-questions.ts) · [Ghidul conversațional](../apps/api/src/ai-help/help-questions.ts) | Revocare sau redirecționare în așteptarea revendicării, oprire la pregătirea sintezei, revocare după trimitere. Expedițiile simulate ale pasului refuzat sunt zero. | Există o fereastră între terminarea ultimei citiri a fiecărei autorități și scrierea către serviciul extern. |
| H2 | Intrările conversaționale libere puteau ajunge la furnizor. Ghidul și citirea operațională trimit proiecții tipizate după interpretare locală. [Rutare și sinteză](../apps/api/src/ai-help/operational-provider.ts) · [Ghiduri și limite](../apps/api/src/ai-help/help-provider.ts) | Markeri sintetici verificați în numărare, rutare și sinteză. Au trecut parafrazele, continuările, clasamentele, rapoartele și atribuirea locală a executantului din cazurile testate. | Întrebările cu selectoare explicite nerezolvate pot cere clarificare. Calificarea cu modelul real se efectuează în Blocul 2. |
| H3 | Transportul Windows era singura opțiune. Backendul Linux folosește un adaptor Node la destinație fixă și un pool dedicat registrului din baza aceleiași instanțe. [Transport Linux](../apps/api/src/ai-help/hosted-help-transport.ts) · [Configurație](../apps/api/src/ai-help/hosted-help-config.ts) | Imagine Linux și transport simulat. Endpoint, TLS, respingerea redirectului, timeoutul, limitele și configurația validate. Windows folosește canalul anonim existent. | Proiectul, identitatea serviciului, TLS și răspunsul real autorizat se verifică separat în mediul exact. |
| M1 | Un raport livrat putea rămâne vizibil după o redirecționare fără schimbarea versiunii generale a contextului. Serviciul revalidează rezultatul semnat prin citirea canonică la redeschidere, focus și refresh periodic. [API](../apps/api/src/ai-help/help.service.ts) · [Panou](../apps/web/src/AiHelpAssistant.tsx) | Un rezultat redirecționat dispare și în timpul afișării progresive. Rezultatele autorizate, ciorna și contextul rămas sunt păstrate. | Detectarea în panoul activ durează până la 30 s plus 8 s pentru verificare când browserul programează normal timerul. Redeschiderea verifică înainte de afișare. Recipisa expiră după o oră. Informația deja citită rămâne cunoscută utilizatorului. |
| M2 | Fallbackul SPA putea răspunde cu HTML pentru JS sau CSS lipsă. Handlerul static răspunde cu 404. [Caddyfile](../Caddyfile) | Caddy cu ambele branduri a verificat JS, CSS, două 404, SPA, service worker și proxy API. PWA a fost verificat de la buildul vechi la cel nou cu cache, ciornă, reîncărcare și sesiune. | Cauza incidentului istoric FINAL-05 rămâne nedeterminată. Verificarea fizică va avea dovezi proprii. |
| M3 | Citirile puteau încărca seturi mari înainte de aplicarea filtrelor. Limitele și filtrele SQL completează predicatele canonice pentru taskuri, cereri, Inbox și aprobări. [Repository](../apps/api/src/work-requests/work-requests.repository.ts) · [Date operaționale](../apps/api/src/ai-help/operational-data.ts) | 1.050 de taskuri și 1.050 de cereri vechi, selecție îngustă completă, scope-uri suprapuse, o aprobare asociată autorizată și niciun rezultat în afara ariei permise. PERF-01 a trecut cu fixture-ul original. | Citirile directe peste 1.000 de rezultate solicită restrângerea. Rapoartele agregă în baza de date și termină în mod controlat la timeout. |
| M4 | O rezervare întreruptă avea nevoie de evidență durabilă a etapelor. Registrul salvează revendicarea, expedierea posibilă, rezultatul și reconcilierea auditată. [Registru](../apps/api/src/ai-help/help-budget.ts) · [DDL](../apps/api/src/ai-help/hosted-schema-v1.sql) | Pool-uri distincte, duplicat, plafon, oprire, întrerupere, reconciliere și restaurare izolată. | Confirmarea rezultatului furnizorului necesită referință suficientă. Rezervarea incertă rămâne integral angajată până la reconciliere. |
| L1 | Evaluatorul putea persista răspunsuri complete. Proiecția artefactelor permite doar metadatele tehnice și verdictul. [Evaluator](../tools/ai-help/phase3-evaluate.cjs) | Testul introduce valori arbitrare în câmpuri de răspuns și de jurnal și verifică excluderea lor. | Dovezile descriu testele executate și nu substituie readbackul independent. |
| FINAL-05 | Incidentul istoric de încărcare rămâne fără cauză demonstrată. | Comportamentul static și PWA este calificat sintetic. | `UNKNOWN` până la obținerea dovezii legăturii cauzale. |

## Expediere și comutator

1. Rezervarea completă și revendicarea fiecărui pas se serializează pe registrul din instanță. Pregătirea procesului Windows sau negocierea TLS pe Linux precedă semnalul de trimitere.
2. Adaptorul așteaptă persistarea marcajului `started`. Serverul reverifică bugetul și comutatorul, sesiunea și autoritatea. Recitește dovada pentru contextul unei cereri și pentru setul operațional folosit la sinteză.
3. Adaptorul trimite imediat după confirmare. Frontiera locală este scrierea `DISPATCH` în canalul anonim Windows sau `request.end(bytes)` după TLS pe Linux. O oprire înaintea acelei scrieri poate fi consemnată `not_sent`. Un proces întrerupt după `started` se tratează conservator până la verificare.
4. Numărarea, generarea și sinteza reconciliază fiecare pas. La final, o nouă verificare a accesului ține în aplicație rezultatele care au pierdut autorizarea.

Verificările sunt citiri proaspete făcute după așteptarea registrului. PostgreSQL și furnizorul au frontiere de execuție distincte. Revocarea după inițiere blochează afișarea dacă este detectată la validare, iar octeții trimiși rămân la serviciul extern. Tranzacțiile și lock-urile registrului se închid înaintea așteptării răspunsului.

Windows preia cheia din custodia DPAPI sub profilul autorizat. Procesul PowerShell pregătește cererea în memorie și așteaptă semnalul din pipe. Linux citește secretul din configurarea backendului și validează certificatul TLS pentru `api.openai.com:443`. Ambele căi folosesc modelul GPT-6.2 Sol, effort High, Standard și `store=false`. Timeoutul după expediere păstrează rezervarea, fără retry automat.

## Inventarul egress

| Etapă | Câmpuri permise |
| --- | --- |
| Ghid și numărare ghid | Obiectiv închis, obiective anterioare tipizate, ecran, capabilități autorizate, ID-uri și fapte editoriale din ghidurile aplicației. |
| Numărare și rutare operațională | Domeniu și stare din vocabulare închise, indicii pentru perioade, comparație, clasament și continuare. Selectoarele locale au indicatori de prezență. Argumentele tool-ului acceptă enumuri, opțiuni logice și câmpuri fixe. |
| Numărare și sinteză | Semnale tipizate și fapte autorizate cu ID-uri temporare, valori, unități, eșantioane, ferestre normalizate și direcții/acțiuni aprobate. Formatul rezultatului limitează referințele la faptele proiectate. |
| Metadate pe disc | Stare, coduri HTTP, model, referințe tehnice validate, durate, tokeni, estimări, rezultate sintetice ale verificărilor și referințe de reconciliere. |

Întrebarea și istoricul ca text liber, numele, codurile și UUID-urile resurselor, denumirile locațiilor, datele de contact, documentele, notele și conținutul privat rămân în aplicație. Reasoningul și argumentele brute primite de la furnizor rămân în etapa care le primește. Linkurile și numele executanților sunt materializate local din citiri autorizate. Numărarea aplică aceleași proiecții și o rezervă conservatoare de 256 de octeți față de plafonul de intrare estimat. Contorizarea exactă rămâne dovadă a furnizorului.

Parafrazele intră prin categorii de intenție, iar selectorii de locație, divizie, cod de cerere și interval ISO se rezolvă local. Un nume cerut explicit ca filtru în afara vocabularului local disponibil conduce la clarificare. Identificarea executantului din rezultatul permis și filtrul personal rămân disponibile. Când selecția sau contextul nu pot fi încadrate, aplicația poate servi ghiduri sau solicita reformularea fără expediere.

## Jurnal, retenție și acces

`counting` rezervă costul complet, iar `claimed` revendică un pas. `started` precedă scrierea și marchează așadar posibilitatea expediției. `not_sent` înregistrează refuzul confirmat și cost zero pentru pas. `settled` închide costul cunoscut, iar `unknown` păstrează întreaga rezervă și blochează încercările noi ale aceluiași cont până la reconciliere.

Registrul păstrează metadatele necesare plafonului cumulativ și auditului. Accesul este limitat rolului backend al registrului și operatorului. Exporturile temporare de calificare pot avea o retenție de 90 de zile după acceptarea independentă. Orice retenție viitoare a registrului trebuie să păstreze sumele istorice, dovezile și rezervările conform politicii aprobate. Nicio întrebare sau conversație completă nu face parte din registru ori din dovezile transferabile.

[Planul Development/Test, migrarea și runbookul de reconciliere](AI-ASSISTANT-UX-V26-DEVTEST-BLOCK2.md)
