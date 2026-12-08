# UX v25 local · Atașamente PDF

Candidatul extinde fluxul de fotografii pe schema **LEGACY v24**. Development/Test acceptat pentru PERF-01 folosește API și Web `6af4dffbedcd82ec99fdcbda2494d8974a21e0aa` și schema LEGACY v23. Product Owner a confirmat acceptarea fizică 8/8 pe Android și 8/8 pe iPhone, cu percepția „Considerabil mai rapidă”, fără observații. Probele Staff găzduite ale candidatului PERF-01 rămân neconfirmate.

## Suprafețe și contract

| Suprafață | Rolul de atașare | Lifecycle |
| --- | --- | --- |
| Raportează o problemă, Solicită o aprobare, Sugestii | `REPORT` | Selecție în formular și transfer după crearea explicită a cererii. Cererile existente folosesc aceleași permisiuni. |
| Progres Task și justificare blocaj | `PROGRESS` și scopul existent pentru blocaj | Transfer pe Taskul existent, conform stării și executantului. |
| Dovezi de rezolvare | `RESOLUTION` | Atașare pe Taskul existent. Finalizarea Taskului este confirmată separat. |
| Conversație Task și corectare oficială | `CONVERSATION` | Schiță privată a autorului. Asocierea se face de tranzacția mesajului sau de operațiunea de corectare. |
| Informări | `communication_media` | Contractul separat de participanți, autor și Ready rămâne aplicabil. |

Fotografiile și PDF-urile pot folosi aceleași liste și mesaje. Viewerul foto folosește în continuare miniaturile existente. UI preia un PDF doar la deschidere, descărcare sau partajare. Dimensiunea și numele apar din metadate. Pragul existent este de 10 fișiere la ținta aplicabilă și 10 MiB per fișier. Un document consumă un loc din același plafon ca o fotografie.

## Autorizare, procesare și stocare

- Solicitarea de inițiere pentru PDF adaugă `pdfFilename`. Backendul normalizează numele prin validatorul folosit în Informări. Starea clientului, extensia și Content-Type declarate servesc doar la selecție. qpdf validează octeții originali în runtime-ul Linux cu limitele existente. Șirurile de nume și căile furnizate de client sunt decuplate de cheia obiectului.
- PDF-ul folosește același bucket privat, carantina `quarantine/<id>/raw`, PUT semnat 600 secunde și scriere canonică la `objects/<id>/document.pdf`. Confirmarea verifică dimensiunea reală și hashul se calculează pe bytes validați. Workerul sare peste Sharp și miniaturi pentru documente. Codul semnează GET după autorizare, pentru 60 de secunde, cu răspuns API și obiect `private, no-store`. Un URL emis anterior poate funcționa până la expirarea lui.
- Politicile existente protejează cererea și locația, accesul la Task, starea, rolul de execuție și participarea la conversație. Ciornele conversației sunt ale autorului. Mesajele publicate și atașamentele asociate sunt legate prin tranzacția și verificările existente. Expirarea și anularea curăță numai obiecte nepublicate. Curățarea ține cont de ultimul interval în care PUT-ul semnat poate fi folosit.
- Dovezile din laborator includ PostgreSQL real pe date sintetice, qpdf din imaginea Linux existentă și adaptorul de obiecte de test. Testele adaptorului verifică semnarea și antetele. Previzualizarea Windows redă buildurile Web reale peste răspunsuri simulate, fără acces la infrastructura găzduită.

## Schemă și revenire

`schema-v24.ts` adaugă coloana opțională `attachments.pdf_filename` și constrângeri pentru PDF-uri disponibile fără dimensiuni. Imaginile disponibile păstrează regula de lățime și înălțime. Migrarea verifică ledgerul LEGACY 1–23, regula de disponibilitate inițială, obiectele v22–v23 și constrângerile după aplicare. DDL-ul și înscrierea versiunii rulează în aceeași tranzacție. Fără indexuri, mutări de obiecte sau rescrierea fotografiilor istorice.

API-ul candidat pornește și verifică LEGACY v23 și v24. Semnalul `attachmentDocuments: pdf-v24` apare după pornirea pe schema v24 verificată. Istoricul și endpointurile foto funcționează cu v23. Fluxul CLEAN v23 rămâne la versiunea proprie. Pornirea API-ului nu aplică v24. Testul Linux folosește migrarea numai pe o bază nouă din laboratorul sintetic.

Platforma găzduită și ordinea de promovare necesită autorizare separată. Vechiul API PERF-01 respinge ledgerul 24. Un Web anterior v25 nu poate reda PDF-urile noi prin interfața proprie. După migrare, o revenire de cod cere o pereche compatibilă v24 sau un plan de recuperare aprobat, cu checkpoint verificat al bazei PostgreSQL și al obiectelor private. După publicarea de PDF-uri, revenirea la checkpoint v23 ar reveni și asupra datelor create după el. Păstrarea datelor noi favorizează remedierea pe v24.
