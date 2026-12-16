import * as NodePath from "node:path";
import * as vm from "node:vm";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { expect, test } from "vitest";
import * as Config from "../../src/config.ts";
import { nodeFileSystem } from "../../src/file-system.ts";
import { escapeHtml } from "../../src/highlight.ts";
import {
  renderer,
  type SearchEntry,
  searchIndexScript,
} from "../../src/html.ts";
import { memoryLogger } from "../../src/logger.ts";
import { anyText, chance, count, pick, soup } from "./support.ts";

const entry = (tc: hegel.TestCase): SearchEntry => ({
  n: anyText(tc, 40),
  k: anyText(tc, 10),
  m: anyText(tc, 40),
  u: anyText(tc, 40),
  d: anyText(tc, 80),
  ...(chance(tc) ? { x: 1 as const } : {}),
});

const entries = (tc: hegel.TestCase): ReadonlyArray<SearchEntry> =>
  Array.from(
    { length: tc.draw(gs.integers({ minValue: 0, maxValue: 4 })) },
    () => entry(tc),
  );

test("the search index script gives back the entries it was made from", () => {
  hegel.test((tc) => {
    const index = entries(tc);
    const window: { FP_TS_DOCS_SEARCH?: unknown } = {};
    vm.runInNewContext(searchIndexScript(index), { window });
    // The script's arrays and objects come from another realm: compare them as JSON.
    expect(JSON.stringify(window.FP_TS_DOCS_SEARCH)).toBe(
      JSON.stringify(index),
    );
  });
});

test("the search index script holds no `<`, so no `</script>` or `<!--` in an entry ends or hides it", () => {
  hegel.test((tc) => {
    expect(searchIndexScript(entries(tc))).not.toContain("<");
  });
});

// -------------------------------------------------------------------------------------
// home page
// -------------------------------------------------------------------------------------

/** Links, images, reference definitions and code, with relative targets. */
const README_FRAGMENTS = [
  "[a](./b.md)",
  "[a](b.md#c)",
  "![i](img/i.png)",
  "[a](<s p.md>)",
  "[a](../up.md)",
  "[a][r]",
  "[r]",
  "![i][r]",
  "\n[r]: docs/r.md\n",
  '\n[r]: ./r.md "t"\n',
  "`[c](c.md)`",
  "\n```\n[d](d.md)\n```\n",
  "\n```md\n[e](e.md)\n```\n",
  "[a](#top)",
  "[a](/root.md)",
  "<https://x.dev>",
  "\n\n",
  "\n",
];

/** A README: the fragments above among any other Markdown. */
const readme = (tc: hegel.TestCase): string =>
  Array.from({ length: count(tc, 0, 20) }, () =>
    chance(tc) ? pick(tc, README_FRAGMENTS) : soup(tc, 4),
  ).join("");

const CWD = NodePath.resolve("/package");
const README = NodePath.join(CWD, "README.md");

/** The home page of a package with this README and no modules. */
const homePage = async (
  text: string,
  sourceUrl: O.Option<string>,
): Promise<string> => {
  const config = Config.resolve(Config.getDefaultConfig({ name: "p" }), {
    outputs: ["html"],
  });
  const rendered = await renderer.render([])({
    cwd: CWD,
    fileSystem: {
      ...nodeFileSystem,
      exists: (path) => TE.right(path === README),
      // The theme files are empty: they are not a part of the page.
      readFile: (path) => TE.right(path === README ? text : ""),
    },
    logger: memoryLogger(),
    config: { ...config, sourceUrl },
  })();
  if (E.isLeft(rendered)) throw new Error(rendered.left);
  const index = NodePath.join(CWD, "docs", "index.html");
  return rendered.right.files.find((f) => f.path === index)?.content ?? "";
};

const TARGET = /\b(href|src)="([^"]*)"/g;

const withoutTargets = (page: string): string => page.replace(TARGET, '$1=""');

const targets = (page: string): ReadonlyArray<string> =>
  Array.from(page.matchAll(TARGET), (match) => match[2] ?? "");

const sourceUrl = (tc: hegel.TestCase): string =>
  `${pick(tc, ["https://", "http://"])}${anyText(tc, 30)}/`;

test("a source URL changes only the targets of links and images on a README home page", async () => {
  await hegel.testAsync(async (tc) => {
    const text = readme(tc);
    const base = sourceUrl(tc);
    tc.note(JSON.stringify({ text, base }));
    expect(withoutTargets(await homePage(text, O.some(base)))).toBe(
      withoutTargets(await homePage(text, O.none)),
    );
  });
});

test("a link or image target that a source URL changes starts with it", async () => {
  await hegel.testAsync(async (tc) => {
    const text = readme(tc);
    const base = sourceUrl(tc);
    tc.note(JSON.stringify({ text, base }));
    const before = targets(await homePage(text, O.none));
    const after = targets(await homePage(text, O.some(base)));
    const changed = after.filter((target, i) => target !== before[i]);
    tc.target(changed.length);
    expect(
      changed.filter((target) => !target.startsWith(escapeHtml(base))),
    ).toEqual([]);
  });
});
