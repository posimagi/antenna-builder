import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4175/preview/";
export default defineConfig({
  testDir: "test", outputDir: "../../test-results/web", workers: 1,
  timeout: 45_000, expect: { timeout: 15_000 }, reporter: "list",
  webServer: { command: "vite preview --base /preview/ --port 4175 --strictPort --host 127.0.0.1", url: baseURL },
  use: { baseURL, viewport: { width: 1400, height: 920 }, actionTimeout: 8_000, screenshot: "only-on-failure" },
  projects: [
    // Only start an installed Chromium channel when explicitly requested.
    ...(process.env.WEB_CHANNEL ? [{ name: "chromium", use: { browserName: "chromium" as const, channel: process.env.WEB_CHANNEL } }] : []),
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
