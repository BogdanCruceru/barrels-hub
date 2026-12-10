# Decizii de business confirmate

## UX v26 — Decizii aprobate

- Raportarea independentă a unei probleme permite divizie de triaj opțională. Atribuirea efectivă cere divizie și executant eligibil. Atribuirea directă este obligatorie pentru Executive și Location Manager în aria cu executanți eligibili. Division Manager o poate debifa. Lipsa eligibililor confirmată de API permite raportarea obișnuită.
- Division Manager triază problemele rutate într-un grant exact. Pentru triajul din proprie arie poate redirecționa o problemă neatribuită în aceeași locație către o altă divizie activă asociată. Motivul este opțional. Actorul, sursa, destinația și momentul se păstrează în istoric. O responsabilitate de redirecționare nu conferă dreptul de a atribui în divizia destinatară.
- Raportorul primește informare Inbox, fără Push. Managerii eligibili ai diviziei destinatare primesc acțiunea și Push, cu deduplicare și revalidare. Ceilalți manageri văd coada actualizată conform autorității lor.
- Același cont poate avea granturi manageriale multiple. Evaluarea păstrează rolul, accesul, apartenența și management scope ca intrări distincte și verifică fiecare grant complet în context. Editorul administrativ unic păstrează istoricul, rolurile existente și restricția Executive-only. Rapoartele rămân separat.
- Commercial aplică secvența **TEST → ACCEPTANCE → CLEANUP → CLEAN STATE VERIFIED**. Excepția istorică `QA_FOTO_180805` a fost acceptată pentru UX v26. Commercial Provisioning & Demo Reset rămâne dezvoltare separată. [Politica Commercial Clean](REPORT-TRACK-COMMERCIAL-CLEAN.md)

[Specificația de ecran](05-ui-spec.md#ux-v26--manager-authority--administration) · [MGR-01–MGR-07 și acceptare](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md)

Data confirmării: 11 august 2026

## Responsabil de produs

- Product Owner: **Bogdan Cruceru**.

Product Owner-ul validează prioritățile, regulile operaționale, criteriile de acceptanță și decizia de intrare în pilot.

## Locații pilot

1. Barrels Pub;
2. Restaurant Nava;
3. Corner Pub.

Configurațiile, accesul și indicatorii trebuie să poată fi filtrate separat pentru fiecare locație.

## Autentificare

Cerința este suport pentru conturi de e-mail existente sau PIN.

Ipoteza de implementare:

- managementul, contabilitatea, marketingul și administratorii folosesc identitatea asociată adresei de e-mail;
- personalul operațional poate folosi un identificator de angajat și PIN;
- metoda permisă este configurată per utilizator;
- un e-mail nu este obligatoriu pentru toate conturile;
- PIN-ul nu este stocat în clar și este protejat prin limitarea încercărilor;
- conturile administrative folosesc MFA;
- PIN-ul nu oferă implicit acces la funcții administrative sau exporturi sensibile.

Trebuie stabilit dacă „conturi de mail existente” înseamnă Microsoft 365, Google Workspace sau autentificare locală cu adresă de e-mail.

## Roluri reale

- Executive Manager;
- Division Manager;
- Location Manager;
- Department Manager;
- Staff;
- Cashier;
- Warehouse Staff;
- Accounting;
- Technical;
- Marketing;
- External Partner.

Rolurile funcționale sunt completate de un scope: organizație, divizie, locație, departament, echipă sau asignare externă.

## Tipuri de cereri din primul modul

1. **Raportează o problemă**;
2. **Solicită o aprobare**;
3. **Trimite o sugestie**.

Acestea sunt tipuri de cerere, nu categorii. Fiecare tip va avea categorii și workflow proprii.

## Regula de atribuire a problemelor

Regula confirmată pentru pilot este:

- Executive Manager poate atribui direct un responsabil în organizație;
- Division Manager poate atribui direct în divizia sa;
- celelalte roluri pot recomanda un responsabil la raportarea problemei;
- recomandarea devine atribuire numai după decizia unuia dintre Executive Manager sau Division Manager;
- aprobatorul poate accepta recomandarea, poate schimba responsabilul sau o poate respinge cu motiv;
- respingerea recomandării nu respinge problema, care revine în așteptarea triajului;
- atribuirea aprobată generează un task distinct, legat de problema sursă.

Pentru scalabilitate, dreptul de atribuire directă va rămâne o politică configurabilă în administrare, chiar dacă pilotul folosește regula strictă de mai sus.

### Raportează o problemă

Poate genera unul sau mai multe taskuri și folosește prioritate, SLA de răspuns și SLA de rezolvare.

### Solicită o aprobare

MVP-ul include un flux simplu: depusă, în analiză, aprobată sau respinsă. Pragurile financiare, aprobările multiple și delegarea avansată rămân pentru modulul dedicat de aprobări.

### Trimite o sugestie

Folosește un flux simplu de evaluare și poate genera un task dacă este acceptată.

## Întrebări rămase

- furnizorul conturilor de e-mail existente;
- cine administrează conturile și resetarea PIN-ului;
- diviziile reale și asocierea locațiilor;
- departamentele fiecărei locații;
- categoriile din interiorul celor trei tipuri de cereri;
- persoanele sau rolurile care aprobă fiecare familie de solicitări;
- SLA-urile pilotului;
- regulile de acces pentru External Partner.
