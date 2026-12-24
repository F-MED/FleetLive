import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:42183";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL,
    channel: process.env.LOCAL_CHROME ? "chrome" : undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `dotnet run --no-build --project server --urls ${baseURL}`,
    url: `${baseURL}/api/health`,
    timeout: 60000,
    env: { VEHICLES: "200" },
  },
});
