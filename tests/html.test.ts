import * as fs from "node:fs";
import * as NodePath from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import * as Config from "../src/config.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import * as Html from "../src/html.ts";
import { memoryLogger } from "../src/logger.ts";
import {
  environment,
  parseFixture,
  right,
  temporaryDirectory,
} from "./support.ts";

const modules = parseFixture("sample", ["src/internal.ts"]);

describe("renderer", () => {
  const outDir = temporaryDirectory();
  const { env } = environment("sample", { outDir, outputs: ["html"] });
  const pages = new Map<string, string>();

  beforeAll(async () => {
    const rendered = right(await Html.renderer.render(modules)(env)());
    for (const file of rendered.files)
      pages.set(NodePath.relative(outDir, file.path), file.content);
    expect(rendered.clean).toEqual([`${outDir}/modules/**/*.html`]);
  });

  test("writes the pages at docs-ts's URLs, with the theme and search index", () => {
    expect([...pages.keys()].sort()).toEqual([
      ".nojekyll",
      "assets/app.js",
      "assets/search-index.js",
      "assets/style.css",
      "index.html",
      "modules/Maybe.ts.html",
      "modules/index.html",
      "modules/index.ts.html",
      "modules/math.ts.html",
    ]);
  });

  test("anchors match the Markdown pages'", () => {
    const page = pages.get("modules/Maybe.ts.html") ?? "";
    for (const id of [
      "maybe-overview",
      "constructors",
      "none",
      "box-class",
      "of-static-method",
      "maybe-type-alias",
    ]) {
      expect(page).toContain(`id="${id}"`);
    }
  });

  test("type names in signatures link to their documentation, across modules", () => {
    expect(pages.get("modules/Maybe.ts.html")).toContain(
      '<a href="#maybe-type-alias">Maybe</a>',
    );
  });

  test("source links point at the repository", () => {
    expect(pages.get("modules/Maybe.ts.html")).toContain(
      'href="https://github.com/acme/sample/blob/HEAD/src/Maybe.ts#L66"',
    );
  });

  test("relative links from nested pages", () => {
    const page = pages.get("modules/math.ts.html") ?? "";
    expect(page).toContain('href="../assets/style.css"');
    expect(page).toContain('href="../modules/Maybe.ts.html"');
    expect(page).toContain('aria-current="page">math</a>');
  });

  test("the search index lists modules, declarations and members", () => {
    const script = pages.get("assets/search-index.js") ?? "";
    const entries = JSON.parse(
      script.slice(script.indexOf("=") + 1, script.lastIndexOf(";")),
    ) as ReadonlyArray<{
      readonly n: string;
      readonly k: string;
      readonly u: string;
      readonly x?: 1;
    }>;
    expect(entries).toContainEqual(
      expect.objectContaining({
        n: "Maybe",
        k: "module",
        u: "modules/Maybe.ts.html",
      }),
    );
    expect(entries).toContainEqual(
      expect.objectContaining({
        n: "Box.isSome",
        k: "method",
        u: "modules/Maybe.ts.html#issome-method",
      }),
    );
    expect(entries).toContainEqual(
      expect.objectContaining({ n: "fold", x: 1 }),
    );
  });

  test("the theme files are the shipped ones", () => {
    expect(pages.get("assets/style.css")).toBe(
      fs.readFileSync(
        NodePath.join(import.meta.dirname, "..", "theme", "style.css"),
        "utf8",
      ),
    );
  });
});

/** The home page of a package with these files, and no modules. */
const homePage = async (
  files: Readonly<Record<string, string>>,
  pkg: Config.PackageJson = { name: "p", repository: "acme/lib" },
  overrides: Config.ConfigFile = {},
): Promise<string> => {
  const cwd = temporaryDirectory();
  for (const [path, content] of Object.entries(files)) {
    fs.mkdirSync(NodePath.dirname(NodePath.join(cwd, path)), {
      recursive: true,
    });
    fs.writeFileSync(NodePath.join(cwd, path), content);
  }
  const rendered = right(
    await Html.renderer.render([])({
      cwd,
      fileSystem: nodeFileSystem,
      logger: memoryLogger(),
      config: Config.resolve(Config.getDefaultConfig(pkg), {
        ...overrides,
        outputs: ["html"],
      }),
    })(),
  );
  const index = NodePath.join(cwd, "docs", "index.html");
  return rendered.files.find((file) => file.path === index)?.content ?? "";
};

describe("home page", () => {
  const SOURCE = "https://github.com/acme/lib/blob/HEAD/";
  const RAW = "https://github.com/acme/lib/raw/HEAD/";

  test("README links point at the repository, and images at its raw files, also through a reference or in angle brackets", async () => {
    const page = await homePage({
      "README.md": [
        "# lib",
        "",
        "[guide](./docs/guide.md) ![logo](logo.png) [spaced](<my file.md>) [ref][r] ![badge][b]",
        "",
        '[r]: docs/ref.md "Reference"',
        "[b]: ./badge.svg",
      ].join("\n"),
    });
    for (const attribute of [
      `href="${SOURCE}docs/guide.md"`,
      `src="${RAW}logo.png"`,
      `href="${SOURCE}my file.md"`,
      `href="${SOURCE}docs/ref.md" title="Reference"`,
      `src="${RAW}badge.svg"`,
    ]) {
      expect(page).toContain(attribute);
    }
  });

  test("an image in a README link loads the raw file, and the link goes to the viewer", async () => {
    const page = await homePage({ "README.md": "[![b](b.svg)](b.svg)" });
    expect(page).toContain(
      `<a href="${SOURCE}b.svg"><img src="${RAW}b.svg" alt="b"></a>`,
    );
  });

  test("img and source tags in README HTML load the raw files", async () => {
    const page = await homePage({
      "README.md": [
        '<p align="center">',
        "  <picture>",
        '    <source media="(prefers-color-scheme: dark)" srcset="./logo-dark.svg">',
        '    <img src="./logo.svg" alt="lib">',
        "  </picture>",
        "</p>",
      ].join("\n"),
    });
    expect(page).toContain(`srcset="${RAW}logo-dark.svg"`);
    expect(page).toContain(`<img src="${RAW}logo.svg" alt="lib">`);
  });

  test("a tags in README HTML go to the repository", async () => {
    const page = await homePage({
      "README.md": [
        '<p align="center">',
        '  <a href="./docs/"><img src="./logo.svg" alt="lib"></a>',
        "</p>",
        "",
        'Read <a href="CONTRIBUTING.md">the guide</a>.',
      ].join("\n"),
    });
    expect(page).toContain(
      `<a href="${SOURCE}docs/"><img src="${RAW}logo.svg" alt="lib"></a>`,
    );
    expect(page).toContain(`<a href="${SOURCE}CONTRIBUTING.md">the guide</a>`);
  });

  test("README images load from the raw files of GitHub, GitLab on any host, and Bitbucket", async () => {
    for (const [sourceUrl, raw] of [
      [
        "https://github.com/u/r/blob/main/packages/a/",
        "https://github.com/u/r/raw/main/packages/a/",
      ],
      ["https://GitHub.com/u/r/blob/HEAD/", "https://GitHub.com/u/r/raw/HEAD/"],
      [
        "https://gitlab.com/g/sub/p/-/blob/HEAD/",
        "https://gitlab.com/g/sub/p/-/raw/HEAD/",
      ],
      [
        "https://git.example.com/g/p/-/blob/main/",
        "https://git.example.com/g/p/-/raw/main/",
      ],
      [
        "https://bitbucket.org/u/r/src/main/",
        "https://bitbucket.org/u/r/raw/main/",
      ],
      // A host without a rule, and pages that are not files, stay as they are.
      ["https://example.com/u/r/blob/x/", "https://example.com/u/r/blob/x/"],
      [
        "https://github.com/u/r/tree/HEAD/",
        "https://github.com/u/r/tree/HEAD/",
      ],
      ["https://github.com/u/blob/", "https://github.com/u/blob/"],
    ] as const) {
      const page = await homePage(
        { "README.md": "![i](./i.png) [l](l.md)" },
        { name: "p" },
        { sourceUrl },
      );
      expect(page, sourceUrl).toContain(`src="${raw}i.png"`);
      expect(page, sourceUrl).toContain(`href="${sourceUrl}l.md"`);
    }
  });

  test("README links in code stay as they are", async () => {
    const page = await homePage({
      "README.md": ["`[a](a.md)`", "", "```", "[b](b.md)", "```"].join("\n"),
    });
    // A block without a language is highlighted as TypeScript, in spans.
    const text = page.replace(/<[^>]*>/g, "");
    expect(text).toContain("[a](a.md)");
    expect(text).toContain("[b](b.md)");
    expect(page).not.toContain(SOURCE);
  });

  test("README links with a scheme, a #fragment or a path from the root stay as they are", async () => {
    const page = await homePage({
      "README.md": "[a](https://example.com/a.md) [b](#usage) [c](/c.md)",
    });
    for (const attribute of [
      'href="https://example.com/a.md"',
      'href="#usage"',
      'href="/c.md"',
    ]) {
      expect(page).toContain(attribute);
    }
  });

  test("without a source URL, README links go to the pages of the site", async () => {
    const page = await homePage(
      { "README.md": "[a](./a.md#x)" },
      { name: "p" },
    );
    expect(page).toContain('href="./a.html#x"');
  });

  test("links in docs/index.md go to the pages of the site", async () => {
    const page = await homePage({
      "docs/index.md": "---\ntitle: Home\n---\n[other](./other.md#x)",
      "README.md": "[readme](readme.md)",
    });
    expect(page).toContain('href="./other.html#x"');
    expect(page).not.toContain("readme.md");
  });

  test("a docs/index.md with only front matter, empty or not, gives the README", async () => {
    for (const index of [
      "---\n---\n",
      "---\r\n---",
      "---\ntitle: Home\n---\n\n",
    ]) {
      expect(
        await homePage({ "docs/index.md": index, "README.md": "Readme text." }),
        JSON.stringify(index),
      ).toContain("Readme text.");
    }
  });

  test("front matter ends at its first closing line", async () => {
    const page = await homePage({
      "docs/index.md": "---\n---\nIndex text.\n\n---\n\nMore text.",
    });
    expect(page).toContain("Index text.");
    expect(page).toContain("More text.");
  });
});

test("the search index cannot close its script tag", () => {
  expect(
    Html.searchIndexScript([{ n: "</script>", k: "x", m: "", u: "", d: "" }]),
  ).not.toContain("</script>");
});

describe("deprecations", () => {
  const outDir = temporaryDirectory();
  const { env } = environment("deprecations", { outDir, outputs: ["html"] });
  let page = "";

  beforeAll(async () => {
    const rendered = right(
      await Html.renderer.render(parseFixture("deprecations"))(env)(),
    );
    page =
      rendered.files.find((file) =>
        file.path.endsWith(NodePath.join("modules", "index.ts.html")),
      )?.content ?? "";
  });

  const declaration = (id: string) => {
    const start = page.indexOf(`id="${id}"`);
    return page.slice(start, page.indexOf("</article>", start));
  };

  test("show what the tag says, as Markdown, under the description", () => {
    const decl = declaration("toarraylimited");
    expect(decl).toContain(
      '<div class="deprecation" role="note"><div class="deprecation-title">Deprecated</div><div class="prose"><p>Use <a href="#toarraypar"><code>toArrayPar</code></a>. Kept as an alias, to be removed in 2.0.0.</p></div></div>',
    );
    expect(decl.indexOf("Same as")).toBeLessThan(
      decl.indexOf('class="deprecation"'),
    );
    expect(decl.indexOf('class="deprecation"')).toBeLessThan(
      decl.indexOf('class="code signature"'),
    );
  });

  test("of class members too, every paragraph", () => {
    expect(declaration("all-method")).toContain(
      "<p>Read <code>values</code> instead.</p>\n<p>It goes in 2.0.0.</p>",
    );
  });

  test("only the badge for a tag without text", () => {
    const decl = declaration("tolist");
    expect(decl).toContain('<span class="badge deprecated">deprecated</span>');
    expect(decl).not.toContain('class="deprecation"');
  });
});

describe("qualified type names", () => {
  const outDir = temporaryDirectory();
  const { env } = environment("namespaces", { outDir, outputs: ["html"] });
  let page = "";

  beforeAll(async () => {
    const rendered = right(
      await Html.renderer.render(parseFixture("namespaces"))(env)(),
    );
    page =
      rendered.files.find((file) =>
        file.path.endsWith(NodePath.join("modules", "things.ts.html")),
      )?.content ?? "";
  });

  const qualified = (qualifier: string, inner: string) =>
    `${qualifier}<span class="tok-punctuation">.</span><span class="tok-type">${inner}</span>`;

  test("link through the module's namespaces, to that module, not a same-named type here", () => {
    expect(page).toContain(
      qualified("S", '<a href="shapes.ts.html#thing-interface">Thing</a>'),
    );
    expect(page).toContain(
      qualified("Shapes", '<a href="shapes.ts.html#thing-interface">Thing</a>'),
    );
    expect(page).toContain(
      'thing<span class="tok-punctuation">:</span> <span class="tok-type"><a href="#thing-interface">Thing</a></span>',
    );
  });

  test("stay unlinked under a package's namespace, even when a type here has the name", () => {
    expect(page).toContain(qualified("O", "Option"));
    expect(page).toContain(
      '<span class="tok-type"><a href="#option-interface">Option</a></span>',
    );
  });

  test("stay unlinked in examples, which import under names of their own", () => {
    const example = page.slice(page.indexOf('class="code example-code"'));
    expect(example).toContain(qualified("S", "Thing"));
  });
});
