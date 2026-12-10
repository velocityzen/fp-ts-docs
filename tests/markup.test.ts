import { describe, expect, test } from "vitest";
import { escapeHtml } from "../src/highlight.ts";
import { markdownToHtml } from "../src/markup.ts";

const html = (markdown: string) =>
  markdownToHtml(markdown, { code: (source) => escapeHtml(source) });

describe("markdownToHtml", () => {
  test("paragraphs and inline markup", () => {
    expect(
      html("Some *em*, **strong**, ~~gone~~ and `a < b`.\nSecond line."),
    ).toBe(
      "<p>Some <em>em</em>, <strong>strong</strong>, <del>gone</del> and <code>a &lt; b</code>.\nSecond line.</p>",
    );
  });

  test("underscores inside words are not emphasis", () => {
    expect(html("snake_case_name and _em_")).toBe(
      "<p>snake_case_name and <em>em</em></p>",
    );
  });

  test("headings get ids", () => {
    expect(html("# Hello World\n\n## Hello World")).toBe(
      '<h1 id="hello-world">Hello World</h1>\n<h2 id="hello-world-1">Hello World</h2>',
    );
  });

  test("fenced code keeps its content and language", () => {
    expect(html("```ts\nconst a = <A>(x: A) => x\n```")).toBe(
      '<pre class="code" data-language="ts"><code>const a = &lt;A&gt;(x: A) =&gt; x</code></pre>',
    );
  });

  test("lists, nested and ordered", () => {
    expect(html("- one\n- two\n  - nested\n\n3. three\n4. four")).toBe(
      "<ul>\n<li>one</li>\n<li>two\n<ul>\n<li>nested</li>\n</ul></li>\n</ul>\n" +
        '<ol start="3">\n<li>three</li>\n<li>four</li>\n</ol>',
    );
  });

  test("links: inline, reference, bare and auto", () => {
    expect(
      html(
        '[a](https://a.dev "A") [b][ref] https://c.dev. <https://d.dev>\n\n[ref]: https://b.dev',
      ),
    ).toBe(
      '<p><a href="https://a.dev" title="A">a</a> <a href="https://b.dev">b</a> ' +
        '<a href="https://c.dev">https://c.dev</a>. <a href="https://d.dev">https://d.dev</a></p>',
    );
  });

  test("images", () => {
    expect(html("![logo *x*](logo.png)")).toBe(
      '<p><img src="logo.png" alt="logo x"></p>',
    );
  });

  test("tables with alignment", () => {
    expect(html("| a | b |\n|:--|--:|\n| `x\\|y` | 2 |")).toBe(
      '<div class="table"><table>\n<thead><tr><th style="text-align:left">a</th><th style="text-align:right">b</th></tr></thead>\n' +
        '<tbody>\n<tr><td style="text-align:left"><code>x|y</code></td><td style="text-align:right">2</td></tr>\n</tbody>\n</table></div>',
    );
  });

  test("block quotes and rules", () => {
    expect(html("> quoted\n\n---")).toBe(
      "<blockquote>\n<p>quoted</p>\n</blockquote>\n<hr>",
    );
  });

  test("HTML passes through, other text is escaped", () => {
    expect(html('<p align="center">x</p>\n\nA & B < C <br> &amp;')).toBe(
      '<p align="center">x</p>\n<p>A &amp; B &lt; C <br> &amp;</p>',
    );
  });

  test("javascript: links are dropped", () => {
    expect(html("[x](javascript:alert(1))")).toBe('<p><a href="#">x</a></p>');
  });

  test("nesting deeper than 50 levels is escaped text, without overflowing the stack", () => {
    const deep = (n: number, f: (i: number) => string) =>
      Array.from({ length: n }, (_, i) => f(i)).join("\n");
    expect(html(deep(3, (i) => `${"  ".repeat(i)}- item ${i}`))).toBe(
      "<ul>\n<li>item 0\n<ul>\n<li>item 1\n<ul>\n<li>item 2</li>\n</ul></li>\n</ul></li>\n</ul>",
    );
    for (const [markdown, text] of [
      [deep(5000, (i) => `${"  ".repeat(i)}- item ${i}`), "item 4999"],
      [`${">".repeat(5000)} quote`, "quote"],
      [`${"[".repeat(5000)}x${"](u)".repeat(5000)}`, "x"],
      [`${"*".repeat(5000)}x${"*".repeat(5000)}`, "x"],
    ] as const) {
      // Nothing is lost: past the limit, the rest is kept as text.
      expect(html(markdown)).toContain(text);
    }
  });

  test("links can be rewritten", () => {
    expect(
      markdownToHtml("[m](./modules/A.ts.md#x)", {
        code: (s) => s,
        href: (u) => u.replace(".md", ".html"),
      }),
    ).toBe('<p><a href="./modules/A.ts.html#x">m</a></p>');
  });
});
