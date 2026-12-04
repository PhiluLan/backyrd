import { defineConfig } from "@playwright/test";
const baseURL = process.env.BACKYRD_ADMIN_TEST_URL;
if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1" || new URL(baseURL).protocol !== "http:") {
  throw Error("Admin browser acceptance requires the isolated local built server.");
}
export default defineConfig({ testDir: "./e2e", timeout: 45_000, workers: 1, reporter: "line",
  use: { baseURL, channel: process.env.BACKYRD_ADMIN_TEST_CHANNEL || undefined, trace: "retain-on-failure", screenshot: "only-on-failure" } });
