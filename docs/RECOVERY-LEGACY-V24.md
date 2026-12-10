# Recovery LEGACY v24 calificat în UX v26

Profilul de recuperare păstrează PostgreSQL 17.6, originea LEGACY și ledgerul exact 1–24. Componentele din [recovery-v23](../tools/recovery-v23/README.md) păstrează și interfața v23 verificată anterior. [Manifestul SHA-256](../tools/recovery-v23/LEGACY-V24-QUALIFIED-SHA256.json) leagă modulele de fișierele folosite și declară normalizarea terminatorilor de linie din Git. [Baza publicată anterior](https://github.com/BogdanCruceru/barrels-hub/commit/7f351400acb024c0ebb6ae334b3d070012827fc7)

## Pregătirea online

1. Confirmă proiectul, mediul, serviciile, PostgreSQL și bucketul privat ale aceleiași instanțe. Leagă execuția de SHA-urile și digesturile exacte ale candidatului și fallbackului, de revizia verificatorilor și de un identificator unic de operațiune.
2. Verifică profilul DPAPI CurrentUser și custodia independentă exactă, accesul de descărcare, capacitatea laboratorului și fereastra autorizată, când se aplică. Pregătește sursa și restaurarea în containere PostgreSQL distincte cu rețeaua `none`, fără porturi publicate, cu stocare temporară privată. Storage izolat are propria rețea internă și bucket privat. Atașează numai resursele identificate ale operațiunii. Izolează verificarea API de sistemele găzduite și de livrarea externă.
3. Identifică writerii aplicației și ai providerului, tranzacțiile în curs, operațiunile incerte, obiectele inițiate și uploadurile multipart. Alege garda minimă care demonstrează excluderea scrierilor PostgreSQL și Storage până la cutoff.

## Checkpoint protejat și custodie

1. Când excluderea cere oprirea API, folosește oprirea nativă autorizată a deploymentului curent. Confirmă drain complet, rezultatele canonice și terminarea writerilor. Tratează URL-urile PUT deja semnate prin expirarea orizontului calificat și confirmarea absenței uploadurilor active. UX v26 a verificat TTL-ul de 600 s cu o marjă de 10 s. [Drenarea API](RAILWAY-NATIVE-API-DRAIN.md)
2. Protejează relațiile eligibile ale snapshotului. În verificarea UX v26 inventarul real a stabilit relațiile, iar tabelele providerului excluse din lock au avut controale de inactivitate și paritate. Exportă un snapshot PostgreSQL unic și capturează dumpul, catalogul și Storage privat pentru același cutoff. Recontrolează inventarul și eliberează lockurile după captură. Dacă planul permite, repornește imediat exact API-ul anterior și confirmă readiness. Scrierile ulterioare rămân în afara cutoff-ului.
3. Înregistrează inventarul SQL/S3, referințele, dumpul, manifestul și SHA-256 ale artefactelor. Folosește `snapshotLegacyV24` cu verificatorii v23 și v24 ai buildului aprobat. Lectura privilegiată pentru paritate are loc în tranzacția de captură. Dovada RLS se efectuează separat cu un rol restricționat.
4. Sigilează arhiva cu mecanismul de [custodie DPAPI](../tools/archive-custody/README.md) și păstrează o copie criptată în destinația privată a instanței. Compară dimensiunea și SHA-256 după o descărcare independentă. Verifică arhiva și manifestul interior înainte să restaurezi copia independentă. Menține parola în custodie și detaliile private în afara Git și a documentației publicate.

### PDF și antete

Asociază fiecare obiect cu înregistrarea sa, verifică inventarul și folosește citirea condiționată prin ETag. Verifică tipul, dimensiunea, hashul, cheia canonică și politica cache privată. Pentru excepția calificată, absența `Content-Disposition` trebuie observată atât la HEAD, cât și la GET și păstrată la readback după restore. Ruta cu antet absent rămâne restrânsă la proiectul și familia de chei verificate. Varianta pre-cleanup Commercial a legat această excepție de un singur obiect sintetic, cu inventar, dovada absenței antetului și paritatea capturii păstrate în custodia Commercial. Adaptorul privat își păstrează legătura. O cheie nouă sau o nepotrivire cere investigație înainte de continuare.

## Restore și verificare

1. Verifică identitatea și izolarea țintelor temporare. Restaurează copia descărcată în PostgreSQL și Storage izolate. Scripturile SQL din directorul de recovery sunt pentru laboratorul calificat. Verifică semnăturile tuturor tabelelor, secvențele, cheile, rolurile, proprietarii, ACL, RLS, auditul și absența obiectelor orfane. Compară obiectele restaurate după bytes, hash și metadate.
2. Folosește `row_security=on` și un rol restricționat autorizat pentru probă, fără atributul `BYPASSRLS`. Confirmă că RLS este efectiv activ pentru relația citită și compară vizibilitatea cu inventarul privilegiat. În cele patru probe UX v26, rolul `authenticated` nu a văzut obiecte private, iar citirea privilegiată a confirmat întregul inventar.
3. Pornește separat buildurile exacte candidat și fallback în `verify`, conectate la baza izolată, cu workeri și integrare externă controlate. Verifică liveness/readiness și capabilitățile așteptate. Recomparează datele după pornire. Orice abatere de sursă, integritate, filtrare sau pornire oprește gate-ul.
4. Păstrează manifestul, rezultatele și copia criptată. După verificarea custodiei, îndepărtează exclusiv containerele și rețeaua temporară ale operațiunii, identificate prin ID-uri, etichete și limite de rețea. Verifică dispariția resurselor proprii. Păstrează alte laboratoare, volume și rețele.

## Componente și limite

În Git se publică modulele comune cu proveniență dovedită, fixture-uri sintetice și această procedură. Execuția necesită runnerul verificat, uneltele și setările protejate ale operațiunii. Orchestrarea Railway, variantele legate de obiecte individuale, copiile de date și setările private rămân în custodia exactă. Orice schimbare de comportament a runnerului cere probe focalizate pe date sintetice înainte de reutilizare. Rezultatele restaurate din 10 decembrie 2026 sunt istorice și legate de cutoff-uri. Revalidează acoperirea și actualitatea checkpointului pentru orice operațiune nouă. [Dovezi](BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points) · [Revenirea compatibilă](RELEASE-ROLLBACK.md#ux-v26-release-fără-migrare)
