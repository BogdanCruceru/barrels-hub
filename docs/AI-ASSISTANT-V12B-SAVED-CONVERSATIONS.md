# AI v1.2B — Saved Conversations

Candidat local peste AI v1.2A `86e046357eb92e4799065b886c79da4b28689dcd`. Saved Conversations se activează separat, iar promovarea face parte din release-ul consolidat pentru Development/Test, Client Production și Commercial. Califică fiecare țintă cu bindingul, cheia, configurația și plafoanele sale. Plafonul organizației OpenAI rămâne 50 USD.

## Ce salvează utilizatorul

Asistentul oferă `Conversație nouă`, `Salvează conversația` și `Conversații salvate`. O salvare se creează sau se actualizează după confirmare. Utilizatorul poate selecta schimburile eligibile, alege o denumire neutră cu număr opțional, redeschide, continua, redenumi și șterge cu confirmare. Înainte de confirmare vede câte schimburi sunt eligibile, câte au ieșit din fereastra ultimelor 12 și câte au fost ascunse la verificare. Actualizarea înlocuiește istoricul salvat cu selecția vizibilă în formular.

În candidatul Web AI v2.2, cele trei acțiuni sunt pictograme în antet. Pictograma cu bifă actualizează salvarea curentă. Înainte de o conversație nouă sau de redeschiderea alteia, Web cere confirmare dacă există o întrebare netrimisă ori schimburi care nu fac parte din salvarea confirmată. [Interfața AI v2.2](AI-ASSISTANT-V22-LOCAL.md)

În această etapă sunt eligibile prioritățile operaționale, analizele și listele de taskuri, Workload și comparațiile locale pe o selecție de taskuri verificabilă. Ghidurile, rapoartele Executive, transcripturile despre cereri și Inbox și rezultatele cu narațiune generată rămân temporare. Rezumatul de priorități poate include semnalele Inbox pe care le-a verificat deja. Întrebarea salvată folosește o etichetă din familia analizei. Redeschiderea afișează data analizei originale. Titlurile folosesc vocabularul `Analiză`, `Priorități`, `Urmărire` și `Conversație`, cu sufix numeric opțional. Lista afișează numai metadate neutre.

## Proveniență și acces

API-ul sigilează o proiecție strictă v1 în AES-256-GCM, după verificarea rezultatului operațional. Sigiliul leagă conținutul de instanță și proprietar. Textul liber al întrebării, feedbackul și conținutul eligibil pentru clipboard din AI v1.1 sunt în afara proiecției. La scriere, browserul trimite capsulele criptate emise de API. Schimburile trebuie să aibă proveniență autentică, vârstă de cel mult o oră pentru admiterea la salvare și dovadă canonică încă validă. Scrierea refuză întreaga selecție dacă un schimb prezentat ca eligibil a devenit indisponibil între previzualizare și confirmare.

La redeschidere, serverul verifică din nou utilizatorul activ, versiunea contextului și citirea canonică la data analizei. Afișează analiza istorică dacă dovada se reproduce. Retrage integral schimbul când s-a modificat accesul, când datele diferă ori când proveniența nu poate fi verificată. O întrerupere a verificării suspendă redeschiderea. Pentru schimburile rămase, serverul emite referințe temporare noi și leagă revalidarea M1 de momentul reverificării. Aceste referințe expiră după o oră și folosesc autorizarea curentă și la continuare. Cheia stabilă a salvărilor și verificarea canonică susțin redeschiderea după restart. Rotația cheii fără un plan de păstrare a capsulelor vechi face schimburile respective neverificabile.

Drepturile manageriale și Executive nu oferă acces la salvările altora. API-ul verifică identitatea și proprietarul. Tranzacția setează proprietarul local pentru RLS, iar interogările îl includ explicit. Analytics și feedbackul folosesc tabelele și proiecțiile existente. H1, H2 și M1, limitele financiare, izolarea instanțelor și Rule 14 rămân aplicabile. Salvarea și redeschiderea efectuează zero apeluri GPT. Întrebarea nouă folosește contractul minimizat existent. Marcajul `private, no-store` și filtrarea `/api/` în service worker păstrează răspunsurile Saved în afara cache-ului PWA. Web păstrează temporar datele în memoria componentei.

## Contract și stocare

| Metodă | Rută | Rezultat |
| --- | --- | --- |
| GET | `/api/v1/help/saved` | Metadatele salvărilor proprii. |
| GET | `/api/v1/help/saved/:id` | Schimburile reverificate și numărul celor retrase pe motiv. |
| PUT | `/api/v1/help/saved/:id` | Creează la revizia 0, actualizează transcriptul sau redenumește fără a-l rescrie. |
| DELETE | `/api/v1/help/saved/:id?revision=…` | Șterge conținutul și titlul la revizia confirmată. |

Catalogul negociază capabilitatea prin `saved=1`. Web folosește operațiile după confirmarea API-ului. Scrierile folosesc urmăritorul existent de operații PWA. Un răspuns incert ține operația în așteptare până la confirmarea aceleiași salvări sau la un verdict de revizie, expirare ori indisponibilitate a rândului. Un API anterior nu primește câmpurile noului contract, iar Web retrage răspunsurile istorice care nu pot fi revalidate la revenire.

Extensia `apps/api/src/ai-help/hosted-saved-v12b.sql` adaugă `ai_help.saved_conversations`, cu maximum 30 de salvări păstrate per cont, 12 schimburi per salvare și 75.000 de caractere în capsule per cerere. Cheia primară include proprietarul și UUID-ul salvării. O blocare scurtă per proprietar face atomic plafonul. Revizia protejează actualizările concurente. Retry-ul aceleiași scrieri, cu același UUID și conținut, returnează rezultatul confirmat. Un marcaj fără conținut împiedică un retry întârziat să readucă o salvare ștearsă. Limita totală per cont este 60 de rânduri, inclusiv marcajele în așteptarea curățării.

LEGACY v24, ledgerul aplicației 1–24 și revizia financiară `ai_help.schema_revision = 1` sunt condiții verificate la migrare. Extensia păstrează obiectele și datele financiare. Rolul API folosește aceleași limite private și o conexiune separată de pool-ul rezervărilor.

## Retenție, restore și rollback

Propunerea aplicată în laborator este de 90 de zile de la ultima salvare explicită a conținutului. Redenumirea nu prelungește perioada. După expirare, aplicația poate arăta metadatele neutre pentru ștergere, iar transcriptul este indisponibil. Ștergerea înlătură titlul și conținutul din rândul activ. Marcajul tehnic expiră după o zi. Un cont dezactivat pierde accesul prin autentificarea canonică, iar datele urmează perioada stabilită.

Înainte de activarea hosted, Product Owner aprobă termenul, custodia, intervalul de curățare și expirarea backupurilor. Mentenanța existentă poate curăța expiratele în loturi, cu rolul calificat și verificarea bazei, bindingului și numărului de rânduri afectate. Selecția folosește indexul `expires_at`, iar ultima condiție de ștergere reverifică expirarea după eventualele actualizări concurente. Codul nu pornește un job automat. O ștergere din aplicație poate exista încă într-o copie anterioară.

Calificarea backupului include obiectele, granturile și politicile din `ai_help`. Păstrează cheia capsulelor separat de backup. Înainte de orice restore setează `AI_HELP_SAVED_CONVERSATIONS_ENABLED=false`, inclusiv pentru restore fizic. Un restore logic care recreează tabela schimbă OID-ul și este refuzat de configurarea existentă. Păstrarea aceluiași OID în anumite restaurări fizice face obligatorie dezactivarea de dinaintea restore-ului. Activează din nou serviciul numai după verificarea țintei, a integrității și a ștergerilor de după cutoff pe baza unei dovezi independente. Dacă această reconciliere nu este demonstrabilă, lasă Saved Conversations indisponibil pe ținta restaurată. AI v1 folosește în continuare baza și registrul său calificat.

Configurarea de activare cere `AI_HELP_SAVED_CONVERSATIONS_ENABLED=true`, o cheie aleatorie per instanță de 32 de octeți în hex prin `AI_HELP_SAVED_KEY` și OID-ul tabelei calificate prin `AI_HELP_SAVED_TABLE_OID`. Schema, rolul runtime și bindingul se reverifică la acces. Profilul local alternativ acceptă URL-ul `AI_HELP_SAVED_LAB_DATABASE_URL` și `AI_HELP_SAVED_LAB_INSTANCE` numai pentru un laborator loopback din familia `aih_v12b_*test*`, marcat dispensabil și legat de aceeași bază ca aplicația. Pentru rollback, dezactivează capabilitatea sau aplică `git revert <SHA-v1.2B>` și reconstruiește perechea Web/API. Datele aditive rămân disponibile pentru o revenire calificată.

## Verificare locală

Pe PostgreSQL 17.11, containerul sintetic a aplicat LEGACY v24 și schema financiară privată revizia 1, a refuzat bindingul greșit și a aplicat extensia aditivă. Testele au verificat două salvări consecutive, retry, limită la creare concurentă, păstrarea după restart, redeschiderea de pe alt dispozitiv, continuarea unei selecții vechi, accesul între conturi, contul dezactivat, revocarea accesului, modificarea datelor fără modificarea permisiunilor, respingerea unei capsule modificate, ștergerea, expirarea și restore-ul schemei private dinainte de ștergere. Restore-ul a păstrat revizia financiară și a ținut salvarea veche indisponibilă prin pinul OID. Acest rezultat acoperă schema privată restaurată în laborator. Nu reprezintă o calificare a restore-ului complet al unei instanțe.

Proba Chrome la 320 și 1280 px a verificat derularea listei cu 30 de salvări, câmpul de întrebare și revenirea focusului. Testele PWA au verificat blocarea și reconcilierea operațiilor incerte.

REG-01 acoperă asistentul cu funcția activată și dezactivată, inclusiv API-ul anterior. REG-02 verifică identificatori și rezultate separate la două salvări consecutive. REG-03 verifică rândurile persistente, replay-ul idempotent, ștergerea conținutului și blocarea la restore. Verificarea a folosit date sintetice și transport GPT simulat, cu cost de furnizor zero.
