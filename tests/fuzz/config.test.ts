import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import { expect, test } from "vitest";
import * as Config from "../../src/config.ts";
import { anyText } from "../properties/support.ts";

const KEYS = [
  "projectName",
  "projectHomepage",
  "srcDir",
  "outDir",
  "theme",
  "enableSearch",
  "enforceDescriptions",
  "enforceExamples",
  "enforceVersion",
  "exclude",
  "parseCompilerOptions",
  "examplesCompilerOptions",
  "outputs",
  "runExamples",
  "exampleTimeout",
  "tsconfig",
  "sourceUrl",
  "printWidth",
  "singleQuote",
  "name",
  "homepage",
  "repository",
  "url",
  "directory",
  "version",
  "",
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "valueOf",
  "prototype",
];

/** Repository forms package.json allows, and broken ones. */
const REPOSITORIES = [
  "a/b",
  "github:a/b",
  "gitlab:a/b",
  "bitbucket:a/b",
  "gist:123",
  "https://github.com/a/b",
  "https://github.com/a/b.git",
  "git+https://github.com/a/b.git",
  "git@github.com:a/b.git",
  "git+ssh://git@github.com/a/b.git",
  "ssh://git@gitlab.com/a/b",
  "git://github.com/a/b",
  "https://user:pass@github.com/a/b",
  "https://gitlab.com/group/sub/repo",
  "file:../a",
  "",
  "/",
  "a/",
  "/b",
  "a/b/c",
  "https://",
  "git@",
  "javascript:alert(1)",
  "https://github.com/a/b/",
  " a/b ",
  "a/b\n",
];

/** Numbers at and past every boundary the settings have. */
const NUMBERS = [
  0,
  -0,
  1,
  -1,
  0.5,
  39,
  40,
  41,
  120,
  1e3,
  2_147_483_647,
  2_147_483_648,
  1e10,
  1e300,
  -1e300,
  Number.MAX_SAFE_INTEGER + 2,
  5e-324,
  Infinity,
  -Infinity,
];

/** Any JSON value, with objects keyed mostly by the configuration's own keys. */
const json: gs.PrintableGenerator<unknown> = gs.recursive(
  gs.oneOf<unknown>(
    gs.just(null),
    gs.booleans(),
    gs.integers({ minValue: -100, maxValue: 200 }),
    gs.integers(),
    gs.floats({ allowNan: false }),
    gs.sampledFrom(NUMBERS),
    gs.text({ maxSize: 12 }),
    gs.text({ maxSize: 200 }),
    gs.sampledFrom([
      "html",
      "markdown",
      "json",
      "HTML",
      "md",
      "src",
      "",
      ".",
      "..",
      "/",
      "../outside",
      "C:\\x",
      "**/*.ts",
      ...REPOSITORIES,
    ]),
  ),
  (inner) =>
    gs.oneOf<unknown>(
      gs.arrays(inner, { maxSize: 6 }),
      gs
        .maps(gs.oneOf(gs.sampledFrom(KEYS), gs.text({ maxSize: 8 })), inner, {
          maxSize: 8,
        })
        .map((m) => Object.fromEntries(m)),
      // As JSON.parse builds it: `__proto__` an own key, not the prototype.
      gs
        .maps(gs.sampledFrom(KEYS), inner, { maxSize: 8 })
        .map((m): unknown =>
          JSON.parse(
            JSON.stringify(Object.fromEntries(m), (_, v: unknown) =>
              typeof v === "number" && !Number.isFinite(v) ? null : v,
            ),
          ),
        ),
    ),
);

test("any JSON decodes as a configuration that works, or is explained", () => {
  hegel.test((tc) => {
    const value = tc.draw(json);
    const decoded = Config.decode(value);
    Config.unknownKeys(value);
    if (E.isLeft(decoded)) {
      expect(decoded.left.length).toBeGreaterThan(0);
      return;
    }
    const config = Config.resolve(
      Config.getDefaultConfig({ name: "fuzz" }),
      decoded.right,
    );
    // What the settings feed: a Node timer and the line width.
    expect(
      Number.isInteger(config.exampleTimeout) &&
        config.exampleTimeout >= 1 &&
        config.exampleTimeout < 2 ** 31,
    ).toBe(true);
    expect(Number.isInteger(config.printWidth) && config.printWidth >= 40).toBe(
      true,
    );
  });
});

test("any JSON decodes as a package.json, with a web address for its repository, or is explained", () => {
  hegel.test((tc) => {
    const value = tc.draw(
      gs.oneOf(
        json,
        gs
          .sampledFrom(REPOSITORIES)
          .map((repository) => ({ name: "p", repository })),
      ),
    );
    const decoded = Config.decodePackageJson(value);
    if (E.isLeft(decoded)) {
      expect(decoded.left.length).toBeGreaterThan(0);
      return;
    }
    const config = Config.getDefaultConfig(decoded.right);
    for (const url of [
      O.toUndefined(Config.repositoryUrl(decoded.right.repository)),
      O.toUndefined(config.sourceUrl),
    ]) {
      if (url !== undefined) expect(url).toMatch(/^https:\/\/[^/\s]+\/\S/);
    }
  });
});

test("a repository address of any text is read in linear time", () => {
  hegel.test((tc) => {
    const repository = tc.draw(gs.booleans())
      ? anyText(tc, 20_000)
      : `git@${"a".repeat(tc.draw(gs.integers({ minValue: 0, maxValue: 20_000 })))}:${anyText(tc, 200)}`;
    const start = performance.now();
    Config.repositoryUrl(repository);
    const elapsed = performance.now() - start;
    tc.target(elapsed, "milliseconds");
    expect(elapsed).toBeLessThan(250);
  });
});
