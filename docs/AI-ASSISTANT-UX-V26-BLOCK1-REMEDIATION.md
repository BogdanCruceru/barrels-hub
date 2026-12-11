# AI Assistant și UX v26 · Blocul 1

Domeniul este calificarea locală, cu date sintetice și transport simulat. Candidatul de pornire al remedierilor finale și fallbackul sunt `1c96c495fa6eeeacf344ddd50787ae4901222c1d`, arbore `cccd697f435186cdd820adf0edf848eda6a61e82`. Raportul independent al acestui candidat furnizează dovezile constatărilor rămase. Candidatul remediat se identifică prin commitul și arborele din manifestul incremental. Verdictul independent și calificarea găzduită au propriile dovezi. Product Owner a închis administrativ FINAL-05 cu statutul **UNKNOWN — INVESTIGATION CLOSED — RESIDUAL RISK ACCEPTED — NON-BLOCKING**.

## Matricea constatărilor

| ID | Cauză și remediere | Verificare locală | Limită rămasă |
| --- | --- | --- | --- |
| H1 | Deciziile de acces și OFF puteau deveni vechi între verificări. Registrul admite pasul la un instantaneu PostgreSQL comun de control și vizibilitate. [Registru](../apps/api/src/ai-help/help-budget.ts) | Două ordini concurente în șase etape, pool-uri independente, redirecționare din alt proces, sesiune expirată, refuz la frontieră. | O schimbare după admitere poate preceda scrierea către serviciul extern. Un commit fără legătură poate refuza conservator tura. |
| H2 | Intrările conversaționale rămân tipizate și minimizate. Sinteza comparativă folosește referințe numerice și proiecții compacte. Filtrele explicite validate se aplică după clear. [Rutare și sinteză](../apps/api/src/ai-help/operational-provider.ts) | Proiecții comparabile sub limita de octeți. Trei rapoarte cu sinteză validată pe fiecare adaptor. Selectori actuali păstrați și ambiguități clarificate local. | Ieșirea reală a modelului se califică în Blocul 2. Cazurile care depășesc limita se restrâng sau rămân incomplete. |
| H3 | Windows acceptă proiecția reală la ambele etape ale sintezei. Linux validează un rezultat final strict după reasoning recunoscut. [Worker Windows](../tools/ai-help/Invoke-AiHelpOpenAI.ps1) · [Contract de decodare](../apps/api/src/ai-help/help-provider.ts) | Fluxul complet cu autorizare, registru și afișare pe ambele adaptoare. Ghid valid, item necunoscut și răspuns incomplet. | Probe simulate. Calificarea legăturii și răspunsului real pe ținta găzduită rămâne separată. |
| M1 | Un raport livrat putea rămâne vizibil după o redirecționare fără schimbarea versiunii generale a contextului. Serviciul revalidează rezultatul semnat prin citirea canonică la redeschidere, focus și refresh periodic. [API](../apps/api/src/ai-help/help.service.ts) · [Panou](../apps/web/src/AiHelpAssistant.tsx) | Un rezultat redirecționat dispare și în timpul afișării progresive. Rezultatele autorizate, ciorna și contextul rămas sunt păstrate. | Detectarea în panoul activ durează până la 30 s plus 8 s pentru verificare când browserul programează normal timerul. Redeschiderea verifică înainte de afișare. Recipisa expiră după o oră. Informația deja citită rămâne cunoscută utilizatorului. |
| M2 | Fallbackul SPA putea răspunde cu HTML pentru JS sau CSS lipsă. Handlerul static răspunde cu 404. [Caddyfile](../Caddyfile) | Caddy cu ambele branduri a verificat JS, CSS, două 404, SPA, service worker și proxy API. PWA a fost verificat de la buildul vechi la cel nou cu cache, ciornă, reîncărcare și sesiune. | Cauza incidentului istoric FINAL-05 rămâne nedeterminată. Verificarea fizică va avea dovezi proprii. |
| M3 | Inbox/Priorități limitează istoricul redirecționărilor la `maxVisible+1` în SQL, cu timeout de 4 s și autorizarea reporterului. [Citirea istoricului](../apps/api/src/audit/audit.service.ts) | Din 1.050 eligibile au fost citite 26 la o limită de 25. Zero rezultate în afara ariei. A fost afișată cererea de restrângere. Dovezile anterioare pentru taskuri, cereri și aprobări rămân aplicabile. | La timeout sau peste limita AI, selecția cere restrângere. |
| M4 | O rezervare întreruptă avea nevoie de evidență durabilă a etapelor. Registrul salvează revendicarea, expedierea posibilă, rezultatul și reconcilierea auditată. [Registru](../apps/api/src/ai-help/help-budget.ts) · [DDL](../apps/api/src/ai-help/hosted-schema-v1.sql) | Pool-uri distincte, duplicat, plafon, oprire, întrerupere, reconciliere și restaurare izolată. | Confirmarea rezultatului furnizorului necesită referință suficientă. Rezervarea incertă rămâne integral angajată până la reconciliere. |
| L1 | Evaluatorul putea persista răspunsuri complete. Proiecția artefactelor permite doar metadatele tehnice și verdictul. [Evaluator](../tools/ai-help/phase3-evaluate.cjs) | Testul introduce valori arbitrare în câmpuri de răspuns și de jurnal și verifică excluderea lor. | Dovezile descriu testele executate și nu substituie readbackul independent. |
| FINAL-05 | Incidentul istoric de încărcare rămâne fără cauză demonstrată. | Comportamentul static și PWA este calificat sintetic. | **UNKNOWN — INVESTIGATION CLOSED — RESIDUAL RISK ACCEPTED — NON-BLOCKING.** Corecția Caddy și verificările standard PWA rămân aplicabile. |

## Expediere și comutator

1. Rezervarea și revendicarea fiecărui pas se serializează pe registrul din instanță. Procesul Windows și conexiunea TLS Linux își confirmă disponibilitatea înaintea admiterii.
2. Registrul salvează `started` și închide tranzacția scurtă de revendicare. Citește vizibilitatea tranzacțiilor de pe primar cu `pg_current_snapshot()`. În intervalul deschis de acest instant, serverul recitește sesiunea, autoritatea și dovezile canonice pentru aria și datele pasului. Data de expirare a sesiunii și a tokenului limitează intervalul.
3. Punctul de admitere este instantaneul MVCC al ultimei instrucțiuni SQL. Aceasta verifică simultan vizibilitatea, identitatea, profilul, pasul revendicat, comutatorul și expunerea registrului. Dacă instantaneul s-a schimbat înaintea admiterii, întoarce refuz și cere o nouă tură inițiată de utilizator. Comutatorul OFF refuză direct. Datele deja citite se folosesc numai când nicio tranzacție nu schimbă vizibilitatea între citiri.
4. Adaptorul trimite imediat după confirmare. Windows scrie `DISPATCH` în canalul anonim, iar Linux face `request.end(bytes)` după TLS. Un refuz înaintea admiterii produce `not_sent`. Un proces întrerupt după `started` poate menține o rezervare incertă. Costul anterior cunoscut, revalidarea finală și refuzul pașilor următori se păstrează.

O revocare, redirecționare sau oprire comisă înaintea ultimei instrucțiuni determină refuzul pasului afectat. Conexiunile de date și registrul trebuie să citească aceeași bază de pe același primar. O tranzacție fără legătură cu asistentul poate schimba instantaneul și produce un refuz conservator. După admitere există o fereastră scurtă până la scriere, inclusiv eventuale întârzieri de planificare. PostgreSQL și furnizorul au frontiere distincte. Revocarea ulterioară poate suprima rezultatul la revalidare dar octeții deja expediați rămân la serviciul extern. Tranzacțiile și lock-urile registrului sunt eliberate înaintea așteptării răspunsului. [Funcțiile PostgreSQL pentru instantanee](https://www.postgresql.org/docs/17/functions-info.html)

Windows folosește custodia DPAPI sub profilul autorizat și trimite către Node un rezultat proiectat, cu reasoning eliminat. Linux acceptă un mesaj final valid sau o singură funcție permisă după itemi de reasoning recunoscuți. Verifică forma, starea, usage și conținutul înainte de orice răspuns. Transporturile folosesc `api.openai.com:443`, TLS validat, GPT-6.2 Sol High, Standard și `store=false`. Timeoutul după expediere păstrează rezervarea, fără retry automat.

## Inventarul egress

| Etapă | Câmpuri permise |
| --- | --- |
| Ghid și numărare ghid | Obiectiv închis, obiective anterioare tipizate, ecran, capabilități autorizate, ID-uri și fapte editoriale din ghidurile aplicației. |
| Numărare și rutare operațională | Domeniu și stare din vocabulare închise, indicii pentru perioade, comparație, clasament și continuare. Selectoarele locale au indicatori de prezență. Argumentele tool-ului acceptă enumuri, opțiuni logice și câmpuri fixe. |
| Numărare și sinteză | Semnale tipizate și fapte autorizate cu ID-uri temporare, valori, unități, eșantioane, ferestre normalizate și direcții/acțiuni aprobate. Decoderul traduce referințele numerice și acceptă numai valorile și combinațiile proiectate. |
| Metadate pe disc | Stare, coduri HTTP, model, referințe tehnice validate, durate, tokeni, estimări, rezultate sintetice ale verificărilor și referințe de reconciliere. |

Întrebarea și istoricul ca text liber, numele, codurile și UUID-urile resurselor, denumirile locațiilor, datele de contact, documentele, notele și conținutul privat rămân în aplicație. Reasoningul și argumentele brute primite de la furnizor rămân în etapa care le primește. Linkurile și numele executanților sunt materializate local din citiri autorizate. Numărarea aplică aceleași proiecții și o rezervă conservatoare de 256 de octeți față de plafonul de intrare estimat. Contorizarea exactă rămâne dovadă a furnizorului.

Parafrazele intră prin categorii de intenție, iar selectorii de locație, divizie, cod de cerere și interval ISO se rezolvă local. Un nume cerut explicit ca filtru în afara vocabularului local disponibil conduce la clarificare. Identificarea executantului din rezultatul permis și filtrul personal rămân disponibile. Când selecția sau contextul nu pot fi încadrate, aplicația poate servi ghiduri sau solicita reformularea fără expediere.

## Dovezi focalizate

| Probă | Baseline local `1c96c495` | Candidat remediat |
| --- | --- | --- |
| Admitere sub revocare și OFF | O expediere simulată în fiecare ordine | Zero expediții în cele două ordini pentru șase etape. Redirecționare comisă de un alt proces și expirarea sesiunii refuzate. Zero scrieri la revocare și OFF în pipe Windows și transportul Linux. |
| Numărare sinteză comparativă, 46 de fapte fără grupuri | 6.263 octeți JSON | 3.182 octeți JSON. |
| Numărare sinteză comparativă, aceleași fapte cu două locații | 6.719 octeți JSON | 3.281 octeți JSON. |
| Sinteză integrată cu PostgreSQL și ambele adaptoare | Validatorul Windows respingea payloadul candidat de sinteză. Decodorul ghidului respingea reasoning plus mesaj. | Trei rapoarte `answered` pe adaptor, toate cu interpretare validată. Numărare de 2.944, 3.064 și 3.080 octeți. Ghidul multi-item a fost afișat. Itemii neașteptați și răspunsurile incomplete au întrerupt fluxul conform stării. |
| Selectori expliciți | Resetarea elimina selecții ale întrebării curente | Filtre autorizate după clear și clarificări pentru locații/divizii necunoscute, nume ambigue, perioade și referințe nerezolvate. |
| Istoric Inbox | 1.050 de rânduri materializate, limită 25 | SQL returnează maximum 26, zero rânduri din afara ariei. Peste limită cere restrângere. |

Limita înaintea numărării sintezei este 3.744 de octeți pentru JSON-ul cererii de numărare. Este o verificare conservatoare separată de plafonul de 4.000 de tokeni de intrare și de rezerva de 116.200.000 nano-USD pentru toată tura operațională. Pe fixture-urile integrate au fost simulați 300 de tokeni de intrare la apel, cu reconciliere de 6.760.000 nano-USD per raport. Costul OpenAI al verificării a fost 0 USD. Rapoartele canonice păstrează faptele și tabelele locale. Furnizorul primește referințe numerice temporare, tupluri compacte pentru valorile și grupurile domeniului, direcțiile comparabile și perechile de recomandare verificate local. Un caz comparativ cu direcții disponibile fără interpretare acceptată rămâne `incomplete`, inclusiv în evaluator.

### Continuări conversaționale H2

Baseline-ul re-review-ului a fost `03a4c77c70866fb6bf1c0b1f42e8f571f9267b9d`, arbore `fc1dc91b952bd974aa73edbd5eda217b4f151363`. Reproducerea integrată pe baseline a folosit autorizarea și catalogul PostgreSQL cu Nord și Sud permise, Vest în afara ariei, și context anterior Nord/luna curentă. Din 41 de probe, 15 au eșuat. Treisprezece cereri care necesitau clarificare au inițiat 13 rezervări și 50 de apeluri simulate. În patru exemple ale defectului, alegerea Vest sau luna viitoare a fost pierdută și s-a citit contextul anterior.

Candidatul rezolvă local selecția înainte de semnalele furnizorului și de rezervare. O continuare neutră reutilizează filtrele autorizate. O selecție recunoscută suprascrie câmpurile relevante ale contextului. Selecția explicită ambiguă, necunoscută, fără acces sau nesuportată primește aceeași clarificare neutră. Interpretarea numelor folosește tokeni, limite de cuvânt și catalogul autorizat. Intervalele folosesc validatorul calendaristic canonic. Doar semnale tipizate ies din aplicație.

| Matrice integrată | Cazuri | Dovadă |
| --- | ---: | --- |
| Selecții autorizate și coordonate, resetare și subiect, interval ISO | 11 | Selecția exactă și aria verificată. |
| Selecții neautorizate, necunoscute, multiple, ambigue sau excluderi | 19 | Clarificare, fără rezultat operațional. |
| Perioade relative, invalide, prea lungi ori ambigue | 17 | Patru intervale exacte și 13 clarificări. |
| Continuări neutre, prioritate, detaliu și restrângere de stare | 9 | Contextul autorizat păstrat, inclusiv la o rutare simulată divergentă. |
| **Total** | **56** | **56 PASS. 32 de clarificări cu zero apeluri și zero rezervări.** |

Două regresii focalizate ale raportului comparativ schimbă selecția din Nord în Sud printr-o continuare, cu două perioade. Interpretarea validată duce la `answered`, iar lipsa interpretării la `incomplete`. Proiecția rămâne sub 3.744 de octeți în etapa de numărare și exclude textul liber, numele locațiilor și ID-urile locale. Testele incluse folosesc exclusiv transporturi simulate.

## Jurnal, retenție și acces

`counting` rezervă costul complet, iar `claimed` revendică un pas. `started` precedă scrierea și marchează așadar posibilitatea expediției. `not_sent` înregistrează refuzul confirmat și cost zero pentru pas. `settled` închide costul cunoscut, iar `unknown` păstrează întreaga rezervă și blochează încercările noi ale aceluiași cont până la reconciliere.

Registrul păstrează metadatele necesare plafonului cumulativ și auditului. Accesul este limitat rolului backend al registrului și operatorului. Exporturile temporare de calificare pot avea o retenție de 90 de zile după acceptarea independentă. Orice retenție viitoare a registrului trebuie să păstreze sumele istorice, dovezile și rezervările conform politicii aprobate. Nicio întrebare sau conversație completă nu face parte din registru ori din dovezile transferabile.

[Planul Development/Test, migrarea și runbookul de reconciliere](AI-ASSISTANT-UX-V26-DEVTEST-BLOCK2.md)
