#!/bin/bash
set -euo pipefail
# /input and /trusted are immutable mounts. The working tree exists only in tmpfs.
mkdir -p /tmp/home
cp -R --no-preserve=ownership /app/. /work/
cp -R --no-preserve=ownership /input/. /work/
cd /work
# Execute the reviewed build scripts directly. pnpm 11 otherwise tries to
# reinstall a relocated node_modules tree; runtime installs are forbidden here.
node packages/contracts/node_modules/typescript/bin/tsc -p packages/contracts/tsconfig.json
case "$1" in
  web)
    # Trusted Vitest definition/tests; candidate source is the only replaced input.
    cp -R --no-preserve=ownership /candidate/src/. apps/web/src/
    # Candidate test files are not the approved test definition.
    while IFS= read -r -d '' file; do cp "$file" "apps/web/src/${file#/input/apps/web/src/}"; done < <(find /input/apps/web/src -type f \( -name '*.spec.ts' -o -name '*.spec.tsx' -o -name '*.test.ts' -o -name '*.test.tsx' \) -print0)
    cd apps/web
    node node_modules/vitest/vitest.mjs run src/TasksPage.task-access.http.mounted.spec.tsx src/RequestsPage.request-access.http.mounted.spec.tsx src/auth.mounted.spec.tsx src/CreateRequestPage.mounted.spec.tsx \
      src/pwa.spec.ts src/pwa.mounted.spec.tsx src/pwa-update-safety.spec.ts src/pwa-handoff.verifier.spec.ts \
      src/JustificationInbox.mounted.spec.tsx src/TaskAttention.mounted.spec.tsx \
      --passWithNoTests=false --reporter=json --outputFile=/tmp/web-tests.json >/tmp/web-test-output 2>&1 || { node /trusted/check-vitest.mjs /tmp/web-tests.json /tmp/web-test-output; exit 1; }
    node /trusted/check-vitest.mjs /tmp/web-tests.json
    node node_modules/typescript/bin/tsc -b --pretty false
    node node_modules/vite/bin/vite.js build
    ;;
  api)
    cp /trusted/first-administrator.integration.spec.ts apps/api/src/auth/first-administrator.integration.spec.ts
    cd apps/api
    node node_modules/vitest/vitest.mjs run src/work-requests/linked-approvals.contract.spec.ts --passWithNoTests=false --reporter=json --outputFile=/tmp/api-tests.json >/tmp/api-test-output 2>&1 || { node /trusted/check-vitest.mjs /tmp/api-tests.json /tmp/api-test-output; exit 1; }
    node /trusted/check-vitest.mjs /tmp/api-tests.json
    BH103_CLEAN_START_POSTGRES_URL=postgres://postgres:temporary@127.0.0.1:5432/compatibility_test node node_modules/vitest/vitest.mjs run src/auth/first-administrator.integration.spec.ts --passWithNoTests=false --reporter=json --outputFile=/tmp/pg-tests.json >/tmp/pg-test-output 2>&1 || { node /trusted/check-vitest.mjs /tmp/pg-tests.json /tmp/pg-test-output; exit 1; }
    node /trusted/check-vitest.mjs /tmp/pg-tests.json
    ;;
  server)
    cd apps/api
    node node_modules/typescript/bin/tsc -p tsconfig.build.json --incremental false
    cd /work
    cp /trusted/server.spec.ts apps/api/test/devtest-evidence-server.spec.ts
    cp -R --no-preserve=ownership /candidate/src/. apps/web/src/
    cd apps/api
    exec node node_modules/vitest/vitest.mjs run test/devtest-evidence-server.spec.ts --passWithNoTests=false
    ;;
  probe)
    exec node /trusted/probe.mjs
    ;;
  *) exit 1 ;;
esac
