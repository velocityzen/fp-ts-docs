import type * as hegel from "@hegeldev/hegel";
import * as hegelTest from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { isExcluded } from "../../src/file-system.ts";
import { chance, count, pick, soup } from "./support.ts";

const SEGMENTS = [
  "src",
  "lib",
  "internal",
  "a.ts",
  "index.ts",
  "a.d.ts",
  ".hidden",
  "x y",
  "é",
  "a-b",
  "_c",
  "test.spec.ts",
];

const GLOBS = [
  "src/**",
  "**/*.ts",
  "src/internal/*",
  "*.ts",
  "src/a.ts",
  "**/internal/**",
  "{src,lib}/**",
  "src/[ab].ts",
  "**/*.d.ts",
  "**/.hidden",
  "lib",
  "**",
];

/** A path segment: a usual one, or any text without `/`, and without `\`, which separates segments on Windows. */
const segment = (tc: hegel.TestCase): string =>
  chance(tc) ? pick(tc, SEGMENTS) : soup(tc, 4).replace(/[/\\]/g, "") || "x";

/** A relative path of 1 to 4 segments. */
const path = (tc: hegel.TestCase): string =>
  Array.from({ length: count(tc, 1, 4) }, () => segment(tc)).join("/");

const globs = (tc: hegel.TestCase): ReadonlyArray<string> =>
  tc.draw(gs.arrays(gs.sampledFrom(GLOBS), { maxSize: 3 }));

test("leading `./` segments on the path or on a glob change nothing", () => {
  hegelTest.test((tc) => {
    const exclude = globs(tc);
    const file = path(tc);
    const dots = () => "./".repeat(count(tc, 0, 2));
    expect(isExcluded(exclude.map((g) => dots() + g))(dots() + file)).toBe(
      isExcluded(exclude)(file),
    );
  });
});

test("a path without glob characters excludes itself", () => {
  hegelTest.test((tc) => {
    // Characters that a glob reads as patterns, and `.` segments that it skips.
    const file = path(tc).replace(/[*?[\]{}()!+@\\]/g, "_");
    tc.assume(!file.split("/").some((part) => part === "." || part === ".."));
    expect(isExcluded([file])(file)).toBe(true);
  });
});

test("no glob excludes no path", () => {
  hegelTest.test((tc) => {
    expect(isExcluded([])(path(tc))).toBe(false);
  });
});

test("a path is excluded when one of its globs excludes it", () => {
  hegelTest.test((tc) => {
    const exclude = globs(tc);
    const file = path(tc);
    expect(isExcluded(exclude)(file)).toBe(
      exclude.some((g) => isExcluded([g])(file)),
    );
  });
});
