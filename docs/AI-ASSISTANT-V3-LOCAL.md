# AI v3 — Intelligent Database Assistant

**Implementare și calificare locală pentru Instructor Review · 13 decembrie 2026**

## Domeniul candidatului

Ramura `codex/ai-v3-intelligent-database` pornește din `e9aded80399fea62ba23bd18c23cf33952934f32`, cu același arbore de aplicație ca AI v2.2 Development/Test. Calificarea fizică 59/59 aparține release-ului AI v2.2 și este consemnată în documentația PR #21, commitul documentar `fb38d5bb2f53199c22e17f4267506cc5068a6731`.

| Instanță | API acceptat | Web acceptat | Plafon UTC |
| --- | --- | --- | --- |
| Development/Test | `8c9bd36c82d02d5880ef53a95f651d493c5fa90a` | `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c` | 5 USD/zi, 20 USD/lună |
| Commercial | `af43899aeb066eb1ed80b80a25079cea1309e5db` | același SHA | 5 USD/zi, 20 USD/lună |
| Client Production | `74ae849eee68e1a1eb57ec143ea40371fa6209f5` | același SHA | 5 USD/zi, 50 USD/lună |

Toate cele trei instanțe rămân pe AI v2.2. Release-ul Web ulterior din Development/Test a adăugat Share Target v1 la `ef2600ea9b32bb5b6f8315ee70763953b6873b42`. AI v3 se activează local cu `AI_HELP_V3_ENABLED=true`, profilul Windows Development/Test, PostgreSQL loopback cu marker sintetic și constrângerea de registru validată. Transportul hosted păstrează politica AI v2.2. Rule 14 și izolarea instanțelor rămân obligatorii. FINAL-05 rămâne CLOSED — NON-BLOCKING.

## Citiri și răspunsuri

| Instrument GPT | Citiri și limită de autorizare |
| --- | --- |
| `read_operational` | Taskuri, Cereri, decizii, Workload, Inbox de acțiuni, locații și divizii din catalogul canonic. Poate relua o sublistă completă, poate consulta celelalte locații autorizate și poate lista opțiunile de atribuire și rolurile într-o locație prin serviciul de Cereri. Eligibilitatea de atribuire se interpretează separat de aria managerială. |
| `read_operational_details` | Descrieri, blocaje, rezolvări, verificări, corecții și istoric pentru elemente dintr-o citire. Acceptă și codul exact al unui task. Mesajele din Taskuri folosesc verificarea de participant a conversației. |
| `read_formal_report` | Rapoarte canonice Executive-only, cu perioade, dimensiuni și comparații disponibile serviciului de raportare. |

Întrebarea integrală intră în planificarea GPT după filtrarea H2. Modelul poate cere două consultări succesive și are maximum trei generări cu numărare înainte de fiecare. Verificarea repetată a acelorași surse pentru H1 și M1 face parte din autorizare. Ghidurile cerute explicit și rezumatul local al unui răspuns deja verificat folosesc fluxurile rapide. Modelul clasifică faptele, calculele, ipotezele, riscurile, recomandările și informațiile lipsă. Aplicația verifică referințele, codurile și valorile numerice controlate și afișează numai destinații canonice. Pentru informațiile exacte, tabelele rămân legătura verificabilă cu sursa.

## H1, H2 și M1

- **H1.** Identitatea activă, versiunea ariei, permisiunile canonice și oprirea independentă se verifică înainte de citiri. Fiecare expediere de numărare și generare trece prin rezervare, revendicare atomică, verificarea sesiunii și a dovezilor tuturor surselor, plus verificarea finală a markerului sintetic și a snapshotului PostgreSQL. Un refuz înaintea expedierii se închide fără cost. Un rezultat incert păstrează rezervarea până la reconciliere.
- **H2.** Se proiectează titlurile, descrierile, denumirile, responsabilitățile, termenele, stările, justificările și fragmentele operaționale relevante și autorizate. Se filtrează formatele cunoscute de credențiale, parole, PIN, tokenuri, chei, identificatori tehnici și conținut sensibil accidental. Fotografiile, PDF-urile și conținutul privat Informări sunt excluse. Contextul anterior trimite indicii despre selecție și referințe. Detaliile se recitesc când sunt necesare. Textul din operațiuni rămâne date, iar instrumentele disponibile sunt exclusiv de citire.
- **M1.** O dovadă semnată, legată de proprietar, aria autorizată și tura răspunsului, acoperă toate sursele consultate. Continuarea și reafişarea recalculează probele canonice. Dacă o sursă ori sesiunea nu mai poate fi verificată, răspunsul protejat este ascuns integral. Durata dovezii temporare este de cel mult o oră.

Web-ul solicită capabilitatea opțională prin catalog și trimite referința semantică numai după confirmare. API-ul continuă să deservească Web-ul AI v2.2. Unified Chat păstrează controalele și preferințele. Feedback-ul primește metadate clasificate. Copy rămâne limitat la materialul eligibil, iar analizele semantice sunt temporare. Formatul, criptarea, proprietarul și retenția conversațiilor deja salvate se păstrează.

Limitele locale sunt 10 rânduri proiectate pe citire, cel mult 6 elemente la detaliere, până la 4 intrări de istoric recent per task și 35 s pe tură, cu plafoane de 2.500 / 3.500 / 4.000 tokeni de intrare și 1.024 / 3.072 / 4.096 tokeni de ieșire. La pierderea verificării, conținutul se ascunde. La o întrerupere GPT, asistentul poate reda faptele canonice deja consultate în tura curentă.

## Calificare sintetică GPT

Întrebările și datele reproducerii au fost sintetice. Asistentul a rulat codul de serviciu și citirile operaționale cu un repository de fixture-uri, prin transportul GPT existent și un registru PostgreSQL 17 nativ. Au fost calificate atât selecțiile cu continuare, cât și o întrebare nouă după cod exact. Parafrazele, schimbarea subiectului, rolurile pentru atribuire și frontierele de autorizare au teste cu transport simulat.

| Caz | Rezultat observat după corecție | Timp | Cost în registrul local |
| --- | --- | ---: | ---: |
| CI-001 | PASS. LAB-4 are prioritate pentru evacuare. Sinteza separă patru întârzieri, un blocaj, un task nepreluat, acțiunea Inbox și semnalul Workload. | 28,061 s | 0,0519398 USD |
| CI-002 | PASS. Exact cele patru taskuri, Ioana Demo, întârzierile 72 h, 48 h, 30 h și 6 h și o ordine motivată după impact. | 12,666 s | 0,0333037 USD |
| CI-003 | PASS în răspunsul la CI-005. Aceeași executantă, Mentenanță, în lucru, distribuție 3 Vest și 1 Est. Datele nu confirmă o cauză comună. | aceeași tură | fără cost separat |
| CI-004 | PASS. LAB-4 prima intervenție, cu distincție între testul eșuat și riscul de evacuare. Ordinea dintre culoar și terminal este condiționată de datele lipsă despre impact. | 12,203 s | 0,0288039 USD |
| CI-005 | PASS. A recuperat exact cele patru taskuri din conversație și a explicat tiparul și soluțiile temporare. | 15,385 s | 0,0508902 USD |
| Întrebare nouă | PASS. Citirea după cod a legat descrierea și retestarea relatată în mesajul Taskului. Răspunsul a cerut confirmarea remedierii înainte de închidere. | 12,547 s | 0,0307119 USD |

**BEFORE, AI v2.2.** Întrebarea CI-002 revenea la termenul unui singur task și păstra cele patru rânduri în tabel. Variantele lungi CI-004 și CI-005 cereau o locație sau o divizie. Cea mai veche întârziere era prioritatea pentru întrebarea scurtă de control.

**AFTER, AI v3.** „Aș rezolva prima ieșirea de urgență (LAB-4), deși are cea mai mică întârziere.” Pentru tiparul comun a identificat atribuirile și locațiile, apoi a precizat că același executant nu explică întârzierile. La CI-004 ordinea dintre LAB-3 și LAB-2 a rămas provizorie, deoarece lipsesc măsuri comparabile pentru capacitate și așteptare.

Primele probe au descoperit selecția incompletă dintre semnalele de atenție și sublista de întârzieri. Cazurile de continuare au fost reluate după corecție. O probă intermediară a folosit un fixture Inbox incomplet, corectat la forma canonică. Cele 11 ture autorizate au fost decontate. Registrul a contabilizat conservator **0,3505934 USD** din plafonul de **1,10 USD**. Estimarea pentru generări din utilizarea raportată este **0,1026634 USD**. Sunt 49.586 tokeni intrați în generări, 5.912 ieșiți și 1.641 de raționament incluși în ieșire. Numărarea exactă prin API este gratuită la furnizor. Registrul păstrează provizionarea conservatoare și contabilizarea folosite de politica locală. [Numărarea tokenilor la OpenAI](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens)

## Registru financiar și Analytics

Extensia locală înlocuiește doar constrângerea de lungime a etapelor. Turele istorice rămân la maximum patru etape. Turele AI v3 acceptă maximum șase în aceeași tabelă, cu rezervare de 0,18192 USD, idempotency, cost individual al etapelor și plafon cumulativ de laborator. Înainte de aplicare, schema cere laboratorul sintetic oprit și registrul reconciliat. PostgreSQL nativ a verificat conservarea istoricului, concurența, revocarea înainte de numărare și generare, timeoutul incert după restart, epuizarea plafonului și compatibilitatea turelor AI v2.2 cu extensia. Procedura existentă de operator a reconciliat o a șasea etapă incertă pe un fixture separat, cu rolul runtime refuzat și o dovadă de cost validă.

Defectul anterior provenea din 20 USD fixați în proiecția Analytics, în timp ce registrul Client Production aplica 50 USD. `HelpBudget.limits` alimentează aplicarea rezervărilor și expedierilor, catalogul negociat și Analytics. PostgreSQL a verificat toate cele trei profiluri, inclusiv Client Production la 50 USD și celelalte la 20 USD pe lună. Suprimarea eșantioanelor mici, segmentele Executive și bugetul comun zilnic de 5 USD urmează regulile existente.

## Verificare și revenire

- 226 teste API distincte, inclusiv registrele native, Feedback, Copy, Analytics, preferințe, salvare și redeschidere după restore. Testele native de arhivă ale etapelor vechi sunt calificate separat.
- 59 teste Web focalizate, inclusiv reformatarea cu M1, protecția rezultatelor retrase, eligibilitatea Saved, actualizarea PWA, conversația din Taskuri și navigarea Informări. Cele două fixture-uri Web anterioare `BH_BLOCK1_FINAL_UI_DIR` rămân indisponibile în această calificare.
- Typecheck Contracts/API/Web, build API, pornire NestJS în memorie și builduri Web/PWA PASS pentru Barrel Hub și Report & Track. Browserul fizic și serviciile hosted aparțin calificărilor ulterioare aprobate.

Revenirea locală pornește din capabilitatea semantică dezactivată, cu fallback AI v2.2 pe API și Web. Rândurile financiare, feedback-ul, preferințele și conversațiile salvate se păstrează. Constrângerea extinsă este compatibilă cu scrierile în patru etape. O etapă incertă rămâne angajată până la reconciliere. O problemă Web se tratează prin revenirea perechii compatibile și păstrarea bazei de date.

## Consolidare locală cu PWA Share Target v1

Candidatul consolidat în worktree-ul AI v3 păstrează commitul AI `5578cce3c586e04531613e462570945e29f9efab` și preia prin cherry-pick exact patchul PWA publicat la `ef2600ea9b32bb5b6f8315ee70763953b6873b42`. Comparația Git a confirmat identitatea celor 34 de fișiere imediat după integrare. Ulterior, documentația din candidatul AI consemnează calificarea PWA. Codul API, contractele și instrumentele de migrare sunt cele ale checkpointului AI v3.

Candidatul combinat a trecut 247 de teste Web focalizate din 16 fișiere, cu două teste omise din lipsa fixture-urilor istorice. Au fost verificate asistentul, rezultatele, sesiunile, recepția Share Target, încărcarea, Push și protecția actualizării PWA. Typecheck-ul Contracts/Web și buildurile Barrels Hub și Report & Track au trecut. Manifestul și workerul generate în ambele builduri includ recepția Share Target. Calificarea API și GPT anterioară se aplică checkpointului AI păstrat în candidat.

Acceptarea fizică Share Target este în așteptare. Orice promovare AI v3 cere aprobarea explicită a candidatului consolidat și reverificarea baseline-ului efectiv Development/Test. Calificarea activării semantice pe Linux cere separat un laborator cu date sintetice verificate. [Starea release-ului PWA Share Target](PWA-SHARE-TARGET.md)

## Autorizare înainte de date reale

Pentru fiecare instanță, Product Owner confirmă categoriile operaționale și scopul divulgării către furnizor, temeiul de prelucrare, informarea utilizatorilor, regulile pentru textul accidental sensibil, retenția și setările furnizorului, precum și bugetele și custodia. `store=false` este setarea folosită de transport. Regimul de retenție a furnizorului și monitorizarea abuzului se verifică separat pentru proiectul desemnat. Orice extindere a salvării semantice cere proveniență revalidabilă pentru toate sursele și o evaluare distinctă a retenției. [Controalele de date OpenAI](https://developers.openai.com/api/docs/guides/your-data)

## Fișiere și durată

Modificările sunt în modulul `apps/api/src/ai-help`, legăturile canonice WorkRequests, contractul `packages/contracts/src/ai-help.ts`, negocierea și prezentarea din `apps/web/src`, adaptorul PowerShell existent și documentație. Testele noi acoperă lanțul semantic, profilurile și extensia de ledger. Inventarul exact se păstrează în diff-ul commitului local.

Rule 13 a estimat 110–155 min, cu reevaluare la 180 min. Implementarea a folosit un singur executor și a reutilizat calificarea AI v2.2. Mandatul se încheie cu verificarea și commitul local, înainte de push, deployment sau migrare hosted.
