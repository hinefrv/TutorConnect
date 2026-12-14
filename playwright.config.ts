import { defineConfig } from "@playwright/test";

/**
 * Browser checks against built servers and a throwaway database:
 *   npm run build -w apps/api && npm run build -w apps/web
 *   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
 * The database name must contain "test": the setup seeds accounts into it.
 */
const database = process.env.E2E_DATABASE_URL ?? "";
if (!/\/[^/?]*test[^/?]*(\?|$)/.test(database)) {
  throw new Error("Set E2E_DATABASE_URL to a database whose name contains 'test'.");
}

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 180_000,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    // Set PW_CHANNEL=msedge to use an installed browser instead of Chromium.
    channel: process.env.PW_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node dist/src/main",
      cwd: "apps/api",
      url: "http://localhost:3001/api/v1/auth/csrf-token",
      reuseExistingServer: false,
      env: {
        DATABASE_URL: database,
        PORT: "3001",
        WEB_ORIGIN: "http://localhost:3000",
        JWT_ACCESS_SECRET: "browser-test-access-secret",
        JWT_REFRESH_SECRET: "browser-test-refresh-secret",
        EMAIL_DEV_MODE: "true",
        RESEND_API_KEY: "",
        // Never the real Claude API from a test.
        ANTHROPIC_API_KEY: "test-key",
        ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
        INDEX_WORKER: "off",
        SUMMARY_WORKER: "off",
        TRANSCRIPTION_WORKER: "off",
      },
    },
    {
      command: "npm run start",
      cwd: "apps/web",
      url: "http://localhost:3000",
      reuseExistingServer: false,
    },
  ],
});
