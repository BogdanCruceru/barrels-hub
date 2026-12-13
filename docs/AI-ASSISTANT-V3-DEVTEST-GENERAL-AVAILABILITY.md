# AI v3 — Disponibilitate generală Development/Test · 13 decembrie 2026

**Candidat local verificat. Activarea hosted așteaptă documentarea condițiilor de prelucrare și aprobarea promovării.**

## Schimbarea necesară

Railway confirmă baseline-ul `c9927d79e4215616d2983e845c68196ecde9c445` pe API `3c42462a-e060-4623-a3cb-5c3d54bfb891` și Web `30e89bef-ebac-4529-b417-913c189af754`. Baseline-ul cere manifestul sintetic pentru fiecare trimitere semantică. Candidatul local `codex/ai-v3-devtest-general-availability` adaugă o politică explicită numai pe API. Politica permite întrebări libere și proiecții canonice dinamice tuturor conturilor active și autentificate. Activarea generală nu are termen de expirare. Dovezile temporare ale răspunsurilor păstrează durata și revalidarea M1. [Release-ul sintetic și dovezile reutilizate](AI-ASSISTANT-V3-DEVTEST-RELEASE.md)

- **H1** păstrează legarea Railway, PostgreSQL și OpenAI din Development/Test, autentificarea, Management Scopes, citirile canonice, rezervarea financiară și verificarea imediat înainte de expediere prin TLS. Lipsa accesului la locații păstrează accesul operațional gol.
- **H2** proiectează numai datele aprobate relevante. Titlurile, numele, rolurile, locațiile, stările, termenele, explicațiile operaționale și fragmentele autorizate din Taskuri folosesc citirile existente. Conversația Taskului cere acces de participant. Conținutul privat Informări, documentele și fotografiile sunt în afara proiecției. Redactarea acoperă inclusiv credențialele etichetate cu valori între ghilimele din text liber ori JSON. Textul este tratat ca date. Instrumentele au scheme stricte, execută numai citiri canonice și verifică rolul Executive pentru rapoarte.
- **M1** păstrează revalidarea compusă pentru proprietar, aria autorizată și sursele curente. Contextul hosted anterior conține proiecțiile limitate de selecție. Analizele semantice rămân temporare.

Au trecut **25 de teste focalizate**, typecheck-ul și buildul API. Probele acoperă politica exactă, întrebări și conturi fără manifest, izolarea țintei, refuzul expedierii după pierderea accesului, redactarea, instrumentele read-only și revalidarea. Transportul din aceste probe este simulat. Candidatul reutilizează calificarea hosted Linux și financiară a baseline-ului. Contractele, Web-ul, Share Target, extensia registrului și plafoanele de 5 USD/zi și 20 USD/lună UTC sunt identice cu baseline-ul.

## Controale de date și condiții de activare

| Control | Dovadă și stare |
| --- | --- |
| Aprobarea scopului și a categoriilor | Product Owner a autorizat utilizarea operațională AI v3 în Development/Test, în aria fiecărui cont. |
| Temeiul, operatorul și contractul | În documentele verificate lipsește referința pentru operator, scop și temei în această extindere, acoperirea contractuală OpenAI și garanțiile aplicabile transferului pentru proiectul Global. Înregistrează referința aprobată înainte de activare. |
| Informarea | Lipsește o versiune publicată sau comunicată pentru acest scop în Development/Test. Consemnează versiunea, canalul și data informării persoanelor vizate. Folosește canalul existent de informare. |
| Configurația OpenAI | Portalul proiectului `Report & Track AI - DevTest` a confirmat configurația **Global**, categoria **None (Standard retention)**, API call logging **Enabled per call** și partajarea voluntară a intrărilor și ieșirilor dezactivată. Și opțiunile de partajare pentru feedbackul Playground, evaluări și fine-tuning sunt dezactivate. |

Aplicația trimite `store=false` către Responses API. Politica standard a furnizorului permite jurnalizarea de siguranță a conținutului și a metadatelor de regulă până la 30 de zile, cu excepțiile documentate. Regimul standard și regiunea Global trebuie reflectate în informare și în decizia operatorului. Setarea de partajare voluntară și procesarea de siguranță a furnizorului sunt controale distincte. [Proiecte și retenție în portal](https://platform.openai.com/settings/organization/projects) · [Retenție API](https://developers.openai.com/api/docs/guides/your-data) · [Opțiuni de partajare](https://help.openai.com/en/articles/10306912-sharing-feedback-evaluation-and-fine-tuning-data-and-api-inputs-and-outputs-with-openai)

Pentru autoritate și transparență, păstrează documentul operatorului în evidența de guvernanță. Consemnează scopul, categoriile, temeiul, destinatarul OpenAI, contractul și garanțiile aplicabile, retenția și canalul pentru exercitarea drepturilor. Confirmările anterioare pentru calificarea sintetică sau pentru altă instanță au domeniul lor inițial. [GDPR, art. 6, 13–14, 28 și cap. V](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/) · [DPA OpenAI](https://openai.com/policies/data-processing-addendum/)

### Text propus pentru informare

> Asistentul AI din Development/Test te ajută să găsești și să interpretezi datele operaționale la care ai acces. Întrebarea și fragmentele relevante, care pot include nume, roluri, locații, termene și detalii ale lucrării, sunt prelucrate prin OpenAI pentru a genera răspunsul. Proiectul folosește regiunea Global și retenția standard. Jurnalele de siguranță ale furnizorului pot păstra conținut până la 30 de zile, în condițiile documentate. Folosește câmpul pentru întrebări operaționale și omite parolele, cheile, datele medicale și alte date sensibile. Consultă [informarea operatorului] pentru temei, garanțiile de transfer, drepturile tale și datele de contact.

## Activare și revenire

Direcționează promovarea aprobată exclusiv către API `@barrels/api` din Railway `talented-wisdom`. După confirmarea documentelor și aprobarea SHA-ului, reconfirmă identitatea și starea țintei. Configurează `AI_HELP_V3_ENABLED=true` și `AI_HELP_V3_DATA_POLICY=devtest-operational-v1`, elimină `AI_HELP_V3_SYNTHETIC_QUALIFICATION` din configurația acelui serviciu și instalează candidatul exact într-un singur rollout API. Lipsa politicii noi păstrează admiterea sintetică de pe baseline, dacă manifestul său este încă valabil. O valoare necunoscută dezactivează semantica hosted. Verifică readiness, catalogul pentru două conturi active cu drepturi distincte și o singură întrebare nouă cu date sintetice, în limitele aprobate. Estimare de execuție a promovării 8–12 minute după îndeplinirea condițiilor.

Pentru fallback funcțional, setează `AI_HELP_V3_ENABLED=false` și aplică schimbarea exclusiv pe API. Catalogul revine la fluxul AI v2.2. Pentru fallback binar, revino la `c9927d79e4215616d2983e845c68196ecde9c445`, deployment `3c42462a-e060-4623-a3cb-5c3d54bfb891`. Menține semantica oprită cât timp condițiile de activare sunt neîndeplinite. Baza, datele, Web-ul și Share Target se păstrează prin ambele căi. Rule 14 și izolarea instanțelor rămân obligatorii.
