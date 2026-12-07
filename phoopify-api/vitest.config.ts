import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./test/setup.ts"],
    // Each test file gets its own in-memory Postgres (PGlite), so files never share data.
    pool: "forks",
  },
});
