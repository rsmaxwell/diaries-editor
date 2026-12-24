// 0100-CHG: quiet Vitest run: console output only from failing tests. Used by scripts/test.sh (CI) and
// scripts/windows/test.bat via `ng test --runner-config=vitest-quiet.config.mts`; plain `npm test` does
// not use it. The .mts extension makes Vite load it as an ES module.
// The Angular unit-test builder supplies the rest of the configuration (jsdom, setup file, test files).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Show console output only from failing tests; passing failure-path tests log expected errors.
    silent: 'passed-only',
  },
});
