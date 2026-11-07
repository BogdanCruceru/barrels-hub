# Update Manager — local offline prototype

Open `index.html` directly as a local file. It is a synthetic, in-memory demonstration; it does not read the real registry, call the offline API validator, contact providers or authorize deployment. UNKNOWN/BLOCKED are explanatory demo states. The confirmation is a local simulation only and is lost when the page closes. NO DEPLOYMENT EXECUTED.

This directory is outside the Web Vite root and is not copied into the served Web runtime image. Do not add it to `apps/web/public`, route it through the customer application or publish it. Real preflight and release require the separately authorized [manual runbook](../../docs/RELEASE-ROLLBACK.md#manual-update-manager-mvp).
