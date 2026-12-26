import { defineConfig } from "@playwright/test";

export default defineConfig({ testDir: "test", outputDir: "../../test-results", timeout: 40_000, workers: 1, use: { actionTimeout: 6_000 }, reporter: [["list"]], expect: { timeout: 15_000 } });
