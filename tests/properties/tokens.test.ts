import * as hegel from "@hegeldev/hegel";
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
