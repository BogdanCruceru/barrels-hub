# Browser dashboard candidate

This is a separate local candidate, outside the customer Web application and Desktop launcher. The synthetic section uses a fixed synthetic reader and is visibly separate from Railway observations. The Railway section can request active deployments for approved targets using the local operator's OAuth session. Synthetic SUCCESS does not establish health, compatibility or authorization; there is no deployment executor.

From the worktree root, build the API into a new isolated output directory using the installed dependencies:

```powershell
$out = Join-Path (Get-Location) ('.browser-dashboard-build-' + [guid]::NewGuid().ToString('N'))
node apps/api/node_modules/typescript/bin/tsc -p apps/api/tsconfig.build.json --outDir $out --incremental false
node (Join-Path $out 'update-manager/browser-dashboard.js')
```

Enter a unique temporary passphrase of at least 20 characters in the terminal, without echo. Open the exact `http://127.0.0.1:<port>/` address printed by the server and use the browser authentication dialog with username `operator` and the same passphrase. Click **Încarcă simularea**. Ctrl+C stops the server. The session cookie is HttpOnly and expires after 15 minutes. Close the browser profile after use; browser Basic credentials may persist for that browser session. Treat the Windows account and browser profile as trusted; this does not defend against compromised same-user processes.

The **Conectează Railway** action starts the existing authorization-code/PKCE flow in a separate browser window. The operator must explicitly approve any real OAuth login; do not use this action during offline tests. The fixed callback listens on 127.0.0.1:43187 and may fail if the port is occupied. The access token stays in backend memory and is discarded on local logout, local-session replacement or expiry, server shutdown, or OAuth expiry. Closing the window alone does not sign out. Use **Închide sesiunea** or stop the server. No credential or OAuth result is stored in browser storage. The browser must allow the OAuth popup.

The **Citește status Railway** action uses the fixed authenticated collector in the dashboard backend. Only its identity-bound in-memory provenance marker can yield VERIFIED, and only while both operator and OAuth sessions remain valid. The display expires after at most 30 seconds or at either session's expiry, whichever comes first. Missing, contradictory, injected and stale reports remain UNKNOWN; refresh failure clears the displayed results. Logout clears the display, including other tabs that receive the logout broadcast. Never promote JSON or mocked data to authenticated evidence. Real OAuth/browser acceptance for this integration has not been performed.

The offline `browser-oauth.spec.ts` integration test starts and stops a loopback server, simulates the callback and token exchange, checks the backend session after acceptance, requests synthetic status, then checks invalidation on logout. Related suites cover expired sessions, CSRF and exchange failures. They do not prove the result of a real Railway login or exercise a normal Chrome profile.

The separate `browser-chrome-acceptance.spec.ts` test uses `playwright-core` and Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe`, with a new temporary profile. It starts local test servers, intercepts the Railway authorization navigation, exchanges a synthetic response and blocks other browser requests. It tests the synthetic UI, login, callback, cross-origin requests, logout and expiry. It closes the browser and servers and removes only its own temporary profile. From `apps/api`, run `node node_modules/vitest/vitest.mjs run src/update-manager/browser-chrome-acceptance.spec.ts --no-file-parallelism`. Chrome may require a normal Windows process outside a restricted Codex sandbox; never disable browser or Windows security to run it. This is mocked acceptance, not a real OAuth test.

Access denials return only fixed diagnostic codes: `HOST_OR_PEER_INVALID`, `ORIGIN_INVALID`, `NAVIGATION_METADATA_INVALID`, `FETCH_METADATA_INVALID`, `LOGIN_RATE_LIMITED`, `LOGIN_REQUIRED_OR_INVALID`, `SESSION_REQUIRED_OR_INVALID` or `CSRF_CHECK_FAILED`. Five failed login attempts block further login until restart. These codes do not record request headers or credentials. The earlier Chrome-profile failure remains UNKNOWN because no diagnostic was recorded at the time. Do not capture authorization headers, cookies, OAuth callback URLs or browser-profile data while investigating.

After the callback, **Verifică sesiunea OAuth** queries the authenticated local endpoint for `PENDING`, `CONNECTED`, `FAILED` or `DISCONNECTED`. `CONNECTED` only confirms that the in-memory token was accepted and the local operator session remains valid; it does not verify Railway deployments or authorize deployment. Callback-page navigation alone does not establish token acceptance.
