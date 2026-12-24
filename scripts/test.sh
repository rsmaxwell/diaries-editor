#!/bin/bash
# 0095-CHG, 0100-CHG: run the Editor unit tests (Vitest, Node + jsdom) in CI.
# Called by diaries-editor-pipeline (stage `test`) from the diaries-editor directory. Writes a JUnit report to
# test-results/vitest-results.xml and shows console output only from failing tests (vitest-quiet.config.mts).
# --quiet hides only the test-bundle size table; build errors, warnings and test failures are still shown.
# No browser is needed.
set -euo pipefail

echo "=== Installing npm dependencies ==="
node --version
npm --version
npm ci --no-audit --no-fund

echo "=== Running the Vitest suite ==="
rm -rf test-results
npx ng test --watch=false --quiet --runner-config=vitest-quiet.config.mts --reporters=dot --reporters=junit \
  --output-file=test-results/vitest-results.xml
