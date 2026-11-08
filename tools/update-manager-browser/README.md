# Browser dashboard candidate

This is a separate local candidate, outside the customer Web application and Desktop launcher. It uses the existing authenticated loopback server with a **fixed synthetic reader**. The optional Railway OAuth session is separate from the simulated dashboard and can exchange an authorization code, but performs no deployment queries and supplies no provider observations. Each displayed SHA, timestamp and status is simulated and unverified; active deployment and all cross-instance comparisons remain UNKNOWN. Synthetic SUCCESS does not establish health, compatibility or authorization.

From the worktree root, build the API into a new isolated output directory using the installed dependencies:

```powershell
$out = Join-Path (Get-Location) ('.browser-dashboard-build-' + [guid]::NewGuid().ToString('N'))
node apps/api/node_modules/typescript/bin/tsc -p apps/api/tsconfig.build.json --outDir $out --incremental false
node (Join-Path $out 'update-manager/browser-dashboard.js')
```

Enter a unique temporary passphrase of at least 20 characters in the terminal, without echo. Open the exact `http://127.0.0.1:<port>/` address printed by the server and use the browser authentication dialog with username `operator` and the same passphrase. Click **Încarcă simularea**. Ctrl+C stops the server. The session cookie is HttpOnly and expires after 15 minutes. Close the browser profile after use; browser Basic credentials may persist for that browser session. Treat the Windows account and browser profile as trusted; this does not defend against compromised same-user processes.

The **Conectează Railway** action starts the existing authorization-code/PKCE flow in a separate browser window. The operator must explicitly approve any real OAuth login; do not use this action during offline tests. The fixed callback listens on 127.0.0.1:43187 and may fail if the port is occupied. The access token stays in backend memory and is discarded on local logout, local-session replacement or expiry, server shutdown, or OAuth expiry. Closing the window alone does not sign out. Use **Închide sesiunea** or stop the server. No credential or OAuth result is stored in browser storage; no live deployment observations are connected in this step. The browser must allow the OAuth popup.

OAuth cannot safely be reused as live browser evidence by simply forwarding the Desktop result: its verified provenance is bound to a separate child-process/host integrity check, absent from this server. A future live integration requires a separately reviewed in-process trust boundary, target binding and explicit authorization. Never promote JSON or mocked data to authenticated evidence. Manual OAuth/browser acceptance has not been performed for this integration.

The offline `browser-oauth.spec.ts` integration test starts and stops a loopback server, simulates the callback and token exchange, checks the backend session after acceptance, requests synthetic status, then checks invalidation on logout. Related suites cover expired sessions, CSRF and exchange failures. They do not prove the result of a real Railway login or exercise a normal Chrome profile.

The separate `browser-chrome-acceptance.spec.ts` test uses `playwright-core` and Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe`, with a new temporary profile. It starts local test servers, intercepts the Railway authorization navigation, exchanges a synthetic response and blocks other browser requests. It tests the synthetic UI, login, callback, cross-origin requests, logout and expiry. It closes the browser and servers and removes only its own temporary profile. From `apps/api`, run `node node_modules/vitest/vitest.mjs run src/update-manager/browser-chrome-acceptance.spec.ts --no-file-parallelism`. Chrome may require a normal Windows process outside a restricted Codex sandbox; never disable browser or Windows security to run it. This is mocked acceptance, not a real OAuth test.

For a `BLOCKED` response, the server can reject an unexpected Host, Origin or Fetch Metadata, or lock further login attempts after five failed credentials until restart. These are possible causes only: without a sanitized record of the specific rejection, the earlier Chrome-profile failure remains UNKNOWN. Do not capture authorization headers, cookies, OAuth callback URLs or browser-profile data while investigating.
