# AI v2 — Personalized Assistant

Candidatul local continuă checkpointul AI v1.2B `62e3ad24bcd5f03556bc68f9a4122725bfcf09d3`. Activarea hosted se califică separat pentru fiecare instanță. [Saved Conversations](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md)

## Preferințele din panoul AI

În „Preferințele asistentului”, utilizatorul alege nivelul de detaliu, stilul, recomandările practice și sugestiile adaptate. „Salvează preferințele” aplică setările la răspunsurile următoare și în celelalte sesiuni după recitirea catalogului. „Resetează” șterge rândul și revine la prezentarea și sugestiile de bază. Fără un rând salvat, asistentul păstrează implicit comportamentul AI v1.2A.

- **Scurt** grupează tabelele secundare și afișează concluziile, sursele și limitele. **Detaliat** deschide secțiunile de verificare și sursele deja disponibile. Dacă răspunsul conține numai text de ghidare, acel text se păstrează integral.
- **Structurat** afișează indicatorii înaintea concluziilor. **Sinteză managerială** pune concluziile pentru decizie înaintea detaliilor de verificare. Rapoartele rămân condiționate de autorizarea canonică Executive.
- **Recomandări practice** controlează sfaturile suplimentare din rezultatele structurate. Recomandarea cerută explicit, concluziile și referințele la sursă se păstrează.
- **Sugestii adaptate responsabilităților** folosesc rolurile, locațiile active, ecranul și funcțiile accesibile. Dacă există o selecție semnată în conversația activă, Web poate sugera o continuare. Acesta este un text generic. La trimitere, backendul reverifică autorizarea pentru selecție. Dezactivarea opțiunii afișează sugestii generale și elimină exemplele operaționale din salut.

Pentru un singur răspuns, poți scrie de exemplu „Răspunde în format structurat și în detaliu: Ce taskuri sunt blocate?” sau „Ce taskuri sunt blocate, pe scurt?”. Indicațiile explicite de format au prioritate pentru răspunsul curent. Salvarea preferințelor se face din panou. Aria, datele, scopul operațional și validările existente se aplică întrebării.

## Contract, securitate și compatibilitate

| Metodă | Rută | Rezultat |
| --- | --- | --- |
| GET | `/api/v1/help/catalog?screen=…&personalization=1` | Catalogul existent include opțional preferințele proprii și sugestiile disponibile pe ecran. `preferences: null` indică setările implicite. |
| PUT | `/api/v1/help/preferences` | Salvează cele patru câmpuri tipizate sau resetează cu `{ "preferences": null }`. Proprietarul provine exclusiv din autentificarea backend. |

Catalogul și scrierea folosesc `Cache-Control: private, no-store`. Clientul citește preferințele prin catalogul existent, la deschidere și la revalidările panoului. Întrebările păstrează contractul inițial cu o opțiune de negociere în query string. Preferințele de răspuns se aplică local în Web. Conturile și sesiunile diferite încarcă propriul catalog. Web ignoră răspunsurile întârziate ale panoului anterior. O scriere incertă poate fi retrimisă și confirmată pentru același cont prin mecanismul PWA existent.

API trimite câmpul nou numai când Web îl negociază și depozitul poate fi citit. Un Web mai vechi primește forma anterioară a catalogului. Un API mai vechi, extensia indisponibilă sau activarea oprită lasă Web în modul implicit sigur. La o eroare de scriere, Web păstrează setările confirmate anterior și indică necesitatea verificării sau retrimiterii. În cazul unor editări de pe două dispozitive, ultima scriere confirmată de baza de date stabilește valoarea.

`ai_help.assistant_preferences` are o cheie primară UUID per utilizator, două câmpuri cu valori limitate și două câmpuri booleene. PostgreSQL aplică RLS pe proprietarul din tranzacție. Rolul runtime existent primește acces la aceste rânduri, iar rolurile publice ale platformei și dashboardul Analytics nu primesc acces. Autentificarea canonică verifică identitatea activă pentru citire, salvare și resetare. Panoul nu păstrează conținutul în Web Storage. Setările sunt independente de transcript, feedback și evidența financiară. Ele rămân în cont până la resetare. Un cont dezactivat pierde accesul prin aplicație.

Personalizarea folosește un pool privat mic și citirea indexată a rândului la încărcarea catalogului și pentru exemplele de salut. Sugestiile reutilizează metadatele de autorizare ale catalogului. Costul suplimentar al personalizării este zero apeluri GPT, zero servicii externe și zero citiri operaționale. Cererile obișnuite eligibile folosesc în continuare rutarea, politica H1/H2/M1, modelul și bugetul existente. Preferințele nu intră în payloadul furnizorului.

## Activare și revenire

Extensia `apps/api/src/ai-help/hosted-preferences-v2.sql` este aditivă. Scriptul verifică numele bazei, bindingul instanței, rolurile separate și LEGACY v24 cu ledger 1–24 și revizia financiară `ai_help.schema_revision = 1`. Flagul `AI_HELP_PERSONALIZATION_ENABLED=true` este independent de feedback, copiere, continuitate și conversații salvate. Se folosește conexiunea privată existentă a instanței. Testele locale reutilizează configurarea loopback a laboratorului calificat AI v1.2B. Activarea și migrarea pe o instanță live cer autorizarea și verificările ei specifice.

Revenirea din configurație folosește `AI_HELP_PERSONALIZATION_ENABLED=false`. Pentru rollback de cod, se revine la buildurile Web/API aprobate printr-un revert controlat al checkpointului AI v2. Tabela aditivă rămâne disponibilă pentru reactivare. Backupul include preferințele și politicile lor, în custodia aceleiași instanțe. Restaurarea unui backup poate readuce valoarea preferinței existente la data copiei.

## Dovezi și calificare consolidată

Laboratorul sintetic PostgreSQL 17.11 a verificat targetul greșit, rândul unic, resetarea, retry-ul, restartul API, alt dispozitiv, izolarea dintre conturi, contul dezactivat, schimbarea rolului și accesului, fallbackul și păstrarea răspunsului canonic la cererea de alt format. Chrome a verificat panoul la 320×720 și 1280×900. Probele Web au verificat aplicarea formatului, prioritatea instrucțiunii curente, sfaturile, selecția activă, revenirea și confirmarea salvării PWA. REG-01 acoperă bază și opțiune activată. REG-02 verifică două valori salvate consecutiv. REG-03 verifică rândurile reale, separarea conturilor și resetarea.

Pentru review-ul consolidat rămân în evidență proba ACL țintită v1.2A pe PostgreSQL nativ până la confirmarea acoperirii complete prin dovezile v1.2B, cele două fixture-uri Web istorice lipsă, evaluarea de impact pentru cele 14 probe H1 extinse, aprobarea retenției de 90 de zile pentru Saved Conversations, restore-ul fizic și reconcilierea ștergerilor, acceptarea fizică și verificarea latenței și a comportamentului hosted. FINAL-05 rămâne CLOSED — NON-BLOCKING.
