# Commercial API PostgreSQL TLS — local candidate

This change is local only. It does not configure or deploy any Railway or Supabase resource. The currently deployed Commercial API is not certified as using TLS by this change.

For an independently approved Commercial deployment, configure these variables **on the Commercial API service only**:

- `DATABASE_TLS_MODE`: selects the fail-closed mode that requires encryption and verifies the database server certificate and DNS identity.
- `DATABASE_TLS_CA_PEM`: the complete public CA certificate downloaded from the authenticated Commercial Supabase Database Settings, preserved as PEM with its line breaks. It is a public certificate, not the database password or private key.
- `DATABASE_URL`: retain the existing Commercial database connection secret. In the verified mode its URL must contain no query parameters, because driver parsing can override connection and TLS options. Never put the connection string in source, logs or this document.

The required TLS variables must be set and verified before starting the new Commercial API. If `DATABASE_TLS_MODE` is absent, existing legacy behavior is retained for other installations; that behavior does not provide this change's TLS guarantee. An empty or unrecognized mode, missing/invalid/expired CA, IP-literal server address, conflicting URL SSL parameter or process-level TLS verification bypass causes startup failure. In the verified mode the PostgreSQL driver requires a TLS server, trusts only the configured CA and validates the DNS name. Do not suppress validation or turn off TLS to recover availability.

The same TLS options are applied to normal runtime and the existing operator PostgreSQL connection. The existing bounded pre-SQL connection retry, transaction and uncertain-commit handling remain unchanged. Existing dedicated migration CLI has a separate CA-file and fingerprint interface; it is not configured by these runtime variables.

Before any approved deployment, independently confirm the CA's provenance and fingerprint and the live Commercial configuration without exposing secrets, prepare the exact target-specific change, establish rollback and verify database/user/session preservation. After an approved deployment, verify API health, logs, administrator login and session renewal, and independently establish that the running API uses encrypted, hostname-validated PostgreSQL. A successful local TLS test does not certify the running service. Do not enable server-side SSL enforcement before all legitimate clients have been confirmed compatible; changing that provider setting can interrupt clients and requires separate approval.

The prior unencrypted local connection and previously exposed authentication tokens remain security incidents until the appropriate database credential and affected sessions/tokens are rotated or revoked under separate authorization. A code rollback does not restore or rotate credentials and must not silently reintroduce plaintext access. Prior to deployment, confirm the current recovery and writer-exclusion plan for any separate schema migration.
