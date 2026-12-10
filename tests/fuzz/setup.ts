import * as hegel from "@hegeldev/hegel";

// Fuzzing runs more cases than the properties, and FUZZ_CASES sets how many
// (say 20000 for a long run). Inputs are large on purpose, so Hegel's checks
// for slow or large test cases do not apply.
hegel.registerProfile("fuzz", {
  testCases: Number(process.env.FUZZ_CASES ?? 300),
  derandomize: false,
  suppressHealthCheck: [
    hegel.HealthCheck.TooSlow,
    hegel.HealthCheck.TestCasesTooLarge,
    hegel.HealthCheck.LargeInitialTestCase,
  ],
});
hegel.setDefaultProfile("fuzz");
