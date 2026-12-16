import * as O from "fp-ts/lib/Option.js";
import { assert, describe, expect, test } from "vitest";
import * as Markdown from "../src/markdown.ts";
import * as M from "../src/model.ts";
import { navigation } from "../src/outline.ts";
import { environment, parseFixture } from "./support.ts";

const modules = parseFixture("sample", ["src/internal.ts"]);
const { config } = environment("sample").env;
const options = {
  printWidth: config.printWidth,
  singleQuote: config.singleQuote,
};

describe("printModule", () => {
  test("prints docs-ts's page", async () => {
    for (const { module, order } of navigation(modules)) {
      await expect(
        Markdown.printModule(module, order, options),
      ).toMatchFileSnapshot(
        `__snapshots__/markdown/${module.path.join("/")}.md`,
      );
    }
  });

  test("links repeated headings to the right one", () => {
    const module = modules[2];
    assert(module !== undefined);
    const page = Markdown.printModule(module, 3, options);
    expect(page).toContain("- [model](#model)");
    expect(page).toContain("  - [Box (class)](#box-class)");
    expect(page).toContain("    - [of (static method)](#of-static-method)");
  });
});

describe("deprecations", () => {
  const [module] = parseFixture("deprecations");
  if (module === undefined) throw new Error("no module");
  const page = Markdown.printModule(module, 1, options);

  test("print what the tag says between the description and the signature", () => {
    expect(page).toContain(
      [
        "## ~~toArrayLimited~~",
        "Same as [`toArrayPar`](#toarraypar).",
        "**Deprecated**",
        "Use [`toArrayPar`](#toarraypar). Kept as an alias, to be removed in 2.0.0.",
        "**Signature**",
      ].join("\n\n"),
    );
    expect(page).toContain(
      [
        "### ~~all~~ (method)",
        "The values, in order.",
        "**Deprecated**",
        "Read `values` instead.",
        "It goes in 2.0.0.",
        "**Signature**",
      ].join("\n\n"),
    );
  });

  test("print nothing more for a tag without text", () => {
    expect(page).toContain(
      "## ~~toList~~\n\nSays nothing about what replaces it.\n\n**Signature**",
    );
  });
});

const documentable = (name: string, examples: ReadonlyArray<string>) =>
  M.Documentable(name, O.none, O.none, false, examples, O.none);

/** A module with examples and one constant. */
const moduleOf = (
  path: ReadonlyArray<string>,
  examples: ReadonlyArray<string> = [],
  signature = "export declare const md: string",
): M.Module =>
  M.Module(
    documentable("m", examples),
    path,
    `src/${path.join("/")}`,
    [],
    [],
    [],
    [],
    [M.Constant(documentable("md", []), signature)],
    [],
  );

const ticks = (n: number): string => "`".repeat(n);

describe("categories", () => {
  test.each(["__proto__", "constructor", "toString"])(
    "a category named %s, a key of every object, keeps its items",
    (category) => {
      const module = M.Module(
        documentable("m", []),
        ["m.ts"],
        "src/m.ts",
        [],
        [],
        [],
        [],
        [
          M.Constant(
            M.Documentable("map", O.none, O.none, false, [], O.some(category)),
            "export declare const map: string",
          ),
        ],
        [],
      );
      const page = Markdown.printModule(module, 1, options);
      expect(page).toContain(`\n# ${category}\n`);
      expect(page).toContain("\n## map\n");
    },
  );
});

describe("code blocks", () => {
  test("a line of three backticks in an example gets a fence of four", () => {
    const example = `const md = \`\n${ticks(3)}ts\nx\n${ticks(3)}\n\``;
    expect(
      Markdown.printModule(moduleOf(["m.ts"], [example]), 1, options),
    ).toContain(`**Example**\n\n${ticks(4)}ts\n${example}\n${ticks(4)}\n\n`);
  });

  test("a line of three backticks in a signature gets a fence of four", () => {
    const signature = `export declare const md: /*\n${ticks(3)}\n*/ string`;
    expect(
      Markdown.printModule(moduleOf(["m.ts"], [], signature), 1, options),
    ).toContain(`**Signature**\n\n${ticks(4)}ts\n${signature}\n${ticks(4)}\n`);
  });

  test("the fence is longer than the longest run of backticks", () => {
    const example = `a ${ticks(5)} b`;
    expect(
      Markdown.printModule(moduleOf(["m.ts"], [example]), 1, options),
    ).toContain(`${ticks(6)}ts\n${example}\n${ticks(6)}\n`);
  });

  test("code with fewer than three backticks in a row keeps a fence of three", () => {
    const example = "const s = `a${b}` + ``";
    expect(
      Markdown.printModule(moduleOf(["m.ts"], [example]), 1, options),
    ).toContain(`**Example**\n\n${ticks(3)}ts\n${example}\n${ticks(3)}\n\n`);
  });
});

describe("front matter", () => {
  const title = (path: ReadonlyArray<string>): string | undefined =>
    Markdown.printModule(moduleOf(path), 1, options).split("\n")[1];

  test.each([
    ["[id].ts", "'[id].ts'"],
    ["@x.ts", "'@x.ts'"],
    ["!x.ts", "'!x.ts'"],
    ["*x.ts", "'*x.ts'"],
    ["'x.ts", "'''x.ts'"],
    ["a: b.ts", "'a: b.ts'"],
    ["x #y.ts", "'x #y.ts'"],
    [":x.ts", "':x.ts'"],
    ["- x.ts", "'- x.ts'"],
    [" x.ts", "' x.ts'"],
  ])(
    "a title that YAML reads as syntax goes in single quotes: %s",
    (name, yaml) => {
      expect(title([name])).toBe(`title: ${yaml}`);
    },
  );

  test.each([
    [["Option.ts"]],
    [["data", "Option.ts"]],
    [["-x.ts"]],
    [["a:b.ts"]],
    [["a#b.ts"]],
    [["it's.ts"]],
    [["data", "[id] b.ts"]],
  ])("a title that YAML reads back as it is stays plain: %j", (path) => {
    expect(title(path)).toBe(`title: ${path.join("/")}`);
  });

  test.each([
    ["a\n---\nb.ts", String.raw`"a\x0a---\x0ab.ts"`],
    ["a\x01b.ts", String.raw`"a\x01b.ts"`],
    ['a\r"b.ts', String.raw`"a\x0d\"b.ts"`],
  ])(
    "a title with a line break or a control character goes in double quotes, escaped: %j",
    (name, yaml) => {
      expect(title([name])).toBe(`title: ${yaml}`);
    },
  );

  test("a lone surrogate in a title becomes U+FFFD, as in a UTF-8 file", () => {
    expect(title([`a${String.fromCharCode(0xd800)}b.ts`])).toBe(
      `title: a${String.fromCharCode(0xfffd)}b.ts`,
    );
  });
});

describe("_config.yml", () => {
  test("a new one names the theme, search and the project", () => {
    expect(Markdown.newConfigYml(config)).toBe(
      [
        "remote_theme: pmarsceill/just-the-docs",
        "",
        "# Enable or disable the site search",
        "search_enabled: true",
        "",
        "# Aux links for the upper right navigation",
        "aux_links:",
        "  'sample on GitHub':",
        "    - 'https://github.com/acme/sample'",
      ].join("\n"),
    );
  });

  test("an existing one keeps everything else", () => {
    const previous =
      "remote_theme: old\nsearch_enabled: false\ncolor_scheme: dark\naux_links:\n  'x on GitHub':\n    - 'https://old'";
    expect(Markdown.updateConfigYml(previous, config)).toBe(
      "remote_theme: pmarsceill/just-the-docs\nsearch_enabled: true\ncolor_scheme: dark\naux_links:\n  'sample on GitHub':\n    - 'https://github.com/acme/sample'",
    );
  });

  test("an existing one with CRLF line ends gets the new GitHub link and keeps its line ends", () => {
    const previous =
      "remote_theme: old\r\nsearch_enabled: false\r\naux_links:\r\n  'x on GitHub':\r\n    - 'https://old'\r\n";
    expect(Markdown.updateConfigYml(previous, config)).toBe(
      "remote_theme: pmarsceill/just-the-docs\r\nsearch_enabled: true\r\naux_links:\r\n  'sample on GitHub':\r\n    - 'https://github.com/acme/sample'\r\n",
    );
  });

  test("a quote in the project name or the homepage is written twice", () => {
    const quoted = {
      ...config,
      projectName: "it's",
      projectHomepage: "https://github.com/o'brien/lib",
    };
    const link =
      "  'it''s on GitHub':\n    - 'https://github.com/o''brien/lib'";
    expect(Markdown.newConfigYml(quoted).endsWith(`\n${link}`)).toBe(true);
    expect(
      Markdown.updateConfigYml(Markdown.newConfigYml(config), quoted),
    ).toBe(Markdown.newConfigYml(quoted));
  });

  test("the GitHub link of a project name with a line break goes in double quotes and is updated again", () => {
    const previous = Markdown.newConfigYml({
      ...config,
      projectName: "my\nlib",
      theme: "a\nb",
    });
    expect(previous.split("\n").slice(-2)).toEqual([
      String.raw`  "my\x0alib on GitHub":`,
      "    - 'https://github.com/acme/sample'",
    ]);
    expect(previous.split("\n")[0]).toBe(String.raw`remote_theme: "a\x0ab"`);
    expect(Markdown.updateConfigYml(previous, config)).toBe(
      Markdown.newConfigYml(config),
    );
  });

  test("the GitHub link of a project name with a blank is updated again", () => {
    const previous = Markdown.newConfigYml({
      ...config,
      projectName: "my lib",
    });
    expect(Markdown.updateConfigYml(previous, config)).toBe(
      Markdown.newConfigYml(config),
    );
  });
});
