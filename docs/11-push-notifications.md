# Notificări push în fundal

## Web Push · 17 decembrie 2026

Pentru configurarea curentă și permisiuni folosiți [ghidul Web Push](11-generic-web-push.md) și [rezultatele pe instanțe](PUSH-LIFECYCLE-20261217.md). Plafonul comun este de 20 de abonamente active neexpirate per cont. DEV Android 4/4 PASS confirmat de Product Owner. Commercial și Barrels au trecut verificările tehnice. Acceptarea fizică Push rămâne în așteptare pentru ambele. Secțiunile anterioare de mai jos descriu implementarea inițială.

Aplicația trimite alerte push către managerii eligibili ai locației atunci când un task este blocat sau marcat rezolvat. Alertele pot fi primite chiar dacă aplicația nu este deschisă.

## Configurare Railway

În serviciul **API** Railway, adaugă valorile din fișierul local `.env.push-notifications`:

- `VAPID_SUBJECT` — o adresă reală de contact, în forma `mailto:nume@domeniu.ro`;
- `VAPID_PUBLIC_KEY`;
- `VAPID_PRIVATE_KEY`.

Fișierul cu chei este ignorat de Git și nu trebuie încărcat, trimis sau adăugat în repository. După salvare, declanșează un redeploy al serviciului API.

## Activare pe telefon

1. Deschide aplicația instalată.
2. Autentifică-te cu contul care trebuie să primească alerte.
3. Apasă **Activează alertele** și acceptă permisiunea sistemului.
4. Repetă pentru fiecare telefon sau browser pe care vrei să primești alerte.

## Verificare

Un tehnician marchează un task ca `Blocat` sau `Rezolvat`. Managerii abonați, cu acces la locația taskului, trebuie să primească o notificare Barrels Hub. Atingerea notificării deschide Inbox-ul aplicației.
