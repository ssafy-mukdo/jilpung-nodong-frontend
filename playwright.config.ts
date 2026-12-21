import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:5174'
export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL,
    viewport: { width: 1360, height: 860 },
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 5174', url: baseURL },
})
