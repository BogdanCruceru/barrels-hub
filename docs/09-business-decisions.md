# Decizii de business confirmate

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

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

### Manager Authority · decizii aprobate pentru Slice 1

Pentru `PROBLEM_REPORT`, raportarea obișnuită poate fi trimisă fără divizie. Atribuirea cere o divizie autorizată și un executant eligibil. Executive Manager și Location Manager atribuie direct în aria aplicabilă când au executanți eligibili. Division Manager poate alege raportarea obișnuită și primește opțiunea de atribuire bifată implicit când poate atribui. În lipsa executanților confirmați de backend, managerul poate raporta problema.

Responsabilitățile se cumulează prin granturi complete aplicabile locației și diviziei, fără alegerea manuală a rolului. Slice 1 folosește configurația administrativă existentă. Product Owner a acceptat UX Slice 1 cu 7/7 verificări. Cele trei categorii administrative și reunirea editorului se revizuiesc pentru Slice 3.

### Manager Authority · decizii aprobate pentru Slice 2

Divizia de triaj rămâne opțională la raportarea unei probleme. O divizie aleasă adaugă managerii ei autorizați la aria de triaj a locației. Managerul de divizie poate atribui în aria exactă sau redirecționa o problemă neatribuită între diviziile active ale aceleiași locații. Motivul este opțional. Istoricul sursei și destinației, actorul și momentul sunt obligatorii.

Raportorul primește informare în Inbox, fără Push. Doar managerii de divizie eligibili ai destinației primesc Push de redirecționare. Granturile suprapuse produc o singură acțiune de triaj și o singură intenție logică per destinatar. Workload rămâne orientat către Taskuri. Slice 2 este un candidat local.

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
