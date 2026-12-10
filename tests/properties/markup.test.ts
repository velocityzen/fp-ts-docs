import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { escapeHtml } from "../../src/highlight.ts";
import { markdownToHtml } from "../../src/markup.ts";
import { slug, slugger } from "../../src/slug.ts";
import { anyText, soup } from "./support.ts";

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

test("slugs are unique, lower case and without spaces", () => {
  hegel.test((tc) => {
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
    const slugs = [
      ...texts.map(s.slug),
      ...Array.from({ length: 3 }, () => s.slug(anyText(tc, 100))),
    ];
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const value of slugs) {
      expect(value).not.toMatch(/[\sA-Z]/);
      expect(slug(value)).toBe(value);
    }
  });
});
