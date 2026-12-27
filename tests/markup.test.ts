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

  describe("nested inline markup", () => {
    const inline = (markdown: string) =>
      html(markdown).replace(/^<p>|<\/p>$/g, "");

    test.each([
      [
        "**`partition` splits one read in two.**",
        "<strong><code>partition</code> splits one read in two.</strong>",
      ],
      ["**`x`**", "<strong><code>x</code></strong>"],
      ["*`x`*", "<em><code>x</code></em>"],
      ["_`x`_", "<em><code>x</code></em>"],
      ["~~`x` gone~~", "<del><code>x</code> gone</del>"],
      ["**`a` and `b`**", "<strong><code>a</code> and <code>b</code></strong>"],
    ])("emphasis around code: %s", (markdown, expected) => {
      expect(inline(markdown)).toBe(expected);
    });

    test.each([
      [
        "*italic **bold** italic*",
        "<em>italic <strong>bold</strong> italic</em>",
      ],
      ["*(**foo**)*", "<em>(<strong>foo</strong>)</em>"],
      ["*foo**bar**baz*", "<em>foo<strong>bar</strong>baz</em>"],
      ["*italic **bold***", "<em>italic <strong>bold</strong></em>"],
      ["**bold *italic***", "<strong>bold <em>italic</em></strong>"],
      ["***both***", "<em><strong>both</strong></em>"],
      ["foo***bar***baz", "foo<em><strong>bar</strong></em>baz"],
      ["_a **b** c_", "<em>a <strong>b</strong> c</em>"],
      ["__a *b* c__", "<strong>a <em>b</em> c</strong>"],
      ["~~**gone bold**~~", "<del><strong>gone bold</strong></del>"],
      ["**~~bold gone~~**", "<strong><del>bold gone</del></strong>"],
    ])("emphasis in emphasis: %s", (markdown, expected) => {
      expect(inline(markdown)).toBe(expected);
    });

    test.each([
      // Code spans, links and HTML bind tighter than emphasis.
      ["*a ``b`c`` d*", "<em>a <code>b`c</code> d</em>"],
      ["**`a**`**", "<strong><code>a**</code></strong>"],
      [
        "**see [the **docs**](x)**",
        '<strong>see <a href="x">the <strong>docs</strong></a></strong>',
      ],
      ["*a [b*](x)", '*a <a href="x">b*</a>'],
      ["[`code` link](x)", '<a href="x"><code>code</code> link</a>'],
      ["[it`s](x)", '<a href="x">it`s</a>'],
      ["**<kbd>x</kbd>**", "<strong><kbd>x</kbd></strong>"],
      [
        "**https://a.dev**",
        '<strong><a href="https://a.dev">https://a.dev</a></strong>',
      ],
      [
        "_https://a.dev/x_y_",
        '<em><a href="https://a.dev/x_y">https://a.dev/x_y</a></em>',
      ],
    ])("atoms in emphasis: %s", (markdown, expected) => {
      expect(inline(markdown)).toBe(expected);
    });

    test.each([
      // CommonMark's rule of three and flanking rules.
      ["*foo**bar*", "<em>foo**bar</em>"],
      ["**`Option`**s", "**<code>Option</code>**s"],
      ["a * b * c", "a * b * c"],
      ["~a~ and ~~~a~~~", "~a~ and ~~~a~~~"],
      ["\\**not em\\**", "*<em>not em*</em>"],
    ])("delimiters that stay text: %s", (markdown, expected) => {
      expect(inline(markdown)).toBe(expected);
    });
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

  test("a backtick can follow the tildes of a fence, but not its backticks", () => {
    expect(html("~~~ts a `b` ~~~\nx\n~~~")).toBe(
      '<pre class="code" data-language="ts"><code>x</code></pre>',
    );
    expect(html("~~~`a`\nx\n~~~")).toBe(
      '<pre class="code" data-language="`a`"><code>x</code></pre>',
    );
    expect(html("```a``` b")).toBe("<p><code>a</code> b</p>");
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

  describe("links in context", () => {
    const inline = (markdown: string) =>
      html(`${markdown}\n\n[r]: https://r.dev`).replace(/^<p>|<\/p>$/g, "");

    test.each([
      // Links can't contain links: the inner one wins, as in CommonMark.
      ["[a [b](c) d](e)", '[a <a href="c">b</a> d](e)'],
      ["[[r]](u)", '[<a href="https://r.dev">r</a>](u)'],
      // Brackets that make no link stay text, inside a link too.
      ["[a [b] c](u)", '<a href="u">a [b] c</a>'],
      ["[a](b(c))", '<a href="b(c)">a</a>'],
      // URLs inside a link's text are text.
      ["[see https://a.dev](u)", '<a href="u">see https://a.dev</a>'],
      ["[<https://a.dev>](u)", '<a href="u">https://a.dev</a>'],
      // Code and HTML bind tighter than brackets.
      ["[`]`](u)", '<a href="u"><code>]</code></a>'],
      [
        '[a <span title="]">b</span>](u)',
        '<a href="u">a <span title="]">b</span></a>',
      ],
      // Images go in links, and links in an image's text become its alt.
      ["[![i](a.png)](u)", '<a href="u"><img src="a.png" alt="i"></a>'],
      ["![a [b](c)](d.png)", '<img src="d.png" alt="a b">'],
      // A destination starts with `<` only as `<…>`.
      ["[a](<b c>)", '<a href="b c">a</a>'],
      ["[x](<)", "[x](&lt;)"],
    ])("%s", (markdown, expected) => {
      expect(inline(markdown)).toBe(expected);
    });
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

  test("img and source tags in HTML take image sources", () => {
    const options = {
      code: (source: string) => source,
      href: (u: string) => `L/${u}`,
      src: (u: string) => `I/${u}`,
    };
    for (const [markdown, expected] of [
      [
        '<p align="center">\n  <img src="logo.svg" width="100">\n</p>',
        '<p align="center">\n  <img src="I/logo.svg" width="100">\n</p>',
      ],
      [
        `a <img src='x.png' alt="x"/> b`,
        '<p>a <img src="I/x.png" alt="x"/> b</p>',
      ],
      ["<img src=x.png>", '<img src="I/x.png">'],
      [
        '<picture><source srcset="d.svg 1x,d2.svg  2x"><img SRC = "l.svg"></picture>',
        '<picture><source srcset="I/d.svg 1x,I/d2.svg  2x"><img SRC = "I/l.svg"></picture>',
      ],
      [
        '<img data-src="a.png" alt=" src=b.png" src="a&amp;b&#x20;c.png">',
        '<img data-src="a.png" alt=" src=b.png" src="I/a&amp;b c.png">',
      ],
      [
        '<a href="x.md"><img src="i.png"></a>',
        '<a href="L/x.md"><img src="I/i.png"></a>',
      ],
      // Another reference than the five of XML, or another tag, stays.
      ['<img src="a&nbsp;b.png">', '<img src="a&nbsp;b.png">'],
      [
        '<imgx src="a.png"> <iframe src="a.html">',
        '<imgx src="a.png"> <iframe src="a.html">',
      ],
    ] as const) {
      expect(markdownToHtml(markdown, options), markdown).toBe(expected);
    }
    expect(
      markdownToHtml("<img src=x.png>", {
        code: (s) => s,
        href: (u) => `L/${u}`,
      }),
    ).toBe('<img src="L/x.png">');
    // In a srcset, a blank ends a URL, so a blank that the rewrite adds is encoded.
    expect(
      markdownToHtml('<img srcset="a.png 2x" src="a.png">', {
        code: (s) => s,
        src: (u) => `b c/${u}`,
      }),
    ).toBe('<img srcset="b%20c/a.png 2x" src="b c/a.png">');
    // Without href and src, HTML passes through.
    expect(html("<img src=x.png>")).toBe("<img src=x.png>");
  });

  test("the href of a tags in HTML is a link target", () => {
    const options = {
      code: (source: string) => source,
      href: (u: string) => `L/${u}`,
      src: (u: string) => `I/${u}`,
    };
    for (const [markdown, expected] of [
      [
        '<a href="CONTRIBUTING.md">Contributing</a>',
        '<a href="L/CONTRIBUTING.md">Contributing</a>',
      ],
      [
        `see <A HREF='a.md' title="href=b">a</A> here`,
        '<p>see <A HREF="L/a.md" title="href=b">a</A> here</p>',
      ],
      ['<a name="top" src="x.png"></a>', '<a name="top" src="x.png"></a>'],
      [
        '<abbr href="x">x</abbr> <area href="y"> <img href="z">',
        '<abbr href="x">x</abbr> <area href="y"> <img href="z">',
      ],
    ] as const) {
      expect(markdownToHtml(markdown, options), markdown).toBe(expected);
    }
    // With only src, an a tag's href is checked as a Markdown link's is.
    expect(
      markdownToHtml('<a href="javascript:alert(1)">x</a>', {
        code: (s) => s,
        src: (u) => `I/${u}`,
      }),
    ).toBe('<a href="#">x</a>');
  });

  test("image sources can be rewritten apart from links, and href rewrites them without src", () => {
    const markdown = "[![i](i.png)](p.md) ![r][r]\n\n[r]: r.png";
    const href = (u: string) => `L/${u}`;
    expect(markdownToHtml(markdown, { code: (s) => s, href })).toBe(
      '<p><a href="L/p.md"><img src="L/i.png" alt="i"></a> <img src="L/r.png" alt="r"></p>',
    );
    expect(
      markdownToHtml(markdown, { code: (s) => s, href, src: (u) => `I/${u}` }),
    ).toBe(
      '<p><a href="L/p.md"><img src="I/i.png" alt="i"></a> <img src="I/r.png" alt="r"></p>',
    );
    expect(
      markdownToHtml("![x](y)", { code: (s) => s, src: () => "javascript:x" }),
    ).toBe('<p><img src="#" alt="x"></p>');
  });
});
