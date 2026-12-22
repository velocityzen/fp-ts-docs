import { defineConfig } from "vitest/config";

const nightly = process.env["PROPERTY_TESTS"] === "nightly";

export default defineConfig({
  test: {
    coverage: { include: ["src/**/*.ts"] },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/*.test.ts"],
          // Examples run in child processes and the parser builds whole programs.
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: "properties",
          include: ["tests/properties/**/*.test.ts"],
          setupFiles: ["tests/properties/setup.ts"],
          // Hegel runs every case of a property inside one test.
          testTimeout: nightly ? 1_800_000 : 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: "fuzz",
          include: ["tests/fuzz/**/*.test.ts"],
          setupFiles: ["tests/fuzz/setup.ts"],
          testTimeout:
            process.env["FUZZ_CASES"] === undefined ? 300_000 : 86_400_000,
        },
      },
      {
        extends: true,
        test: {
          name: "memory",
          include: ["tests/memory/**/*.test.ts"],
          // The leak tests force garbage collections. The small heap makes a
          // function that keeps too much fail here, not on a user's machine.
          pool: "forks",
          execArgv: ["--expose-gc", "--max-old-space-size=256"],
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: "bench",
          include: [],
          benchmark: { include: ["bench/**/*.bench.ts"] },
          // Node's own import, as the CLI runs: Vite's module runner turns
          // every imported call into a getter call, which would be timed too.
          experimental: { viteModuleRunner: false },
          // Setting up a large library takes a few seconds, and a slow stage runs a few times.
          hookTimeout: 120_000,
          testTimeout: 600_000,
        },
      },
    ],
  },
});
