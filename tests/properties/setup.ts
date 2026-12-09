import * as hegel from "@hegeldev/hegel";

// Hegel picks its profile from the environment: `development` locally (100
// cases, random seed, failures saved in .hegel/) and `ci` on a CI server
// (derandomized, no example database). PROPERTY_TESTS=nightly searches deeper.
if (process.env["PROPERTY_TESTS"] === "nightly") {
  hegel.registerProfile("nightly", { testCases: 2000, derandomize: false });
  hegel.setDefaultProfile("nightly");
}
