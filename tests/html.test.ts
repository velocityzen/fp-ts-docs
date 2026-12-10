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
