# UX v25 local · Atașamente PDF

Implementation and local verification record. All three live LEGACY instances now serve `pdf-v24` on their accepted revisions. The local baseline and compatibility notes below describe their original verification scope. [Current release and acceptance](UX-V25-CLOSEOUT-20261208.md) · [Exact v24 recovery pair](RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24)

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

## Atașare directă și recuperare

În conversația obișnuită de Task, alegerea fișierelor pornește pipeline-ul existent. Mesajul cu atașamente este publicat după confirmarea disponibilității, pe baza unei singure chei de idempotency pentru selecția publicată. În Informări, răspunsul cu fișiere folosește aceeași regulă și confirmarea canonică pe care o folosește trimiterea existentă. Editorul își păstrează textul până la o trimitere inițiată explicit. Fișierele pregătite dintr-un lot parțial pot fi publicate separat, iar fișierele eșuate rămân disponibile pentru verificare, retry sau eliminare.

Un răspuns pierdut la publicare cere verificarea recepției înainte de a retransmite. O recepție confirmată actualizează cronologia și contoarele prin mecanismul de revalidare existent. Reîncercarea explicită folosește aceeași cheie și aceleași fișiere. Browserul păstrează pentru recuperare identificatorul operațiunii. Textul și fișierele selectate rămân în editorul deschis. Închiderea forțată a aplicației poate pierde conținutul local care nu a ajuns la server.

În formulare, fișierele pot fi adăugate sau eliminate înaintea confirmării. Pentru o cerere nouă, transferul începe când există ID-ul cererii create prin **Trimite cererea**. La un Task existent, transferul disponibil pentru rol pornește după selecție. Finalizarea Taskului, corectarea oficială și trimiterea unei Informări noi rămân acțiuni explicite. O Informare nouă poate pregăti fișierele în ciorna privată înainte să fie publicată.

Garda de navigare și PWA păstrează protecția uploadurilor active, a ciornelor și a operațiunilor neconfirmate. Cheile etapelor permit închiderea incertitudinii după finalizare sau anulare confirmată. Anularea unui transfer oprește cererea locală când etapa permite. Backendul confirmă anularea în limitele regulilor existente și programează curățarea obiectului nepublicat.

## Verificare locală din 8 decembrie 2026

Product Owner a confirmat acceptarea locală HOME & ATTACHMENTS **9/9 PASS** pentru candidatul `083b355464c9dfb6022f87cd3b9f9147c3b65ec4`. Pregătirea v24 și planul condiționat Development/Test sunt consemnate separat. [Pregătirea migrării și a release-ului](DEVTEST-UX-V25-LEGACY-V24-PREPARATION.md)

- Testele Linux au exercitat PostgreSQL, validarea qpdf, cele trei tipuri de cereri, progresul și rezolvarea Taskului, mesajul mixt, retragerea accesului și expirarea ciornei. Migrarea a fost aplicată și verificată numai în baze sintetice izolate.
- Chromium a verificat Acasă pe 320, 390, 430 și 1280 CSS px în ambele profiluri, inclusiv culorile, ordinea, destinațiile și lipsa scrollului orizontal. În fluxurile de atașare a verificat selecția mixtă, blocarea ieșirii în timpul transferului, reconcilierea cu un singur POST, textul rămas în editor și descărcarea PDF la cerere.
- Probele HTTP pereche pe 128 de cereri au confirmat același contract pentru nouă cazuri de acces, inclusiv după revocare. Un apel PostgreSQL pentru GET `/requests` în ambele versiuni. Medianele locale au fost 11,87 ms pentru PERF-01 și 12,16 ms pentru UX v25. Cele 84 de traversări Chromium pereche au păstrat numărul median de apeluri pe fiecare destinație măsurată. Profilul mobil a folosit CPU 4× mai lent și 280 ms latență API injectată.
- Previzualizarea folosește date sintetice și buildurile Web/PWA. Verificarea camerei, a deschiderii și a partajării native pe dispozitive fizice rămâne parte din acceptarea noului candidat.

## Schemă și revenire

`schema-v24.ts` adaugă coloana opțională `attachments.pdf_filename` și constrângeri pentru PDF-uri disponibile fără dimensiuni. Imaginile disponibile păstrează regula de lățime și înălțime. Migrarea verifică ledgerul LEGACY 1–23, regula de disponibilitate inițială, obiectele v22–v23 și constrângerile după aplicare. DDL-ul și înscrierea versiunii rulează în aceeași tranzacție. Fără indexuri, mutări de obiecte sau rescrierea fotografiilor istorice.

API-ul candidat pornește și verifică LEGACY v23 și v24. Semnalul `attachmentDocuments: pdf-v24` apare după pornirea pe schema v24 verificată. Istoricul și endpointurile foto funcționează cu v23. Fluxul CLEAN v23 rămâne la versiunea proprie. Pornirea API-ului nu aplică v24. Testul Linux folosește migrarea numai pe o bază nouă din laboratorul sintetic.

Platforma găzduită și ordinea de promovare necesită autorizare separată. Vechiul API PERF-01 respinge ledgerul 24. Un Web anterior v25 nu poate reda PDF-urile noi prin interfața proprie. După migrare, o revenire de cod cere o pereche compatibilă v24 sau un plan de recuperare aprobat, cu checkpoint verificat al bazei PostgreSQL și al obiectelor private. După publicarea de PDF-uri, revenirea la checkpoint v23 ar reveni și asupra datelor create după el. Păstrarea datelor noi favorizează remedierea pe v24.
