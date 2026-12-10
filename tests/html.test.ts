import * as fs from "node:fs";
import * as NodePath from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import * as Html from "../src/html.ts";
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
