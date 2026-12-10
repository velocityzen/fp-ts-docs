import * as O from "fp-ts/lib/Option.js";
import { describe, expect, test } from "vitest";
import * as Config from "../src/config.ts";
import { left, right } from "./support.ts";

const pkg = right(
  Config.decodePackageJson({
    name: "lib",
    repository: {
      type: "git",
      url: "git+https://github.com/acme/mono.git",
      directory: "packages/lib",
    },
  }),
);

describe("decode", () => {
  test("accepts docs-ts settings and the new ones", () => {
    expect(
      right(
        Config.decode({
          srcDir: "lib",
          exclude: ["lib/internal*.ts"],
          enforceVersion: false,
          outputs: ["markdown", "html"],
          sourceUrl: false,
          printWidth: 100,
        }),
      ),
    ).toEqual({
      srcDir: "lib",
      exclude: ["lib/internal*.ts"],
      enforceVersion: false,
      outputs: ["markdown", "html"],
      sourceUrl: false,
      printWidth: 100,
    });
  });

  test("explains what is wrong", () => {
    const error = left(
      Config.decode({ srcDir: 1, outputs: ["pdf"], printWidth: 10 }),
    );
    expect(error).toContain("srcDir");
    expect(error).toContain("pdf");
    expect(error).toContain("an integer of at least 40");
  });

  test("an example timeout is a whole number of milliseconds a Node timer can wait", () => {
    // Node throws on a fraction and cuts a longer delay to 1 ms.
    for (const exampleTimeout of [0, -1, 0.5, 2_147_483_648, 1e10]) {
      expect(left(Config.decode({ exampleTimeout }))).toContain(
        "a whole number of milliseconds from 1 to 2147483647",
      );
    }
    for (const exampleTimeout of [1, 30_000, 2_147_483_647]) {
      expect(right(Config.decode({ exampleTimeout }))).toEqual({
        exampleTimeout,
      });
    }
  });
});

test("unknownKeys lists the keys it does not know", () => {
  expect(
    Config.unknownKeys({ srcDir: "src", srcdir: "x", theme: "t" }),
  ).toEqual(["srcdir"]);
  expect(Config.unknownKeys([1])).toEqual([]);
});

describe("package.json", () => {
  test("needs a name", () => {
    expect(left(Config.decodePackageJson({ version: "1.0.0" }))).toContain(
      "Unable to decode package.json",
    );
  });

  test("repository URLs in every usual form", () => {
    for (const [repository, url] of [
      ["acme/lib", "https://github.com/acme/lib"],
      ["github:acme/lib", "https://github.com/acme/lib"],
      ["gitlab:acme/lib", "https://gitlab.com/acme/lib"],
      ["git@github.com:acme/lib.git", "https://github.com/acme/lib"],
      ["git+ssh://git@github.com/acme/lib.git", "https://github.com/acme/lib"],
      ["https://github.com/acme/lib.git", "https://github.com/acme/lib"],
      [{ url: "git://github.com/acme/lib" }, "https://github.com/acme/lib"],
    ] as const) {
      expect(Config.repositoryUrl(repository)).toEqual(O.some(url));
    }
  });

  test("the source URL follows the repository's directory", () => {
    expect(Config.defaultSourceUrl(pkg)).toEqual(
      O.some("https://github.com/acme/mono/blob/HEAD/packages/lib/"),
    );
  });
});

describe("resolve", () => {
  const defaults = Config.getDefaultConfig(pkg);

  test("defaults follow docs-ts", () => {
    expect(defaults).toMatchObject({
      projectName: "lib",
      projectHomepage: "https://github.com/acme/mono",
      srcDir: "src",
      outDir: "docs",
      theme: "pmarsceill/just-the-docs",
      enableSearch: true,
      enforceDescriptions: false,
      enforceExamples: false,
      enforceVersion: true,
      exclude: [],
    });
  });

  test("the file wins, outputs are listed once and a source URL ends with a slash", () => {
    const config = Config.resolve(defaults, {
      outputs: ["json", "json"],
      sourceUrl: "https://example.com/src",
    });
    expect(config.outputs).toEqual(["json"]);
    expect(config.sourceUrl).toEqual(O.some("https://example.com/src/"));
    expect(Config.resolve(defaults, { sourceUrl: false }).sourceUrl).toEqual(
      O.none,
    );
  });
});
