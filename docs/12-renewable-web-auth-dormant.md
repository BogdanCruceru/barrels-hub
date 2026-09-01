# Autentificare Web renewable — design dormant

Acest document descrie codul Web pregătit pentru sesiuni renewable. Nu autorizează și nu descrie activarea în production. Comportamentul implicit rămâne autentificarea legacy.

## Starea implicită

Flag-ul de build `VITE_AUTH_RENEWABLE_SESSIONS_MODE` acceptă două stări active explicite. Valoarea exactă `enabled` selectează clientul renewable global, iar valoarea exactă `pilot` îl selectează numai în browserul care a făcut opt-in. Variabila lipsă, `disabled` și orice valoare necunoscută selectează fluxul legacy. Repository-ul nu setează o valoare activă în niciun mediu.

Într-un build `pilot`, operatorul local poate folosi o singură dată parametrul `?renewablePilot=1`. Clientul persistă numai markerul boolean nesensibil `barrels.auth.renewable-pilot=1`, apoi elimină parametrul din adresă cu `history.replaceState`. `?renewablePilot=0` șterge explicit preferința. Valorile necunoscute, duplicate, imposibilitatea de a folosi storage-ul sau lipsa opt-in-ului păstrează browserul în legacy. Niciun token, principal, ID de utilizator ori secret nu este stocat în acest marker.

API-ul acceptă `disabled`, `pilot` și `enabled` în `AUTH_RENEWABLE_SESSIONS_MODE`. În `pilot`, `AUTH_RENEWABLE_PILOT_USER_IDS` este obligatoriu și conține numai UUID-uri exacte separate prin virgulă. Spațiile cosmetice sunt eliminate, iar valori vide, duplicate, wildcard-uri, username-uri sau UUID-uri invalide opresc pornirea cu eroarea generică de configurație. Allowlist-ul nu este enumerat sau logat. Verificarea cohortei se face după autentificarea normală și înainte de auditul de succes, crearea familiei, semnarea tokenului sau emiterea cookie-ului. Un utilizator valid din afara cohortei primește indisponibilitatea generică renewable, fără downgrade la legacy.

Clientul renewable folosește numai ruta same-origin `/api/v1`; nu folosește `VITE_API_URL`, care rămâne contractul clientului legacy. Această separare previne trimiterea cookie-ului refresh către un origin configurabil și este compatibilă cu proxy-urile Vite și Caddy deja dormante.

## Compatibilitate dual-stack

| Web | API | Comportament |
|---|---|---|
| legacy implicit | renewable disabled | Fluxul curent rămâne neschimbat. |
| legacy implicit | renewable enabled | Loginurile nemarcate și tokenurile legacy continuă să funcționeze. |
| legacy implicit | renewable pilot | Loginurile nemarcate rămân legacy; cohorta API nu este consultată. |
| pilot fără opt-in local | renewable pilot | Browserul rămâne pe fluxul legacy. |
| pilot cu opt-in local, utilizator în cohortă | renewable pilot | Loginul marcat poate crea sesiunea renewable. |
| pilot cu opt-in local, utilizator în afara cohortei | renewable pilot | Loginul marcat eșuează închis, fără familie, token, cookie sau fallback. |
| renewable activat explicit | renewable enabled | Loginul marcat emite access token scurt și cookie refresh HttpOnly. |
| renewable activat explicit | renewable disabled sau indisponibil | Clientul eșuează închis; nu face downgrade de login. |

La bootstrap, clientul verifică mai întâi tokenul legacy numai dacă acesta exista deja înainte de activarea Web, astfel încât utilizatorii conectați înainte de migrare să nu fie scoși imediat din aplicație. Dacă tokenul legacy lipsește sau este confirmat invalid, clientul încearcă refresh-ul HttpOnly. După pornirea fluxului renewable, un `401 auth_invalid` nu face downgrade la legacy, deoarece același răspuns poate însemna cookie lipsă, sesiune revocată sau reuse confirmat. Erorile de rețea, `503` și răspunsurile neașteptate nu declanșează fallback și nu șterg credentialele existente.

După primul bootstrap renewable reușit sau primul login marcat, tokenul și principalul legacy sunt șterse din `localStorage`. Access tokenul renewable rămâne doar în memoria paginii; cookie-ul refresh rămâne HttpOnly și este trimis numai cu cereri credentialed same-origin.

## Reînnoire și logout

Un `401 auth_invalid` primit pentru access tokenul curent pornește refresh și repetă cererea o singură dată cu tokenul nou. Cererile concurente din aceeași pagină împart aceeași promisiune de refresh. Un răspuns întârziat pentru un token vechi reutilizează tokenul curent și nu invalidează sesiunea nouă.

În modul renewable, taburile aceluiași origin coordonează refresh-ul printr-un canal `BroadcastChannel` versionat și, când browserul îl oferă, prin același Web Lock folosit de refresh și logout. Access tokenul poate fi transmis numai efemer între taburi; mesajele sunt validate strict, inclusiv structura JWT și identificatorul `sid` al familiei de sesiune. Un tab care așteaptă lock-ul adoptă tokenul anunțat de peer în loc să rotească din nou credentialul. Fără Web Locks, un `409 auth_refresh_conflict` așteaptă pentru o perioadă scurtă și limitată anunțul peer-ului și păstrează conflictul original dacă anunțul nu apare. Un `503` nu invalidează sesiunea, iar un `401 auth_invalid` confirmat sau un logout reușit invalidează memoria celorlalte taburi. Identificatorul familiei și generația mesajelor împiedică un succes vechi să reactiveze o sesiune revocată.

Dacă `BroadcastChannel` sau Web Locks nu sunt disponibile ori nu pot fi create, clientul revine controlat la single-flight-ul din tabul curent. Nu folosește `localStorage`, `sessionStorage` sau altă persistență drept mutex ori transport.

Logout-ul renewable așteaptă un refresh local deja pornit, apoi cere revocarea sesiunii curente. Starea din memorie este ștearsă numai după confirmarea logout-ului; o eroare temporară păstrează sesiunea locală, deoarece serverul păstrează intenționat cookie-ul când revocarea nu poate fi confirmată. În acest caz, interfața afișează mesajul „Deconectarea nu a putut fi confirmată. Încearcă din nou.” și permite reîncercarea.

## Limita acestei schimbări

Schimbarea se oprește cu modurile pilot dormante și fără valori active în repository. Înainte de orice activare production sunt necesare separat: configurarea și validarea proxy-ului same-origin, secretele și politica API, originul permis exact, cohorta reală, validarea multi-tab într-un browser production-like și un plan observabil de rollout/rollback. Niciunul dintre acești pași nu este executat de această schimbare.
