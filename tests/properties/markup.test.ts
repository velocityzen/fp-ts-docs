import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { escapeHtml } from "../../src/highlight.ts";
import { markdownToHtml } from "../../src/markup.ts";
import { slug, slugger } from "../../src/slug.ts";
import {
  anyText,
  count,
  linkedMarkdown,
  OTHER_REFERENCE,
  pick,
  soup,
  srcsetUrls,
  urlAttributes,
} from "./support.ts";

const html = (markdown: string) =>
  markdownToHtml(markdown, { code: escapeHtml });

const OWN_TAGS =
  /<(?!\/?(?:p|h[1-6]|pre|code|ul|ol|li|a|img|em|strong|del|blockquote|hr|br|table|thead|tbody|tr|th|td|div)[\s>])/;

test("any text converts", () => {
  hegel.test((tc) => {
    html(anyText(tc));
  });
});

test("without HTML in the source, the only tags are the converter's own", () => {
  hegel.test((tc) => {
    const source = (
      tc.draw(gs.booleans()) ? soup(tc, 80) : anyText(tc)
    ).replace(/</g, "");
    expect(html(source)).not.toMatch(OWN_TAGS);
  });
});

/** Inline markup as a tree, to write as Markdown and expect back as HTML. */
type Inline =
  | { readonly kind: "word" | "code"; readonly text: string }
  | {
      readonly kind: "link" | "em" | "strong" | "del";
      readonly children: ReadonlyArray<Inline>;
    };

const word = (tc: hegel.TestCase): Inline => ({
  kind: "word",
  text: pick(tc, ["a", "foo", "Bar", "x1", "é", "日本"]),
});

/**
 * A tree `depth` deep. Emphasis at the edge of other emphasis (`edge`) starts
 * and ends with a word: `*_*` before a code span is ambiguous, and CommonMark
 * closes the first `*` there.
 */
const inlineTree = (
  tc: hegel.TestCase,
  depth: number,
  inLink: boolean,
  parent: string,
  edge: boolean,
): Inline => {
  const kinds = (
    ["word", "code", "em", "strong", "del", "link"] as const
  ).filter(
    (k) =>
      k === "word" ||
      k === "code" ||
      (depth > 0 && (k === "del" ? parent !== "~" : k !== "link" || !inLink)),
  );
  const kind = pick(tc, kinds);
  if (kind === "word") return word(tc);
  if (kind === "code")
    return {
      kind,
      text: pick(tc, ["x", "a < b", "**not**", "_x_", "[a](b)", "~~s~~"]),
    };
  const emphasis = kind !== "link";
  const length = count(tc, 1, 3);
  const children = Array.from({ length }, (_, i) => {
    const atEdge = emphasis && (i === 0 || i === length - 1);
    return atEdge && edge
      ? word(tc)
      : inlineTree(
          tc,
          depth - 1,
          inLink || !emphasis,
          emphasis ? delimiterOf(kind, parent) : "",
          atEdge,
        );
  });
  return { kind, children };
};

/**
 * The delimiter character of emphasis inside emphasis of `parent`: a
 * different one, so `*` and `**` never run together into `***`.
 */
const delimiterOf = (kind: string, parent: string): string =>
  kind === "del" ? "~" : parent === "*" ? "_" : "*";

const toMarkdown = (node: Inline, parent: string): string => {
  switch (node.kind) {
    case "word":
      return node.text;
    case "code":
      return `\`${node.text}\``;
    case "link":
      return `[${node.children.map((c) => toMarkdown(c, "")).join(" ")}](u)`;
    default: {
      const char = delimiterOf(node.kind, parent);
      const delimiter = node.kind === "em" ? char : char + char;
      return `${delimiter}${node.children.map((c) => toMarkdown(c, char)).join(" ")}${delimiter}`;
    }
  }
};

const toHtml = (node: Inline): string => {
  switch (node.kind) {
    case "word":
      return escapeHtml(node.text);
    case "code":
      return `<code>${escapeHtml(node.text)}</code>`;
    case "link":
      return `<a href="u">${node.children.map(toHtml).join(" ")}</a>`;
    default:
      return `<${node.kind}>${node.children.map(toHtml).join(" ")}</${node.kind}>`;
  }
};

test("nested emphasis, code and links render as they nest", () => {
  hegel.test((tc) => {
    const nodes = Array.from({ length: count(tc, 1, 3) }, () =>
      inlineTree(tc, 4, false, "", false),
    );
    const markdown = nodes.map((n) => toMarkdown(n, "")).join(" ");
    expect(html(markdown), markdown).toBe(
      `<p>${nodes.map(toHtml).join(" ")}</p>`,
    );
  });
});

/** Pieces of links, so random text nests brackets, links, URLs and emphasis. */
const LINK_PIECES = [
  "[",
  "]",
  "![",
  "(u)",
  "](u)",
  "][r]",
  "[r]",
  "[a](b)",
  "<https://a.dev>",
  "https://b.dev",
  "`",
  "`]`",
  "*",
  "<b>",
  " ",
  "a",
];

test("links never nest", () => {
  hegel.test((tc) => {
    const source = tc.draw(gs.booleans())
      ? soup(tc, 80)
      : `${tc
          .draw(gs.arrays(gs.sampledFrom(LINK_PIECES), { maxSize: 30 }))
          .join("")}\n\n[r]: https://r.dev`;
    let depth = 0;
    for (const [tag] of html(source).matchAll(/<a href="|<\/a>/g)) {
      depth = tag === "</a>" ? Math.max(0, depth - 1) : depth + 1;
      expect(depth, source).toBeLessThanOrEqual(1);
    }
  });
});

test("tags the converter writes nest properly", () => {
  hegel.test((tc) => {
    const source = soup(tc, 80).replace(/</g, "");
    const open: string[] = [];
    for (const [, close, name] of html(source).matchAll(
      /<(\/?)([a-z][a-z0-9]*)[^>]*>/g,
    )) {
      if (name === undefined || ["br", "hr", "img"].includes(name)) continue;
      if (close === "") open.push(name);
      else expect(open.pop(), source).toBe(name);
    }
    expect(open, source).toEqual([]);
  });
});

test("headings get unique ids", () => {
  hegel.test((tc) => {
    const headings = tc.draw(
      gs.arrays(
        gs.oneOf(
          gs.sampledFrom([
            "A",
            "a",
            "A b",
            "a-b",
            "a b",
            "a-1",
            "é",
            "E\u0301",
            "!",
            "",
            "#",
            "`a`",
            "*a*",
            "a ##",
          ]),
          gs.text({ maxSize: 12 }),
        ),
        {
          maxSize: 10,
        },
      ),
    );
    const level = () =>
      "#".repeat(tc.draw(gs.integers({ minValue: 1, maxValue: 6 })));
    const ids = [
      ...html(
        headings
          .map((h) => `${level()} ${h.replace(/[\r\n\u2028\u2029]/g, " ")}`)
          .join("\n"),
      ).matchAll(/id="([^"]*)"/g),
    ].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/** The slugs of one page: repeated and clashing headings, and any text. */
const pageSlugs = (tc: hegel.TestCase): ReadonlyArray<string> => {
  const s = slugger();
  const texts = tc.draw(
    gs.arrays(
      gs.oneOf(
        gs.text({ maxSize: 12 }),
        gs.sampledFrom([
          "a",
          "a-1",
          "a-2",
          "A",
          "",
          "-",
          "1",
          "constructor",
          "__proto__",
        ]),
      ),
      { maxSize: 12 },
    ),
  );
  return [
    ...texts.map(s.slug),
    ...Array.from({ length: 3 }, () => s.slug(anyText(tc, 100))),
  ];
};

test("the slugs of a page are unique", () => {
  hegel.test((tc) => {
    const slugs = pageSlugs(tc);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

test("a slug has no blank and no upper case, and slugging it again changes nothing", () => {
  hegel.test((tc) => {
    for (const value of pageSlugs(tc)) {
      expect(value).not.toMatch(/[\sA-Z]/);
      expect(slug(value)).toBe(value);
    }
  });
});

test("href and src rewrite every link target and image source, in Markdown and in HTML", () => {
  hegel.test((tc) => {
    const markdown = linkedMarkdown(tc);
    tc.note(JSON.stringify(markdown));
    const out = markdownToHtml(markdown, {
      code: escapeHtml,
      href: (u) => `L/${u}`,
      src: (u) => `I/${u}`,
    });
    const urls = urlAttributes(out).flatMap(({ tag, attribute, value }) => {
      // The converter leaves a value with such a reference as it is.
      if (OTHER_REFERENCE.test(value)) return [];
      if (tag === "a")
        return attribute === "href" ? [{ prefix: "L/", url: value }] : [];
      return attribute === "src"
        ? [{ prefix: "I/", url: value }]
        : attribute === "srcset"
          ? srcsetUrls(value).map((url) => ({ prefix: "I/", url }))
          : [];
    });
    tc.target(urls.length);
    expect(urls.filter(({ prefix, url }) => !url.startsWith(prefix))).toEqual(
      [],
    );
  });
});
