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

/** Links, images, reference definitions, code and HTML, with relative targets. */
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
  '<img src="i.png">',
  '\n<p align="center">\n<img src=\'./i.svg\' alt="x">\n</p>\n',
  '<picture><source srcset="d.svg 2x, ./e.svg"><img src=f.png></picture>',
  '<img src="a&amp;b.png" data-src="g.png">',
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

const TARGET = /\b(href|src|srcset)="([^"]*)"/g;

const withoutTargets = (page: string): string => page.replace(TARGET, '$1=""');

type Kind = "link" | "image";

/**
 * A URL with its blanks percent-encoded: a browser reads both the same, and a
 * `srcset` must encode them.
 */
const encodeBlanks = (url: string): string =>
  url.replace(/[\t\n\f\r ]/g, encodeURIComponent);

/** Whether an image source, as written in a page, is under the raw files. */
const underRaw = (url: string, raw: string): boolean =>
  encodeBlanks(url).startsWith(encodeBlanks(escapeHtml(raw)));

/**
 * The URL of each candidate of a `srcset`. HTML ends a URL at a blank: a tab,
 * a line break, a form feed or a space.
 */
const srcsetUrls = (value: string): ReadonlyArray<string> =>
  value
    .split(/,[\t\n\f\r ]+/)
    .map((candidate) => candidate.split(/[\t\n\f\r ]/)[0] ?? "");

/** The link targets, or the image sources, in the order of the page. A `srcset` gives the URL of each candidate. */
const targets = (page: string, kind: Kind): ReadonlyArray<string> =>
  Array.from(page.matchAll(TARGET)).flatMap(
    ([, attribute, value = ""]): ReadonlyArray<string> =>
      attribute === "href"
        ? kind === "link"
          ? [value]
          : []
        : kind === "link"
          ? []
          : attribute === "src"
            ? [value]
            : srcsetUrls(value),
  );

/** A segment of a repository path: no `/`, and not GitLab's `-`. */
const segment = (tc: hegel.TestCase): string => {
  const text = tc.draw(
    gs.text({ alphabet: "abzAZ09._-", minSize: 1, maxSize: 6 }),
  );
  tc.assume(text !== "-");
  return text;
};

const segments = (tc: hegel.TestCase, min: number, max: number): string =>
  Array.from({ length: count(tc, min, max) }, () => `${segment(tc)}/`).join("");

/** A source URL, and the address of the raw files under it. */
interface Source {
  readonly base: string;
  readonly raw: string;
}

/**
 * A source URL on GitHub, Bitbucket, or GitLab on any host, where `blob` or
 * `src` becomes `raw`.
 */
const hostedSource = (tc: hegel.TestCase): Source => {
  const scheme = pick(tc, ["https://", "http://"]);
  const owner = `${segment(tc)}/${segment(tc)}/`;
  const tail = `/${segment(tc)}/${segments(tc, 0, 2)}`;
  const [repository, viewer] = ((): readonly [string, string] => {
    switch (pick(tc, ["github", "bitbucket", "gitlab"] as const)) {
      case "github":
        return [`${pick(tc, ["github.com", "GitHub.com"])}/${owner}`, "blob"];
      case "bitbucket":
        return [`bitbucket.org/${owner}`, "src"];
      case "gitlab":
        return [
          `${pick(tc, ["gitlab.com", "git.example.dev"])}/${owner}${segments(tc, 0, 2)}-/`,
          "blob",
        ];
    }
  })();
  return {
    base: `${scheme}${repository}${viewer}${tail}`,
    raw: `${scheme}${repository}raw${tail}`,
  };
};

/** A source URL on another host: its files are where its pages are. */
const otherSource = (tc: hegel.TestCase): Source => {
  const base = `${pick(tc, ["https://", "http://"])}${anyText(tc, 30)}/`;
  // Those hosts are the ones above.
  tc.assume(!/github\.com|bitbucket\.org|\/-\/blob\//i.test(base));
  return { base, raw: base };
};

const source = (tc: hegel.TestCase): Source =>
  chance(tc) ? hostedSource(tc) : otherSource(tc);

/** The targets of one kind that a source URL changes on a README home page. */
const changed = async (
  tc: hegel.TestCase,
  kind: Kind,
): Promise<{
  readonly source: Source;
  readonly targets: ReadonlyArray<string>;
}> => {
  const text = readme(tc);
  const s = source(tc);
  tc.note(JSON.stringify({ text, ...s }));
  const before = targets(await homePage(text, O.none), kind);
  const after = targets(await homePage(text, O.some(s.base)), kind);
  const moved = after.filter((target, i) => target !== before[i]);
  tc.target(moved.length);
  return { source: s, targets: moved };
};

test("a source URL changes only the targets of links and images on a README home page", async () => {
  await hegel.testAsync(async (tc) => {
    const text = readme(tc);
    const { base } = source(tc);
    tc.note(JSON.stringify({ text, base }));
    expect(withoutTargets(await homePage(text, O.some(base)))).toBe(
      withoutTargets(await homePage(text, O.none)),
    );
  });
});

test("a link target that a source URL changes starts with it", async () => {
  await hegel.testAsync(async (tc) => {
    const { source: s, targets: moved } = await changed(tc, "link");
    expect(
      moved.filter((target) => !target.startsWith(escapeHtml(s.base))),
    ).toEqual([]);
  });
});

test("an image source that a source URL changes starts with the address of the raw files", async () => {
  await hegel.testAsync(async (tc) => {
    const { source: s, targets: moved } = await changed(tc, "image");
    expect(moved.filter((target) => !underRaw(target, s.raw))).toEqual([]);
  });
});

const MEDIA_TAG = /<(?:img|source)(?=[\s/>])[^<>]*>/gi;
const MEDIA_SOURCE =
  /\s(src|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

/**
 * The sources of the `img` and `source` tags of a page, as written there, in
 * any quotes. A `srcset` gives the URL of each candidate.
 */
const mediaSources = (page: string): ReadonlyArray<string> =>
  Array.from(page.matchAll(MEDIA_TAG)).flatMap(([tag]) =>
    Array.from(tag.matchAll(MEDIA_SOURCE)).flatMap(
      ([, name = "", double, single, bare]) => {
        const value = double ?? single ?? bare ?? "";
        return name.toLowerCase() === "srcset" ? srcsetUrls(value) : [value];
      },
    ),
  );

/** Not relative: a URL with a scheme, a `#fragment`, or a path from the root. */
const NOT_RELATIVE = /^(?:[a-z][a-z\d+.-]*:|#|\/)/i;

/** A character reference other than the five of XML: the value stays as it is. */
const OTHER_REFERENCE = /&(?!amp;|lt;|gt;|quot;|apos;)[\w#]/;

test("with a source URL, every relative image source on a README home page starts with the address of the raw files", async () => {
  await hegel.testAsync(async (tc) => {
    const text = readme(tc);
    const s = source(tc);
    tc.note(JSON.stringify({ text, ...s }));
    const before = mediaSources(await homePage(text, O.none));
    const after = mediaSources(await homePage(text, O.some(s.base)));
    expect(after.length).toBe(before.length);
    const relative = before.flatMap((url, i) =>
      NOT_RELATIVE.test(url) || OTHER_REFERENCE.test(url)
        ? []
        : [after[i] ?? ""],
    );
    tc.target(relative.length);
    expect(relative.filter((url) => !underRaw(url, s.raw))).toEqual([]);
  });
});
