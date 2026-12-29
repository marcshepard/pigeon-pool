import { defineConfig } from "@playwright/test";

// Pure data tests use the existing runner without browsers, servers, or DB setup.
export default defineConfig({
  testDir: "./tests",
  reporter: "list",
});
