#!/bin/bash
# 0095-CHG: run the Editor unit tests headlessly in CI (Jenkins diaries-editor-pipeline, stage 'test').
# Runs in the pipeline's node:26-bookworm-slim container, from the diaries-editor directory.
# Installs Chromium for this run, installs the npm dependencies, then runs the whole Karma suite once.
# Results: test-results/karma-results.xml (JUnit). A failing test exits non-zero and stops the pipeline.
set -euo pipefail

echo "=== Installing Chromium ==="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends chromium > /dev/null
export CHROME_BIN=/usr/bin/chromium
"${CHROME_BIN}" --version

echo "=== Installing npm dependencies ==="
node --version
npm --version
npm ci --no-audit --no-fund

echo "=== Running the Karma suite ==="
rm -rf test-results
npx ng test --watch=false --karma-config=karma-ci.conf.js
