import { assert, describe, expect, test } from "vitest";
import * as Markdown from "../src/markdown.ts";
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
});
