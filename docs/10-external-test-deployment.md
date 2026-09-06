# Publicare pentru testare externă

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## Arhitectura aleasă

Pentru testarea externă, Barrels Hub folosește trei servicii cu responsabilități separate:

| Serviciu | Rol |
|---|---|
| Railway — `barrels-hub-api` | API NestJS public, cu domeniu HTTPS. |
| Railway — `barrels-hub-web` | Interfața React/PWA publică, cu domeniu HTTPS. |
| Supabase | PostgreSQL persistent pentru utilizatori, cereri, taskuri, audit și notificări. |

Resend va fi adăugat după publicarea inițială pentru e-mailuri tranzacționale. Cheia Resend rămâne exclusiv în API.

## Înainte de primul deployment

1. Repository-ul trebuie publicat ca **privat** într-un cont GitHub controlat de Barrels.
2. Se creează un proiect Supabase într-o regiune europeană și se copiază connection string-ul PostgreSQL pentru aplicații persistente/pooler.
3. Se creează un proiect Railway conectat la repository.
4. Se creează două servicii Railway din același repository: API și Web.

Nu se copiază în GitHub, în chat sau în frontend: `DATABASE_URL`, `JWT_SECRET`, parolele sau cheile Resend/Supabase.

## Configurarea serviciului API Railway

- Dockerfile path: `Dockerfile.api`;
- healthcheck path: `/api/v1/health`;
- variabile:

```env
DATA_STORE=postgres
DATABASE_URL=<connection-string Supabase>
JWT_SECRET=<secret aleator de minimum 32 caractere>
WEB_ORIGIN=https://<domeniul-serviciului-web>.up.railway.app
```

`PORT` este configurat automat de Railway. La prima pornire, API-ul aplică schema bazei de date și adaugă conturile demo numai dacă ele nu există deja.

## Configurarea serviciului Web Railway

- Dockerfile path: `Dockerfile.web`;
- build argument / build variable:

```env
VITE_API_URL=https://<domeniul-serviciului-api>.up.railway.app/api/v1
```

Variabila `VITE_API_URL` este publică în bundle-ul web; de aceea poate conține numai URL-ul API, niciodată secrete.

## Acceptanță pentru primul link extern

- adresa web se deschide dintr-o fereastră incognito și de pe telefon;
- un Executive Manager se poate autentifica și vede `Administrare`;
- un cont Staff nu vede administrarea;
- se poate crea o sesizare și se poate atribui un task;
- datele există în continuare după restartul serviciului API;
- endpointul API de health răspunde cu `status: ok` și `storage: postgres`.

## După primul deployment

1. se dezactivează sau se schimbă parolele conturilor demo;
2. se creează conturi individuale pentru testeri;
3. se activează Resend pentru e-mailuri operaționale;
4. se configurează un subdomeniu propriu, de exemplu `hub.barrels.ro`;
5. se stabilește o politică de backup și restaurare pentru baza Supabase.
