# Update Manager — local offline prototype

Open `index.html` directly as a local file. It is a synthetic, in-memory demonstration; it does not read the real registry, call the offline API validator, contact providers or authorize deployment. UNKNOWN/BLOCKED are explanatory demo states. The confirmation is a local simulation only and is lost when the page closes. NO DEPLOYMENT EXECUTED.

This directory is outside the Web Vite root and is not copied into the served Web runtime image. Do not add it to `apps/web/public`, route it through the customer application or publish it. Real preflight and release require the separately authorized [manual runbook](../../docs/RELEASE-ROLLBACK.md#manual-update-manager-mvp).

The API/Web cards show synthetic active and latest deployments separately. Their source and timestamps are not authenticated provider evidence. The independent TypeScript contract validates untrusted snapshots conservatively; this standalone page does not call it or any backend. A claimed authenticated source is never proof of authentication.

## Local read-only status server

After the API build, start `node apps/api/dist/update-manager/local-status-server.js` in an interactive Windows terminal. Enter a unique, hard-to-guess local passphrase of at least 20 characters without echo, open the loopback URL shown in that terminal, and enter user `operator` and the same passphrase in the browser's native authentication dialog. Keep the terminal and browser profile private. Ctrl+C stops the server; its in-memory session expires after 15 minutes. The browser may retain native authentication during its session; close the browser profile when finished. A session is not Windows account attestation and cannot defend against a compromised operator account or browser profile.

The server listens only on 127.0.0.1, requires exact Host and browser request metadata, and returns no-store responses. It issues a session cookie inaccessible to page JavaScript; credentials are not placed in the URL or page. The page remains outside the customer Web build. Railway status is read-only, the active deployment is UNKNOWN, and no deployment is authorized. Opening the file directly continues to show synthetic offline data only.

Railway failures are shown as fixed diagnostic categories; generic execution failure does not establish a cause. Diagnostics omit raw output, credentials and paths. A successful diagnostic build does not establish that the Railway read works in the existing server process; stop and restart it manually before checking.
