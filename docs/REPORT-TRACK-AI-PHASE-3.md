# Report & Track AI · Phase 3 local

Baseline `0f34294`. Candidatul local implementează succesiv accesul operațional autorizat, rapoartele și prezentarea în panoul existent. Datele de lucru sunt sintetice și rămân în laboratorul PostgreSQL Docker. Înainte de orice utilizare a datelor reale se aprobă separat câmpurile, retenția și condițiile de confidențialitate. Responses păstrează `store=false`, iar controalele de retenție pentru monitorizarea abuzului au reguli distincte. [Controale de date OpenAI](https://developers.openai.com/api/docs/guides/your-data)

## Jurnal local Phase 3

Pentru a contabiliza separat cei 5 USD autorizați și până la patru pași externi într-o tură, schema locală adaugă `ai_help.phase3_attempts` în același volum persistent. Fiecare pas păstrează numai metadate de reconciliere. Cheltuiala zilnică și lunară a laboratorului include ambele tabele. Rezervarea Phase 3 nu se amestecă în plafonul sau rândurile Phase 2.

Dependențe de aplicare. PostgreSQL din `barrels_ai_help_devtest`, markerul `bh103.disposable_cluster=on`, tabela `ai_help.attempts`, comutatorul `ai_help.control` oprit și registrul reconciliat. Se verifică identitatea containerului, legarea pe loopback și volumul. Înainte de DDL se salvează și se verifică o copie a schemei AI și a registrului existent, în dosarul privat al laboratorului.

Schimbarea este aditivă, tranzacțională și limitată la schema locală AI. Alternativa unei etichete atribuite implicit rândurilor istorice ar necesita modificarea lor sau ar face ambiguă separarea plafoanelor. Riscurile urmărite sunt aplicarea pe o țintă greșită, ocuparea slotului de o cerere în desfășurare și o rezervare fără dovezi după restart. Probele se fac cu controlul oprit la pregătire și cu profilul Phase 3 verificat înainte de dispatch.

Pentru revenire se dezactivează generarea, se selectează buildul verificat anterior și se păstrează tabela Phase 3 pentru reconciliere. Candidatul Phase 2 folosește în continuare tabela sa originală. Copia de siguranță servește la recuperare verificată dacă apare o problemă de integritate. Nu este necesară ștergerea niciunui rând.

Tariful Standard verificat pentru input scurt la GPT‑6.2 Sol este 2 USD/milion input și 10 USD/milion output, cu scriere de cache la 12 ore de 5 USD/milion. Rezerva de 0,11620 USD acoperă 2.500 + 4.000 tokeni de intrare și alocația conservatoare pentru ambele numărări la 5 USD/milion, plus 1.024 + 4.096 tokeni de ieșire la 10 USD/milion, inclusiv raționamentul. Alocația pentru Count rămâne distinctă de costul confirmat al generării. [Tarifele oficiale](https://developers.openai.com/api/docs/pricing)
