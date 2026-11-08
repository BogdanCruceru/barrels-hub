# Browser dashboard candidate

This is a separate local candidate, outside the customer Web application and Desktop launcher. It uses the existing authenticated loopback server with a **fixed synthetic reader**. No OAuth session, Railway CLI, provider request, token or deployment executor is connected. Each SHA, timestamp and status is simulated and unverified; active deployment and all cross-instance comparisons remain UNKNOWN. Synthetic SUCCESS does not establish health, compatibility or authorization.

From the worktree root, build the API into a new isolated output directory using the installed dependencies:

```powershell
$out = Join-Path (Get-Location) ('.browser-dashboard-build-' + [guid]::NewGuid().ToString('N'))
node apps/api/node_modules/typescript/bin/tsc -p apps/api/tsconfig.build.json --outDir $out --incremental false
node (Join-Path $out 'update-manager/browser-dashboard.js')
```

Enter a unique temporary passphrase of at least 20 characters in the terminal, without echo. Open the exact `http://127.0.0.1:<port>/` address printed by the server and use the browser authentication dialog with username `operator` and the same passphrase. Click **Încarcă simularea**. Ctrl+C stops the server. The session cookie is HttpOnly and expires after 15 minutes. Close the browser profile after use; browser Basic credentials may persist for that browser session. Treat the Windows account and browser profile as trusted; this does not defend against compromised same-user processes.

OAuth cannot safely be reused as live browser evidence by simply forwarding the Desktop result: its verified provenance is bound to a separate child-process/host integrity check, absent from this server. A future live integration requires a separately reviewed in-process trust boundary, secure session/CSRF behavior, target binding and explicit authorization. Never promote JSON or mocked data to authenticated evidence.
