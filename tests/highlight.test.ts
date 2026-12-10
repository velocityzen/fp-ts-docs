import * as O from "fp-ts/lib/Option.js";
import { describe, expect, test } from "vitest";
import { escapeHtml, highlight } from "../src/highlight.ts";

describe("highlight", () => {
  test("wraps tokens in styled spans", () => {
    expect(highlight("const x: Option<string> = f(1)")).toBe(
      '<span class="tok-keyword">const</span> <span class="tok-declaration">x</span><span class="tok-punctuation">:</span> ' +
        '<span class="tok-type">Option</span><span class="tok-punctuation">&lt;</span><span class="tok-builtin">string</span>' +
        '<span class="tok-punctuation">&gt;</span> <span class="tok-punctuation">=</span> <span class="tok-function">f</span>' +
        '<span class="tok-punctuation">(</span><span class="tok-number">1</span><span class="tok-punctuation">)</span>',
    );
  });

  test("links type names, but not namespaces or what follows a dot", () => {
    const html = highlight("(a: Maybe<A>, b: M.Maybe<A>) => Maybe<B>", {
      link: (name) => (name === "Maybe" ? O.some("#maybe") : O.none),
    });
    expect(html.match(/<a href="#maybe">Maybe<\/a>/g)?.length).toBe(2);
    expect(html).toContain(
      'M<span class="tok-punctuation">.</span><span class="tok-type">Maybe</span>',
    );
  });

  test("escapes HTML", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });
});
