# AI v2.1 — Conversation Intelligence & UX Refinements

[Release Development/Test din 13 decembrie 2026](AI-ASSISTANT-V21-DEVTEST-RELEASE.md)

Candidat local din 12 decembrie 2026 pe `codex/ai-v21-conversation-ux`. Baza documentară este `afe020657bfa351860d8307f7f4f5bd2820d18e4`, iar baza de aplicație Development/Test consemnată în release este `d631f995969b33861a2f3c2634da986f72c0f8ca`. [Release-ul instalat și checkpointul](AI-ASSISTANT-V2-DEVTEST-RELEASE.md)

## Diagnostic și remediere

| Observație | Comportament local verificabil |
| --- | --- |
| AI-INT-01 | Baseline-ul a trimis „Prezintă-mi aceleași informații pe scurt.” la ghiduri. Primul ghid selectat a fost „Report & Track pe scurt”, inclusiv după eliminarea sufixului de format. Routerul pierdea referința la analiza anterioară, iar ordonarea ghidurilor trata „prezintă-mi” ca posibilă prezentare de produs. Web reverifică analiza cu `POST /help/revalidate` și reformatează în loc rezultatul afișat. Se păstrează cifrele, concluziile, recomandările disponibile, sursele și identitatea schimbului. |
| AI-INT-02 | În PostgreSQL sintetic, redeschiderea a returnat trei din cinci schimburi și selecția semnată. Baseline-ul a rutat „De cât timp este întârziat taskul despre care am discutat?” spre ghidurile despre lucrări, cereri și blocaje. API tratează întrebarea ca referință când poate identifica un singur task și calculează durata la noua consultare. O selecție ambiguă, expirată, revocată sau cu semnătură invalidă cere clarificare. |
| AI-INT-03 | Comenzile pure de prezentare folosesc analiza reverificată. O cerere explicită pentru alt subiect sau pentru ghid intră în fluxul obișnuit. La o redeschidere cu schimburi ascunse, prima continuare vagă cere clarificare până la o nouă analiză. |
| AI-PER-01 | Scurt reduce textul principal și păstrează indicatorii, sursele, limitele și acțiunea disponibilă. Echilibrat arată sinteza și explicațiile utile. Detaliat deschide verificarea, indicatorii suplimentari și tabelele existente. |
| AI-PER-02 | Conversațional folosește un răspuns direct. Structurat grupează dovezile și concluziile. Sinteza managerială începe cu informația pentru decizie. Comanda explicită are prioritate pentru răspunsul vizat. Preferința din cont se schimbă la salvarea ei explicită. |
| AI-UX-01 | Salut direct și exemple din catalogul accesibil, cu opțiunea existentă pentru sugestii adaptate. |
| AI-UX-02 | Checkboxurile sunt aliniate cu etichetele și au rânduri tactile de minimum 44 px. |
| AI-UX-03 | Formularul compact păstrează nivelul de detaliu, stilul, recomandările, sugestiile, salvarea și resetarea. |
| AI-UX-04 | Întârzierea și nepreluarea aceluiași task produc o concluzie comună și o singură acțiune pentru task. Indicatorii distinctivi rămân afișați. |
| AI-SAVE-01 | Selectarea schimburilor afișează categorii fixe, precum „Analiza priorităților operaționale” sau „Identificarea taskului prioritar”. Numărul apare separat. |
| AI-SAVE-02 | Formularul explică recontrolarea surselor și a accesului, excluderea ghidurilor și clarificărilor și etichetarea neutră a întrebărilor. |
| AI-SAVE-03 | Panoul de gestionare folosește o singură zonă de derulare. Confirmarea rămâne vizibilă în formularul cu 12 schimburi. |
| AI-SAVE-04 | Titlul neutru deschide conversația. Lista arată data și ora, iar redeschiderea confirmă câte schimburi sunt disponibile. Redenumirea și confirmarea ștergerii rămân accesibile. Contractul listei oferă titlu, revizie, date și expirare. |
| AI-COPY-01 | „Copiază fragmentul” identifică proiecția parțială. Clipboardul primește exact textul eligibil furnizat de API. |
| AI-AN-01 | Indicatorii tokenilor de intrare și ieșire au rânduri separate. |
| AI-AN-02 | Șapte secțiuni în două coloane independente pe desktop și o coloană pe mobil. |
| AI-AN-03 | Explicația precizează când există un interval complet și de ce valorile pot fi indisponibile. Motivul individual al mascării rămâne confidențial. Valorile absente folosesc un marcaj de indisponibilitate. |
| AI-AN-04 | Dashboardul afișează zilele incluse în română și ora exactă a închiderii UTC. Intervalul rămâne `[cutoff − zile, cutoff)`. |
| AI-AN-05 | Rapoarte → Statistici AI este disponibil în filele Taskuri și Cereri pentru Executive când catalogul confirmă capabilitatea. Administrare → Asistent AI deschide aceeași rută. |

Exemplul sintetic de prioritate trece de la „Un singur task are termenul depășit și așteaptă preluarea.” la „Un task este întârziat și nepreluat.” în formatul scurt. „Ce îmi recomanzi concret?” afișează recomandarea fundamentată disponibilă în analiza selectată. Instrucțiunile de reformatare se aplică afișării din sesiunea curentă. Capsula salvată rămâne analiza originală.

## Compatibilitate, date și cost

Reformatarea trimite către API dovada existentă a rezultatului, apoi folosește conținutul pe care Web l-a primit anterior în sesiunea autorizată. La revocare sau proveniență invalidă, rezultatul este ascuns. Dacă verificarea nu poate răspunde, panoul ascunde conversația până la o nouă verificare. Durata taskului folosește selecția semnată și citirile canonice. Pentru Web mai vechi, API oferă o clarificare la cererile pure de reformatare. Cererile de recomandare păstrează comportamentul API existent.

Reformatarea are o singură cerere standard de revalidare pentru rezultat și zero generări sau voturi noi. Durata folosește fluxul operațional local și zero apeluri GPT. Informațiile brute, cheile, transcripturile și datele protejate rămân sub controalele de divulgare existente. H1, H2, M1, limitele, modelul, registrul financiar, benzile Analytics și autorizarea Executive se aplică în continuare. Feedbackul și cele șase motive rămân parte din fluxul existent. Rezultatele sintetice Analytics nu dovedesc agregarea feedbackului dintr-o instanță live.

Zero tabele, migrații, endpointuri, flaguri sau servicii noi. LEGACY v24, ledger 1–24, revizia financiară 1 și cele trei extensii private rămân baza. Se păstrează 30 de conversații per cont, 12 schimburi per salvare, 90 de zile aprobate pentru Development/Test și controlul împotriva reapariției salvărilor șterse. Reformatarea nu introduce depozitare în browser.

Pentru revenirea de cod după o eventuală instalare aprobată, folosește perechea Web/API `d631f995` din release-ul Development/Test, în ordinea Web, apoi API. Datele private și registrul se păstrează. Verifică readiness, catalogul și actualizarea PWA după revenire. Instanțele și Rule 14 sunt independente de acest candidat. FINAL-05 rămâne CLOSED — NON-BLOCKING.

## Calificare locală și reverificare practică

Suitele focalizate acoperă cele șase întrebări AI v1.2A, parafrazele de reformatare, ghidul și subiectul nou, expirarea și proveniența, selecția după redeschidere, revocarea, preferințele, salvarea în PostgreSQL și retry-ul. Acoperirea Web include copierea exactă, feedbackul, periodizarea și rolul Executive. Chrome a verificat cardurile mascate și populate la 320×720 și 1280×900, plus alinierea checkboxurilor, lista de 30 de salvări și confirmarea formularului cu 12 schimburi.

Rezultatul local este 141 teste API, 10 teste PostgreSQL, 14 probe H1 de admitere și 138 teste Web/PWA trecute. Cele două teste istorice Web sunt omise din lipsa fixture-urilor. Typecheck a trecut pentru Contracts, API și Web. Buildurile API și Web au trecut, inclusiv ambele branduri și generarea workerului PWA.

REG-01 acoperă prezentarea obișnuită și formatul explicit, inclusiv preferințe implicite și salvate. REG-02 verifică două salvări succesive cu identificatori diferiți. REG-03 verifică persistența și redeschiderea reală, lipsa duplicatelor la retry, aceeași selecție și actualizarea de pe alt dispozitiv. Calificarea folosește date sintetice și servicii de laborator pe loopback.

Într-o reverificare autorizată, cere o prioritate și apoi o reformatare. Salvează trei schimburi din cinci, redeschide pe alt dispozitiv și întreabă de durata taskului. Compară Scurt și Detaliat. Verifică listele, copierea și feedbackul, apoi intră la Statistici AI din Rapoarte, pe ambele perioade, cu un cont Executive. Android și iPhone fizic, cele două fixture-uri Web istorice Windows/Linux și verificarea copiei independente externe a checkpointului Development/Test rămân în evidență. [Checklistul de acceptare și dovezile release-ului](AI-ASSISTANT-V2-DEVTEST-RELEASE.md#checklist-fizic-android-și-iphone)
