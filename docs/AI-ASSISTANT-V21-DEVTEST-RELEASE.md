# AI v2.1 — Release Development/Test · 13 decembrie 2026

**Baseline AI v2.1 instalat, verificat tehnic și acceptat fizic 17/17 de Product Owner.** Web-ul lui este fallback pentru [release-ul AI v2.2](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md). Candidatul exact este `8c9bd36c82d02d5880ef53a95f651d493c5fa90a` pe `codex/ai-v21-conversation-ux`. Pushul normal a publicat numai branchul candidatului. Deploymenturile Railway au fost punctuale, la SHA, în ordinea API, apoi Web. [Candidatul din GitHub](https://github.com/BogdanCruceru/barrels-hub/commit/8c9bd36c82d02d5880ef53a95f651d493c5fa90a)

| Serviciu | Deployment activ | Ora SUCCESS, EET | Fallback `d631f995` |
| --- | --- | --- | --- |
| API | `3b5682f6-1b70-45bd-a5b4-1535360a04d2` | 09:38:24 | `94405308-721b-4360-a52b-b80661bb4dfe` |
| Web | `dda35e8d-0ed0-4543-8799-98eaf1606c9a` | 09:40:09 | `94797f66-1ed9-4a6c-a2a4-2092ff7cfcda` |

Ținta verificată este `talented-wisdom`, environment `d1e67287-4880-47c7-aae5-f98f48141298`, cu eticheta Railway `production` și rolul de Development/Test. Ambele surse Railway urmăresc în continuare `codex/task-ux-chat`. Configurația API și Web, numele variabilelor, zero declanșatoare automate și zero modificări în așteptare au fost confirmate înainte și după. Deploymenturile Commercial și Client Production au păstrat SHA-urile `afbeb9be` și `a4e7e53`. Verificarea lor s-a limitat la metadatele de rollout. Rule 14 și izolarea se păstrează.

## Verificări focalizate

| Test | Rezultat hosted |
| --- | --- |
| A — Reformatare | Cele două întrebări operaționale au produs selecția de taskuri. „Prezintă-mi aceleași informații pe scurt.” și „Explică-mi mai detaliat.” au păstrat aceleași destinații și surse, cu două schimburi în transcript înainte și după. Prezentarea detaliată a deschis explicațiile și dovezile. |
| B — Continuarea unei salvări vechi | Conversația QA salvată înainte de update s-a redeschis la revizia 1, cu un schimb și un task verificabil. Întrebarea despre întârziere a păstrat identitatea taskului și a folosit o citire mai recentă decât analiza salvată. Revizia conversației a rămas 1. |
| C — Personalizare | Scurt + Sinteză managerială a afișat 36 de caractere în textul principal, iar Detaliat + Conversațional 58. Indicatorii principali, taskurile și sursele au coincis. Modificările de format au fost cerute pe răspuns, prin preferințe temporare. |
| D — UX și Analytics | Checkboxurile sunt aliniate. Formularul de salvare are etichete descriptive și confirmare vizibilă, iar lista folosește date calendaristice. Web a confirmat „Copiază fragmentul”. O evaluare QA negativă a primit HTTP 200 și există o singură dată în baza de date. Contul fără rol Executive a primit HTTP 403. Sesiunea Executive a deschis din Rapoarte cele șapte secțiuni pentru 7 și 30 de zile, cu valori mascate și rânduri fără suprapunere la desktop. |

Release-ul a avut 97 eșantioane consecutive cu HTTP 200 pentru Web și readiness prin proxy. Downtime observat zero. Logurile de pornire ale ambelor servicii au semnalat pornire reușită și zero erori în eșantionul consultat. Health/readiness au răspuns HTTP 200. Catalogul anonim a răspuns HTTP 401. Manifestul, workerul `/sw.js`, assetul curent `/assets/index-C8wsR7zg.js` și HTTP 404 pentru un asset absent au trecut. PWA a amânat actualizarea în fila veche și a confirmat „Aplicația a fost actualizată” după redeschiderea filei de probă. Sesiunea Executive a continuat și a încărcat resursele noului build.

## Securitate, cost și revenire

AI este ON. Catalogul autentificat a confirmat Feedback, Analytics, Copy, Conversation Intelligence, Saved Conversations și Personalized Assistant. LEGACY v24, ledger 1–24, revizia financiară 1 și cele trei extensii AI private au fost confirmate. RLS este activ, iar rolurile publice nu pot citi cele trei tabele. H1, H2 și M1, modelul GPT-6.2 Sol High, plafoanele de 5 USD pe zi UTC și 20 USD pe lună UTC și retenția de 90 de zile rămân aplicabile. Zero migrări, tabele, endpointuri sau servicii noi.

În fereastra probelor A și C, registrul a decontat patru întrebări operaționale, cu zero etape la furnizor. Cele două reformătări au rulat prin revalidare. Continuarea B a decontat o singură întrebare locală, cu zero etape la furnizor. Costul probelor verificate a fost 0 USD, cu zero rezervări rămase. Reformatarea a durat 1,04–1,09 s în interfață, iar continuarea B 0,87 s solicitare–răspuns, inclusiv 0,305 s în registru.

Revenirea code-only folosește perechea `d631f995`, mai întâi Web `94797f66-1ed9-4a6c-a2a4-2092ff7cfcda`, apoi API `94405308-721b-4360-a52b-b80661bb4dfe`. Railway a reconfirmat disponibilitatea ambelor deploymenturi. Datele, extensiile și registrul se păstrează. După o eventuală revenire se verifică readiness, catalogul și actualizarea PWA.

Checkpointul anterior a fost citit din custodia locală și restaurat într-un container separat, cu opt seturi de amprente verificate. Dovada a fost reutilizată proporțional pentru release-ul code-only. Copia independentă externă rămâne neverificată. [Dovezile checkpointului și procedura](AI-ASSISTANT-V2-DEVTEST-RELEASE.md#checkpoint-și-retenție)

## Probe reutilizate și acceptare

Pentru SHA-ul publicat s-au reutilizat 141 teste API, 10 PostgreSQL, 14 probe H1, 138 teste Web/PWA, typecheck, buildurile ambelor branduri și probele Chrome 320×720 și 1280×900. REG-01 acoperă formatul implicit și explicit. REG-02 acoperă salvările consecutive cu identificatori distincți. REG-03 leagă dovezile de rânduri reale, de redeschidere și de lipsa duplicatelor. Cele două fixture-uri Web istorice rămân lipsă. FINAL-05 rămâne CLOSED — NON-BLOCKING. [Calificarea locală](AI-ASSISTANT-V21-LOCAL.md)

1. Pe Android și iPhone, aplică actualizarea PWA și confirmă că sesiunea și Asistent AI rămân disponibile.
2. Cere o prioritate, apoi o sinteză. Redeschide o conversație salvată eligibilă și întreabă de durata taskului.
3. Verifică formularul, copierea, feedbackul și dashboardul Executive pentru 7 și 30 de zile. Notează rezultatul pentru fiecare dispozitiv.
