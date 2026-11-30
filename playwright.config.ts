import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "fs";
const exe = process.env.PW_CHROMIUM_PATH || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
const baseURL = process.env.TEST_BASE_URL || "http://localhost:3000";
export default defineConfig({
  testDir: "./e2e", timeout: 60_000, expect: { timeout: 10_000 }, fullyParallel: false, workers: 1, retries: 0, reporter: [["list"]],
  use: { baseURL, trace: "off", screenshot: "only-on-failure", launchOptions: exe ? { executablePath: exe } : {} },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile/ },
  ],
});
