import { defineConfig, devices } from '@playwright/test'

// Tests share one server and one runbooks folder, so they run one at a time.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:2665',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'npm run build && node e2e/serve-fixtures.ts',
    url: 'http://127.0.0.1:2665',
    // Never reuse: a server already on 2665 is probably the real one, with real runbooks the tests would change.
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
