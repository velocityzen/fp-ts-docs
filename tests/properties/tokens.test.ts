import * as hegel from "@hegeldev/hegel";
import * as O from "fp-ts/lib/Option.js";
import { expect, test } from "vitest";
import { highlight } from "../../src/highlight.ts";
import { tokens } from "../../src/tokens.ts";
import { anyText } from "./support.ts";

const decode = (html: string): string =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

test("the tokenizer loses nothing", () => {
  hegel.test((tc) => {
    const source = anyText(tc);
    expect(
      tokens(source)
        .map((t) => t.text)
        .join(""),
    ).toBe(source);
  });
});

test("tokens are never empty", () => {
  hegel.test((tc) => {
    expect(tokens(anyText(tc)).every((t) => t.text.length > 0)).toBe(true);
  });
});

test("highlighting only adds markup: its text is the source", () => {
  hegel.test((tc) => {
    const source = anyText(tc);
    expect(decode(highlight(source))).toBe(source);
  });
});

test("links only add markup: the text of the highlighted source with links is the source", () => {
  hegel.test((tc) => {
    const source = anyText(tc);
    const html = highlight(source, {
      link: (name, qualifier) => O.some(`#${qualifier ?? ""}.${name}`),
    });
    expect(decode(html)).toBe(source);
  });
});

test("the names and qualifiers that the highlighter links are text of the source", () => {
  hegel.test((tc) => {
    const source = anyText(tc);
    const linked: Array<string> = [];
    highlight(source, {
      link: (name, qualifier) => {
        linked.push(name, ...(qualifier === undefined ? [] : [qualifier]));
        return O.none;
      },
    });
    expect(linked.filter((text) => !source.includes(text))).toEqual([]);
  });
});
