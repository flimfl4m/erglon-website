// npm run test:e2e: against `npm run preview` (the real local site: dist/ through PHP 8.1 with the database).
// Tests share one database and one site folder, so they run one at a time.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT || 4530);
// WebGL without a GPU (the exploded core's full tier), as headless Chromium otherwise has none on this machine.
const webgl = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // The HTML report keeps the pictures some tests attach (the core at five points); it never opens by itself.
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 }, launchOptions: webgl } },
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions: webgl }, grepInvert: /@desktop/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@smoke/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@smoke/ },
  ],
});
