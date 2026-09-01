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

Un `401 auth_invalid` primit pentru access tokenul curent pornește refresh și repetă cererea o singură dată cu tokenul nou. Cererile concurente din aceeași pagină împart aceeași promisiune de refresh. Un răspuns întârziat pentru un token vechi reutilizează tokenul curent și nu invalidează sesiunea nouă. Coordonarea între taburi nu este introdusă în această etapă.

Logout-ul renewable așteaptă un refresh local deja pornit, apoi cere revocarea sesiunii curente. Starea din memorie este ștearsă numai după confirmarea logout-ului; o eroare temporară păstrează sesiunea locală, deoarece serverul păstrează intenționat cookie-ul când revocarea nu poate fi confirmată.

## Limita acestei schimbări

Schimbarea se oprește cu flag-ul Web dormant. Înainte de orice activare production sunt necesare separat: configurarea și validarea proxy-ului same-origin, secretele și politica API, originul permis exact, testarea multi-tab și un plan observabil de rollout/rollback. Niciunul dintre acești pași nu este executat de această schimbare.
