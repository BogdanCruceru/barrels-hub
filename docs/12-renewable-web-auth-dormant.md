# Autentificare Web renewable — design dormant

Acest document descrie codul Web pregătit pentru sesiuni renewable. Nu autorizează și nu descrie activarea în production. Comportamentul implicit rămâne autentificarea legacy.

## Starea implicită

Flag-ul de build `VITE_AUTH_RENEWABLE_SESSIONS_MODE` activează clientul nou numai pentru valoarea exactă `enabled`. Variabila lipsă, `disabled` și orice valoare necunoscută selectează fluxul legacy. Repository-ul nu setează valoarea de activare în niciun mediu.

Clientul renewable folosește numai ruta same-origin `/api/v1`; nu folosește `VITE_API_URL`, care rămâne contractul clientului legacy. Această separare previne trimiterea cookie-ului refresh către un origin configurabil și este compatibilă cu proxy-urile Vite și Caddy deja dormante.

## Compatibilitate dual-stack

| Web | API | Comportament |
|---|---|---|
| legacy implicit | renewable disabled | Fluxul curent rămâne neschimbat. |
| legacy implicit | renewable enabled | Loginurile nemarcate și tokenurile legacy continuă să funcționeze. |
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

Schimbarea se oprește cu flag-ul Web dormant. Înainte de orice activare production sunt necesare separat: configurarea și validarea proxy-ului same-origin, secretele și politica API, originul permis exact, validarea multi-tab într-un browser production-like și un plan observabil de rollout/rollback. Niciunul dintre acești pași nu este executat de această schimbare.
