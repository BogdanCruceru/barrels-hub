# Commercial API TLS-only — v18 candidate

Local-only candidate based directly on the published Commercial application commit `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`. It adds verified PostgreSQL TLS to the API without v19/v20 migration or application features. It does not update Web, branding, Push, workers, permissions or the deployed service. It does not authorize live configuration changes, push, deployment, credential rotation or database migration.

## Commercial API configuration for a separately approved release

- `COMMERCIAL_STARTUP_MODE`: set `verify-legacy-v18` for the Commercial API. Startup validates LEGACY provenance, the exact migration ledger and required schema structures inside a read-only PostgreSQL transaction; it refuses incompatible databases and never initializes or migrates them. Other instances retain their existing startup behavior when this variable is absent. This protects startup, not normal API writes after startup.
- The mode refuses startup if `DEMO_USERS_ENABLED`, `ATTACHMENTS_ENABLED`, or `WEB_PUSH_DELIVERY_ENABLED` is enabled: the existing demo seeder and workers can write or send notifications on startup. They are not automatically disabled or reconfigured. A previous read-only observation recorded Commercial Push delivery as enabled; its current setting must be checked and an explicitly approved operational solution is required before enabling this mode. Do not silently turn off notifications.
- `DATABASE_TLS_MODE`: configure `verify-full` on the Commercial API service. If absent, the old behavior remains and this release does **not** guarantee TLS. An empty or invalid value fails startup.
- `DATABASE_TLS_CA_PEM`: configure the full public CA PEM obtained from the authenticated Commercial Supabase Database Settings, including line breaks. Verify its fingerprint independently before use. This is the public certificate, not a private key or password.
- `DATABASE_URL`: retain the existing Commercial API secret and server DNS name. The URL must contain no query parameters in verified mode, because `pg` parses them and can override programmatic host or TLS options. Do not print, copy into source, or include its value in operational records.

The API refuses a missing, invalid or expired CA, IP-literal server name, conflicting URL parameters, unsafe process-level certificate override, or an untrusted/mismatched/non-TLS server. Both normal and operator PostgreSQL pools use the same verified options. Legacy behavior of all other deployments remains unchanged unless their configuration is explicitly changed.

## Local validation and future activation

The TLS handshake tests use locally generated synthetic certificates and a loopback-only fixture. A separate synthetic PostgreSQL 17 test starts the full Nest API over verified TLS against LEGACY v18, verifies its health response and checks that the v18 migration ledger and synthetic administrator are unchanged. Local results do not prove a hosted session uses TLS.

The following are a future plan, not authorization. The previous TLS-only commit does not include the read-only startup guard; deploy this revised candidate only after separate approval and resolution of the worker prerequisite:

1. Reconfirm the exact Commercial project/environment/API service, current commit, branch, watch rules, configuration, CA provenance and fingerprint, and database identity. Assess the earlier potentially exposed database credential and exposed OAuth/session tokens; remediation requires separate authorization. Record a recovery decision for the historical-only checkpoint.
2. Obtain explicit Product Owner approval for the precise Railway variable changes, source promotion and deployment. Arrange a rollback that does not silently restore insecure traffic. Review whether redeploying with the new settings may introduce downtime.
3. Apply the approved Commercial API-only configuration and promote the reviewed TLS-only commit through the agreed mechanism. The API starts on v18; do not promote the v20 candidate or run schema migration. Confirm no Web or other instance is changed.
4. Verify the running deployment, logs and health. Verify encrypted API-to-pooler traffic and certificate/hostname validation by a safe deployment-specific method; `pg_stat_ssl` on the database's pooler-to-database leg alone does not prove the API-to-pooler leg. Verify administrator login and renewable session with authorized test credentials. Check for errors and preserve existing data.
5. If there is a failure, keep the service closed to unsafe fallback and follow the separately approved rollback plan. Previous code can reintroduce an unverified or unencrypted connection; a code rollback is not a security fix. Do not enable Supabase's SSL-enforcement switch until every legitimate database client is known to work with TLS; that switch can disconnect clients and requires separate approval.

RISK: high for the live security configuration/deployment, including downtime or plaintext fallback if rollback is careless. No backup or restore was performed as part of this preparation; code rollback does not recover data or rotate credentials.
