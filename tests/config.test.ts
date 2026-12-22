import * as O from "fp-ts/lib/Option.js";
import { describe, expect, test, vi } from "vitest";
import * as Config from "../src/config.ts";
import * as Docs from "../src/docs.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import { memoryLogger } from "../src/logger.ts";
import { fixture, left, right } from "./support.ts";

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

test("unknownKeys knows every key of the configuration and lists __proto__ and constructor", () => {
  expect(
    Config.unknownKeys(
      JSON.parse(
        '{"__proto__": {"srcDir": "x"}, "constructor": 1, "srcDir": "src"}',
      ),
    ),
  ).toEqual(["__proto__", "constructor"]);
  expect(Config.unknownKeys(Config.getDefaultConfig({ name: "p" }))).toEqual(
    [],
  );
  expect(Config.unknownKeys(null)).toEqual([]);
  expect(Config.unknownKeys(["srcdir"])).toEqual([]);
});

test("an invalid value that nests too deep to show gives a Left", () => {
  // Node 22 and 24 do this on their own, thousands of levels deep.
  const stringify = vi.spyOn(JSON, "stringify").mockImplementation(() => {
    throw new RangeError("Maximum call stack size exceeded");
  });
  try {
    expect(left(Config.decode([]))).toBe(
      "an invalid value nests too deep to show",
    );
    expect(left(Config.decodePackageJson([]))).toBe(
      "Unable to decode package.json:\nan invalid value nests too deep to show",
    );
  } finally {
    stringify.mockRestore();
  }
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
      ["git+ssh://git@github.com:acme/lib.git", "https://github.com/acme/lib"],
      ["https://github.com/acme/lib.git", "https://github.com/acme/lib"],
      [{ url: "git://github.com/acme/lib" }, "https://github.com/acme/lib"],
    ] as const) {
      expect(Config.repositoryUrl(repository)).toEqual(O.some(url));
    }
  });

  test("a port is not a part of the path", () => {
    expect(
      Config.repositoryUrl("ssh://git@gitlab.example.com:2222/group/repo.git"),
    ).toEqual(O.some("https://gitlab.example.com/group/repo"));
  });

  test("a #committish is not a part of the address", () => {
    expect(Config.repositoryUrl("github:user/repo#main")).toEqual(
      O.some("https://github.com/user/repo"),
    );
    expect(
      Config.repositoryUrl("git+https://github.com/user/repo.git#main"),
    ).toEqual(O.some("https://github.com/user/repo"));
    expect(
      Config.defaultSourceUrl({
        name: "p",
        repository: "git+https://github.com/user/repo.git#main",
      }),
    ).toEqual(O.some("https://github.com/user/repo/blob/HEAD/"));
  });

  test("the gitlab shorthand allows subgroups", () => {
    expect(Config.repositoryUrl("gitlab:group/sub/repo")).toEqual(
      O.some("https://gitlab.com/group/sub/repo"),
    );
    expect(Config.repositoryUrl("github:group/sub/repo")).toEqual(O.none);
  });

  test("a relative path names no repository", () => {
    expect(Config.repositoryUrl("../sibling")).toEqual(O.none);
    expect(Config.repositoryUrl("./acme/lib")).toEqual(O.none);
    expect(Config.repositoryUrl("https://github.com/acme/../lib")).toEqual(
      O.none,
    );
  });

  test("the address of a page of a repository names the repository", () => {
    for (const [repository, url, sourceUrl] of [
      [
        "https://github.com/a/b/tree/x",
        "https://github.com/a/b",
        "https://github.com/a/b/blob/HEAD/",
      ],
      [
        "https://github.com/a/b.git/issues",
        "https://github.com/a/b",
        "https://github.com/a/b/blob/HEAD/",
      ],
      ["https://bitbucket.org/a/b/src/main", "https://bitbucket.org/a/b", ""],
      [
        "https://gitlab.com/g/sub/p/-/tree/main",
        "https://gitlab.com/g/sub/p",
        "https://gitlab.com/g/sub/p/-/blob/HEAD/",
      ],
    ] as const) {
      expect(Config.repositoryUrl(repository), repository).toEqual(O.some(url));
      expect(
        Config.defaultSourceUrl({ name: "p", repository }),
        repository,
      ).toEqual(sourceUrl === "" ? O.none : O.some(sourceUrl));
    }
  });

  test("a GitHub, Bitbucket or GitLab path too short for a repository names none", () => {
    for (const repository of [
      "https://github.com/a",
      "https://bitbucket.org/a/",
      "https://gitlab.com/g/-/tree/main",
      "https://github.com/a/..git/tree",
    ]) {
      expect(Config.repositoryUrl(repository), repository).toEqual(O.none);
    }
  });

  test("the source URL follows the repository's directory", () => {
    expect(Config.defaultSourceUrl(pkg)).toEqual(
      O.some("https://github.com/acme/mono/blob/HEAD/packages/lib/"),
    );
  });

  test("the host decides between GitHub and GitLab, in any letter case", () => {
    expect(
      Config.defaultSourceUrl({
        name: "p",
        repository: "user/gitlab.com-tools",
      }),
    ).toEqual(O.some("https://github.com/user/gitlab.com-tools/blob/HEAD/"));
    expect(
      Config.defaultSourceUrl({
        name: "p",
        repository: "https://GitHub.com/u/r",
      }),
    ).toEqual(O.some("https://github.com/u/r/blob/HEAD/"));
    expect(
      Config.defaultSourceUrl({
        name: "p",
        repository: "https://GITLAB.COM/u/r",
      }),
    ).toEqual(O.some("https://gitlab.com/u/r/-/blob/HEAD/"));
  });

  test("the source URL has no empty or dot segment from the directory", () => {
    const sourceUrl = (directory: string) =>
      Config.defaultSourceUrl({
        name: "p",
        repository: { url: "acme/mono", directory },
      });
    expect(sourceUrl("")).toEqual(
      O.some("https://github.com/acme/mono/blob/HEAD/"),
    );
    expect(sourceUrl("/")).toEqual(
      O.some("https://github.com/acme/mono/blob/HEAD/"),
    );
    expect(sourceUrl("./packages/a")).toEqual(
      O.some("https://github.com/acme/mono/blob/HEAD/packages/a/"),
    );
    expect(sourceUrl("../elsewhere")).toEqual(O.none);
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

  test("a key set to undefined is the same as a missing key", () => {
    expect(Config.resolve(defaults, { srcDir: undefined }).srcDir).toBe("src");
  });

  test("an empty source URL hides the source links, as false does", () => {
    expect(Config.resolve(defaults, { sourceUrl: "" }).sourceUrl).toEqual(
      O.none,
    );
  });

  test("an override set to undefined keeps the value of the configuration file", async () => {
    const config = right(
      await Docs.readConfig({ overrides: { exclude: undefined } })({
        cwd: fixture("sample"),
        fileSystem: nodeFileSystem,
        logger: memoryLogger(),
      })(),
    );
    expect(config.exclude).toEqual(["src/internal.ts"]);
  });
});
