// 0095-CHG: Karma configuration for CI (Jenkins diaries-editor-pipeline, stage 'test').
// Local runs (`ng test`, `npm test`) keep using the Angular built-in configuration; this file is only used with
// `ng test --karma-config=karma-ci.conf.js`. It is the Angular default configuration plus a headless Chromium
// launcher for containers and a JUnit report for Jenkins (test-results/karma-results.xml).
const path = require('node:path');

module.exports = function (config) {
  config.set({
    basePath: '',
    frameworks: ['jasmine'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('karma-jasmine-html-reporter'),
      require('karma-coverage'),
      require('karma-junit-reporter'),
    ],
    jasmineHtmlReporter: {
      suppressAll: true,
    },
    coverageReporter: {
      dir: path.join(__dirname, 'coverage', 'diaries-editor'),
      subdir: '.',
      reporters: [{ type: 'html' }, { type: 'text-summary' }],
    },
    junitReporter: {
      outputDir: 'test-results',
      outputFile: 'karma-results.xml',
      useBrowserName: false,
    },
    reporters: ['dots', 'junit'],
    browsers: ['ChromeHeadlessNoSandbox'],
    customLaunchers: {
      // Chrome in a container: no sandbox, no GPU, no /dev/shm (as Angular's built-in launcher of the same name).
      // The window size matters: headless Chrome defaults to 800x600, which leaves Karma's test iframe shorter
      // than AutoHideBar.SHORT_SCREEN (max-height 30rem), so the page header switches to its auto-hiding mode
      // and its 4 s show timer keeps the menu tests from becoming stable. A desktop-sized window matches the
      // conditions of local `ng test` runs.
      ChromeHeadlessNoSandbox: {
        base: 'ChromeHeadless',
        flags: ['--no-sandbox', '--headless', '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1920,1080'],
      },
    },
    singleRun: true,
    restartOnFileChange: false,
  });
};
