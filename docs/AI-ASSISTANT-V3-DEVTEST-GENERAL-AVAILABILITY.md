# AI v3 — Disponibilitate generală Development/Test · 13 decembrie 2026

[Raportul consolidat din 13 decembrie](RELEASE-CLOSEOUT-20261213.md) păstrează starea și acceptările verificate ale celor trei instanțe.

**AI v3 este disponibil în Development/Test pentru toate conturile active și autentificate.**

La 20:02 EET a pornit API-ul Railway `c5146c2d-569e-4b88-90dd-7fdb24bbd559` la SHA `1aa016ed43401859e01aa61916932ee7407931ea`. A fost reutilizată imaginea instalată. Politica `devtest-operational-v1` acceptă întrebări libere și consultări dinamice în limita autorizării canonice. Manifestul de calificare sintetică a fost retras. Disponibilitatea generală nu are termen de expirare. Celălalt deployment API a fost retras după activare.

Readiness direct și prin Web au răspuns HTTP 200. Cele 61 de intrări de log inspectate din deploymentul nou nu au conținut erori. Citirea configurației a găsit exact două schimbări de chei, adăugarea politicii și retragerea manifestului. Web, Share Target, datele și plafoanele de 5 USD/zi și 20 USD/lună UTC au fost păstrate. Verificarea de activare a reutilizat calificarea GPT existentă și a folosit doar citiri.

Product Owner a confirmat aliasurile de test verificate și folosirea instanței pentru dezvoltare și validare. Informarea i-a fost comunicată direct în conversația de lucru. Evaluarea interesului legitim și dovada comunicării sunt în fișa privată a operatorului. [Rule 15](https://github.com/BogdanCruceru/barrels-hub/blob/bf3171ab5d1a9f3dfc12648d8109886c721a874e/AGENTS.md#simplicity-first--proportionate-risk)

Instalarea tehnică inițială, înainte de activare, a promovat `1aa016ed43401859e01aa61916932ee7407931ea` prin deploymentul `4bfd2979-ad56-4abb-afb9-9fcaa36028f9`. Railway a raportat SUCCESS la 19:12:08 EET și a confirmat retragerea replicii anterioare, disponibilă pentru rollback. Web `30e89bef-ebac-4529-b417-913c189af754` servește `c9927d79e4215616d2983e845c68196ecde9c445` și buildul PWA `af3c1f59-33db-4935-8bd7-e58e72e19ee0`. La final, Railway nu avea operațiuni în așteptare.

În etapa instalării tehnice, serviciile health și readiness direct și prin Web, contractul PDF v24, HTTP 401 pentru catalog fără autentificare, manifestul Share Target și workerul instalat au trecut. Cele 84 de perechi de probe API și Web au răspuns HTTP 200. Cele 41 de intrări de log inspectate pentru noul API nu au conținut erori. Citirea de control a confirmat AI ON, modelul existent, plafonul zilnic și extensia validată a registrului. Probele au folosit numai citiri tehnice, fără apeluri GPT. Configurația Railway și inventarul variabilelor coincid înainte și după. `AI_HELP_V3_DATA_POLICY` lipsește, iar manifestul sintetic existent își păstrează domeniul și termenul.

Product Owner a separat definitiv instalarea tehnică de activarea prelucrării datelor reale. Starea juridică se consemnează în evidența operatorului, iar instalarea autorizată păstrează inactiv fluxul afectat cât timp o condiție indispensabilă rămâne neîndeplinită. [Procedura permanentă](../AGENTS.md#simplicity-first--proportionate-risk)

## Schimbarea necesară

Baseline-ul dinaintea instalării a folosit `c9927d79e4215616d2983e845c68196ecde9c445` pe API `3c42462a-e060-4623-a3cb-5c3d54bfb891` și Web `30e89bef-ebac-4529-b417-913c189af754`. Codul instalat din `codex/ai-v3-devtest-general-availability` adaugă o politică explicită numai pe API. Politica permite întrebări libere și proiecții canonice dinamice tuturor conturilor active și autentificate. Activarea generală nu are termen de expirare. Dovezile temporare ale răspunsurilor păstrează durata și revalidarea M1. [Release-ul sintetic și dovezile reutilizate](AI-ASSISTANT-V3-DEVTEST-RELEASE.md)

- **H1** păstrează legarea Railway, PostgreSQL și OpenAI din Development/Test, autentificarea, Management Scopes, citirile canonice, rezervarea financiară și verificarea imediat înainte de expediere prin TLS. Lipsa accesului la locații păstrează accesul operațional gol.
- **H2** proiectează numai datele aprobate relevante. Titlurile, numele, rolurile, locațiile, stările, termenele, explicațiile operaționale și fragmentele autorizate din Taskuri folosesc citirile existente. Conversația Taskului cere acces de participant. Conținutul privat Informări, documentele și fotografiile sunt în afara proiecției. Redactarea acoperă inclusiv credențialele etichetate cu valori între ghilimele din text liber ori JSON. Textul este tratat ca date. Instrumentele au scheme stricte, execută numai citiri canonice și verifică rolul Executive pentru rapoarte.
- **M1** păstrează revalidarea compusă pentru proprietar, aria autorizată și sursele curente. Contextul hosted anterior conține proiecțiile limitate de selecție. Analizele semantice rămân temporare.

Au trecut **25 de teste focalizate**, typecheck-ul și buildul API. Probele acoperă politica exactă, întrebări și conturi fără manifest, izolarea țintei, refuzul expedierii după pierderea accesului, redactarea, instrumentele read-only și revalidarea. Transportul din aceste probe este simulat. Candidatul reutilizează calificarea hosted Linux și financiară a baseline-ului. Contractele, Web-ul, Share Target, extensia registrului și plafoanele de 5 USD/zi și 20 USD/lună UTC sunt identice cu baseline-ul.

## Controale de date și condiții de activare

| Control | Dovadă și stare |
| --- | --- |
| Decizia Product Owner | Confirmată la 13 decembrie 2026 pentru utilizarea generală AI v3 în Development/Test, în aria fiecărui cont. Product Owner și-a asumat activarea și a acceptat configurația Global, retenția standard și extinderea prelucrării operaționale autorizate. |
| Temeiul și operatorul | Interesul legitim pentru dezvoltarea și validarea asistentului este consemnat în fișa operatorului pentru utilizarea Development/Test verificată. |
| Informarea | Informarea a fost comunicată direct în conversația de lucru după confirmarea aliasurilor de test și a utilizării instanței de către Product Owner. Versiunea, data și canalul sunt consemnate în fișa operatorului. |
| Configurația OpenAI | Portalul proiectului `Report & Track AI - DevTest` a confirmat configurația **Global**, categoria **None (Standard retention)**, API call logging **Enabled per call** și partajarea voluntară a intrărilor și ieșirilor dezactivată. Și opțiunile de partajare pentru feedbackul Playground, evaluări și fine-tuning sunt dezactivate. |

Aplicația trimite `store=false` către Responses API. Politica standard a furnizorului permite jurnalizarea de siguranță a conținutului și a metadatelor de regulă până la 30 de zile, cu excepțiile documentate. Regimul standard și regiunea Global trebuie reflectate în informare și în decizia operatorului. Setarea de partajare voluntară și procesarea de siguranță a furnizorului sunt controale distincte. [Proiecte și retenție în portal](https://platform.openai.com/settings/organization/projects) · [Retenție API](https://developers.openai.com/api/docs/guides/your-data) · [Opțiuni de partajare](https://help.openai.com/en/articles/10306912-sharing-feedback-evaluation-and-fine-tuning-data-and-api-inputs-and-outputs-with-openai)

Acordul standard pentru API include DPA la §5.3. DPA §4.1 prevede pentru datele din SEE transferuri ulterioare pe baza clauzelor contractuale standard sau a unei decizii de adecvare. Configurația este acceptată prin decizia Product Owner. H2 păstrează în proiecție, când sunt relevante și autorizate, nume, roluri și detalii de lucru. Pentru prelucrarea datelor cu caracter personal se aplică temeiul documentat și informarea persoanelor vizate. Art. 13 alin. (3) și art. 14 alin. (4) cer informare înaintea reutilizării pentru un scop nou. Consemnează operatorul și contactul în fișa deciziei, împreună cu temeiul și referința informării. [Acordul OpenAI](https://openai.com/policies/services-agreement/) · [DPA OpenAI](https://openai.com/policies/data-processing-addendum/) · [GDPR, art. 6 și 13–14](https://eur-lex.europa.eu/legal-content/RO/TXT/?uri=CELEX%3A32016R0679)

### Text propus pentru informare

> Asistentul AI din Development/Test te ajută să găsești și să interpretezi datele operaționale la care ai acces. Întrebarea și fragmentele relevante, care pot include nume, roluri, locații, termene și detalii ale lucrării, sunt prelucrate prin OpenAI pentru a genera răspunsul. Proiectul folosește regiunea Global și retenția standard. Jurnalele de siguranță ale furnizorului pot păstra conținut până la 30 de zile, în condițiile documentate. Folosește câmpul pentru întrebări operaționale și omite parolele, cheile, datele medicale și alte date sensibile. Consultă [informarea operatorului] pentru temei, garanțiile de transfer, drepturile tale și datele de contact.

## Activare și revenire

Prelucrarea extinsă este activă exclusiv pe API `@barrels/api` din `talented-wisdom`, cu `AI_HELP_V3_ENABLED=true` și `AI_HELP_V3_DATA_POLICY=devtest-operational-v1`. Manifestul `AI_HELP_V3_SYNTHETIC_QUALIFICATION` a fost eliminat. Configurația s-a aplicat prin reactivarea aceleiași imagini API. Pentru alte scopuri de prelucrare, condițiile aplicabile se tratează separat conform Rule 15.

Pentru fallback funcțional, setează `AI_HELP_V3_ENABLED=false` și aplică schimbarea exclusiv pe API. Catalogul revine la fluxul AI v2.2. Pentru fallback binar, revino la `c9927d79e4215616d2983e845c68196ecde9c445`, deployment `3c42462a-e060-4623-a3cb-5c3d54bfb891`. Menține politica de transmitere extinsă inactivă cât timp condițiile de activare sunt neîndeplinite. Baza, datele, Web-ul și Share Target se păstrează prin ambele căi. Instalarea exclusiv API a reutilizat checkpointul local restrâns cu restaurare 7/7 și dovada fallback-ului. Copia externă independentă Development/Test rămâne neverificată. Rule 14 și izolarea instanțelor rămân obligatorii.

## AI v3.1 — Capacitate de context și finalizarea răspunsului

Limitele fixe de intrare erau 2.500, 3.500 și 4.000 de tokeni pe etapele succesive. AI v3.1 admite intrarea măsurată în limitele cumulate de 2.500, 6.000 și 10.000 de tokeni, după scăderea utilizării raportate la etapele anterioare. Limita totală pe analiză este de 10.000 la intrare și 8.192 la ieșire, inclusiv reasoning. Limitele de ieșire ale etapelor sunt 1.024, 3.072 și 4.096. Rezervarea maximă este de 0,18192 USD, cu plafoanele Development/Test de 5 USD/zi și 20 USD/lună UTC. Numărările gratuite sunt înregistrate la cost zero. Registrul poate bloca etapa facturabilă când utilizarea anterioară nu permite admiterea sigură.

Motorul proiectează agregările canonice autorizate pentru a folosi întreaga populație eligibilă în analiza de grup. Rândurile detaliate din fiecare consultare rămân limitate la zece. Analiza are cel mult două consultări și o etapă finală fără instrumente, cu expirarea turei după 35 de secunde. O consultare recentă poate susține o singură sinteză corectivă în etapa deja rezervată. Răspunsurile incomplete din cauza epuizării ieșirii cer utilizare confirmată înainte de orice sinteză corectivă. Refuzul furnizorului și filtrarea conținutului încheie generarea.

În continuările contextuale, citirile revalidate transmit intervalul ca date civile locale cu ultima zi inclusă. Valorile și intervalele din narațiune se verifică față de sursele canonice. Pentru afișare, etichetele se compactează și, dacă este necesar, se afișează enunțuri validate întregi. Registrul poate distinge starea furnizorului, motivul de incompletitudine și etapa de validare, împreună cu tokenii de reasoning atunci când furnizorul îi raportează. Diagnosticul adăugat folosește enumuri și măsurători, fără a jurnaliza întrebări, răspunsuri sau argumentele instrumentelor.

Patchul este exclusiv API și folosește registrul AI v3 deja instalat. Fallback-ul API imediat păstrează disponibilitatea generală pe `1aa016ed43401859e01aa61916932ee7407931ea` prin deploymentul preexistent `c5146c2d-569e-4b88-90dd-7fdb24bbd559`. Fallback-ul funcțional rămâne prin dezactivarea semanticii AI v3.

### Dovada instalării AI v3.1

La 23:14:52 EET, Railway a raportat SUCCESS pentru API-ul Development/Test la `2e0a47da8849cd07a2f1415a9368b4d47400aebf`, deployment `b4d993e0-f98c-422d-9f55-58ca8c5fa914`. Web-ul folosește deploymentul calificat `30e89bef-ebac-4529-b417-913c189af754` cu Share Target. Liveness, readiness direct, readiness prin Web și catalogul autentificat au răspuns HTTP 200. Catalogul fără sesiune a răspuns HTTP 401. Verificarea a inspectat 121 de intrări de log ale deploymentului fără erori și a confirmat configurația API identică la citire.

Calificarea pe sursa exactă a finalizat toate cele patru scenarii GPT sintetice. Un raport și o comparație au verificat aria cu opt taskuri. Raportul PostgreSQL a acoperit 2.700 de taskuri autorizate din 3.500 de taskuri de test, iar continuarea a recitit intervalul și a comparat agregatele de 1.500 și 1.200 de taskuri. Latența celor patru răspunsuri a fost de 7,153–12,701 s. Costul lor a fost de 0,0405977 USD și costul complet al calificării, inclusiv reproducerile și reluările, de 0,2033111 USD. Registrul laboratorului a închis toate rezervările. Au trecut 18 teste semantice focalizate, typecheck-ul și buildul API. Au fost reutilizate testele PostgreSQL de frontieră aplicabile. Verificarea hosted a folosit citiri tehnice, iar apelurile GPT ale calificării au rulat în laboratorul sintetic.

API-ul precedent poate fi reactivat fără migrare sau restaurare. Patchul API comun a trecut verificarea de aplicabilitate Git pe baseline-urile documentate Development/Test `1aa016ed`, Commercial `09784bc4` și Client Production `b7c98569`. Promovarea a vizat exclusiv API-ul Development/Test.
