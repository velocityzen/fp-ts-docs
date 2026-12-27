/**
 * The Markdown of descriptions and home pages as HTML, without a dependency:
 * headings, paragraphs, fenced code, lists, block quotes, tables, rules,
 * links (inline, reference and bare URLs), images, emphasis, strike-through
 * and inline code. HTML in the source passes through, as in CommonMark, but
 * the `href` of its `a` tags is a link target, and the `src` and `srcset` of
 * its `img` and `source` tags are image sources. All other text is escaped.
 *
 * @since 0.1.0
 */
import { escapeHtml } from "./highlight.ts";
import { slugger } from "./slug.ts";

/**
 * @category model
 * @since 0.1.0
 */
export interface MarkupOptions {
  /** HTML for a fenced code block's content; `language` may be empty. */
  readonly code: (source: string, language: string) => string;
  /**
   * Rewrites link targets, e.g. `.md` pages to `.html`, also in the `href` of
   * `a` tags in HTML.
   */
  readonly href?: (url: string) => string;
  /**
   * Rewrites image sources, also in the `src` and `srcset` of `img` and
   * `source` tags in HTML. Without it, `href` rewrites them. Without both,
   * HTML passes through as it is.
   */
  readonly src?: (url: string) => string;
  /** Lowest heading level: `2` turns `#` into `<h2>`. */
  readonly headingOffset?: number;
}

interface Context {
  readonly options: MarkupOptions;
  readonly references: ReadonlyMap<
    string,
    { readonly url: string; readonly title: string | undefined }
  >;
  readonly slug: (heading: string) => string;
  /** How deeply the current text is nested in quotes and list items. */
  readonly depth: number;
}

/**
 * Deeper than this, text is escaped instead of parsed: every level is a
 * recursive call, and no real document nests this far.
 */
const MAX_DEPTH = 50;

const deeper = (ctx: Context): Context => ({ ...ctx, depth: ctx.depth + 1 });

// -------------------------------------------------------------------------------------
// inline
// -------------------------------------------------------------------------------------

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const HTML_TAG =
  /^(?:<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\s*\/?>|<!--[\s\S]*?-->)/;
const AUTOLINK = /^<((?:https?|mailto):[^\s<>]+)>/;
/** GitHub's rule: trailing punctuation and emphasis delimiters are not part of the URL. */
const BARE_URL = /^https?:\/\/[^\s<]*[^\s<.,:;"')\]!?*_~]/;
/** In a `[` that may still close, a bare URL stops at `]`. */
const BARE_URL_IN_BRACKETS = /^https?:\/\/[^\s<\]]*[^\s<.,:;"')\]!?*_~]/;
const ENTITY = /^&(?:#\d+|#x[\da-fA-F]+|[A-Za-z][\w]*);/;

const attribute = (value: string): string => escapeHtml(value);

const safeUrl = (url: string): string =>
  /^\s*javascript:/i.test(url) ? "#" : url;

/** The end of the run of `ch` at `start`. */
const runEnd = (text: string, start: number, ch: string): number => {
  let end = start;
  while (text[end] === ch) end++;
  return end;
};

/** The start of the next run of exactly `length` backticks from `from`, closing a code span, or -1. */
const closingBackticks = (
  text: string,
  from: number,
  length: number,
): number => {
  for (let i = text.indexOf("`", from); i >= 0;) {
    const end = runEnd(text, i, "`");
    if (end - i === length) return i;
    i = text.indexOf("`", end);
  }
  return -1;
};

interface LinkTarget {
  readonly url: string;
  readonly title: string | undefined;
  readonly end: number;
}

/** A link's target after its `]` at `close`: `(url "title")`, `[ref]`, `[]` or nothing. */
const linkTarget = (
  text: string,
  close: number,
  label: string,
  ctx: Context,
): LinkTarget | undefined => {
  const after = text.slice(close + 1);
  const inline =
    /^\(\s*(<[^<>\n]*>|(?!<)[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/.exec(
      after,
    );
  if (inline !== null) {
    const raw = inline[1] ?? "";
    return {
      url: raw.startsWith("<") ? raw.slice(1, -1) : raw,
      title: inline[2] ?? inline[3],
      end: close + 1 + inline[0].length,
    };
  }
  const reference = /^\[([^\]]*)\]/.exec(after);
  const name =
    reference === null || reference[1] === "" ? label : (reference[1] ?? "");
  // CommonMark caps a label at 999 characters, which keeps this linear.
  if (name.length > 999) return undefined;
  const found = ctx.references.get(name.toLowerCase().trim());
  return found === undefined
    ? undefined
    : { ...found, end: close + 1 + (reference?.[0].length ?? 0) };
};

/**
 * A run of `*` or `_`, or exactly two `~`, that may open or close emphasis
 * (CommonMark's delimiter run; `~~` is GitHub's strike-through).
 */
interface Delimiter {
  readonly kind: "delimiter";
  readonly char: string;
  /** The run's length in the source, for the rule of three. */
  readonly length: number;
  /** Its order among the text's delimiters. */
  readonly position: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  /** Characters not yet matched; they stay as text. */
  count: number;
  /** Tags this run closes, written before its unmatched characters. */
  close: string;
  /** Tags this run opens, written after them. */
  open: string;
  prev: Delimiter | undefined;
  next: Delimiter | undefined;
}

const SPACE_BEFORE = /(?:^|\s)$/u;
const SPACE_AFTER = /^(?:$|\s)/u;
const PUNCTUATION_BEFORE = /[\p{P}\p{S}]$/u;
const PUNCTUATION_AFTER = /^[\p{P}\p{S}]/u;

/**
 * Whether the run of `char` from `start` to `end` can open and close
 * emphasis, by the characters around it: the start and end of the text
 * count as white space.
 */
const flanking = (
  text: string,
  start: number,
  end: number,
  char: string,
): { readonly canOpen: boolean; readonly canClose: boolean } => {
  // Two code units: a character outside the BMP is a surrogate pair.
  const before = text.slice(Math.max(0, start - 2), start);
  const after = text.slice(end, end + 2);
  const spaceBefore = SPACE_BEFORE.test(before);
  const spaceAfter = SPACE_AFTER.test(after);
  const punctuationBefore = PUNCTUATION_BEFORE.test(before);
  const punctuationAfter = PUNCTUATION_AFTER.test(after);
  const left =
    !spaceAfter && (!punctuationAfter || spaceBefore || punctuationBefore);
  const right =
    !spaceBefore && (!punctuationBefore || spaceAfter || punctuationAfter);
  return char === "_"
    ? {
        canOpen: left && (!right || punctuationBefore),
        canClose: right && (!left || punctuationAfter),
      }
    : { canOpen: left, canClose: right };
};

const unlink = (d: Delimiter): void => {
  if (d.prev !== undefined) d.prev.next = d.next;
  if (d.next !== undefined) d.next.prev = d.prev;
};

/** Whether `opener` can open the emphasis `closer` closes, by CommonMark's rule of three. */
const pairs = (opener: Delimiter, closer: Delimiter): boolean =>
  opener.char === closer.char &&
  opener.canOpen &&
  !(
    (opener.canClose || closer.canOpen) &&
    (opener.length + closer.length) % 3 === 0 &&
    !(opener.length % 3 === 0 && closer.length % 3 === 0)
  );

/**
 * Pairs the delimiters from `first` on into emphasis, writing the tags into
 * them: CommonMark's "process emphasis", which nests `*a **b** c*` and
 * `***a***` as it should. No opener at or below `floor`, a position, is used:
 * a link's text pairs only among itself. Openers already ruled out for a kind
 * of closer are not searched again, so it takes linear time.
 */
const emphasize = (first: Delimiter | undefined, floor = -1): void => {
  const bottoms = new Map<string, number>();
  let closer = first;
  while (closer !== undefined) {
    if (!closer.canClose) {
      closer = closer.next;
      continue;
    }
    const kind = `${closer.char}${closer.canOpen ? "+" : "-"}${closer.length % 3}`;
    const bottom = bottoms.get(kind) ?? floor;
    let opener = closer.prev;
    while (
      opener !== undefined &&
      opener.position > bottom &&
      !pairs(opener, closer)
    )
      opener = opener.prev;
    if (opener === undefined || opener.position <= bottom) {
      bottoms.set(kind, closer.position - 1);
      if (!closer.canOpen) unlink(closer);
      closer = closer.next;
      continue;
    }
    const use = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
    const tag = closer.char === "~" ? "del" : use === 2 ? "strong" : "em";
    opener.count -= use;
    closer.count -= use;
    opener.open = `<${tag}>${opener.open}`;
    closer.close = `${closer.close}</${tag}>`;
    // Delimiters between the two stay text.
    opener.next = closer;
    closer.prev = opener;
    if (opener.count === 0) unlink(opener);
    if (closer.count === 0) {
      unlink(closer);
      closer = closer.next;
    }
  }
};

/** A `[` or `![` that may open a link or an image: CommonMark's bracket stack. */
interface Bracket {
  readonly kind: "bracket";
  readonly image: boolean;
  /** Where its label starts in the text. */
  readonly start: number;
  /** Its index among the nodes. */
  readonly node: number;
  /** Its order among the text's brackets: a link deactivates every `[` before it. */
  readonly order: number;
  /** The last delimiter before it: emphasis in its label pairs above this one. */
  readonly delimiter: Delimiter | undefined;
}

/** An autolink or a bare URL: a link, but plain text inside another link's text, so links never nest. */
interface Url {
  readonly kind: "url";
  readonly url: string;
  readonly text: string;
}

/** An image, whose alt text is worked out only if it is shown: not inside another image's description. */
interface Image {
  readonly kind: "image";
  readonly url: string;
  readonly title: string | undefined;
  readonly label: string;
}

/** Text and atoms (code, HTML, finished links) as HTML, and what is not decided yet. */
type Node = string | Delimiter | Bracket | Url | Image;

const titleAttribute = (title: string | undefined): string =>
  title === undefined ? "" : ` title="${attribute(title)}"`;

const render = (
  nodes: ReadonlyArray<Node>,
  inLink: boolean,
  ctx: Context,
): string =>
  nodes
    .map((node) => {
      if (typeof node === "string") return node;
      switch (node.kind) {
        case "delimiter":
          return node.close + node.char.repeat(node.count) + node.open;
        case "bracket":
          return node.image ? "![" : "[";
        case "image":
          return `<img src="${attribute(src(node.url, ctx))}" alt="${attribute(plain(node.label))}"${titleAttribute(node.title)}>`;
        case "url":
          return inLink
            ? escapeHtml(node.text)
            : `<a href="${attribute(href(node.url, ctx))}">${escapeHtml(node.text)}</a>`;
      }
    })
    .join("");

/**
 * Inline Markdown as HTML, in one pass: brackets and emphasis delimiters wait
 * on stacks until they close (CommonMark's algorithm), so the time is linear.
 */
const inline = (text: string, ctx: Context): string => {
  if (ctx.depth > MAX_DEPTH) return escapeHtml(text);
  const nodes: Node[] = [];
  /** Text not yet pushed to `nodes`. */
  let out = "";
  let first: Delimiter | undefined;
  let last: Delimiter | undefined;
  let position = 0;
  const brackets: Bracket[] = [];
  let order = 0;
  /** A `[` ordered before this is inactive: links can't contain links. */
  let activeFrom = 0;
  /**
   * Lengths of backtick runs that no later run closes. A search further on
   * sees only fewer runs, so it does not read the rest of the text again.
   */
  const unclosed = new Set<number>();
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    const rest = text.slice(i);

    if (ch === "\\" && i + 1 < text.length) {
      const next = text.charAt(i + 1);
      if (next === "\n") {
        out += "<br>\n";
        i += 2;
        continue;
      }
      if (ESCAPABLE.test(next)) {
        out += escapeHtml(next);
        i += 2;
        continue;
      }
    }

    if (ch === "`") {
      const run = runEnd(text, i, "`");
      const end = unclosed.has(run - i)
        ? -1
        : closingBackticks(text, run, run - i);
      if (end >= 0) {
        const code = text.slice(run, end).replace(/\n/g, " ");
        const trimmed =
          /^ .* $/.test(code) && code.trim() !== "" ? code.slice(1, -1) : code;
        out += `<code>${escapeHtml(trimmed)}</code>`;
        i = end + run - i;
      } else {
        unclosed.add(run - i);
        out += text.slice(i, run);
        i = run;
      }
      continue;
    }

    if (ch === "<") {
      const auto = AUTOLINK.exec(rest);
      if (auto !== null) {
        const url = auto[1] ?? "";
        nodes.push(out, {
          kind: "url",
          url,
          text: url.replace(/^mailto:/, ""),
        });
        out = "";
        i += auto[0].length;
        continue;
      }
      const tag = HTML_TAG.exec(rest);
      if (tag !== null) {
        out += passHtml(tag[0], ctx);
        i += tag[0].length;
        continue;
      }
    }

    if (ch === "&") {
      const entity = ENTITY.exec(rest);
      if (entity !== null) {
        out += entity[0];
        i += entity[0].length;
        continue;
      }
    }

    if (ch === "[" || (ch === "!" && text[i + 1] === "[")) {
      const image = ch === "!";
      nodes.push(out);
      out = "";
      const bracket: Bracket = {
        kind: "bracket",
        image,
        start: i + (image ? 2 : 1),
        node: nodes.length,
        order: order++,
        delimiter: last,
      };
      brackets.push(bracket);
      nodes.push(bracket);
      i = bracket.start;
      continue;
    }

    if (ch === "]") {
      const opener = brackets.pop();
      const label = opener === undefined ? "" : text.slice(opener.start, i);
      const target =
        opener === undefined || (!opener.image && opener.order < activeFrom)
          ? undefined
          : linkTarget(text, i, label, ctx);
      if (opener === undefined || target === undefined) {
        out += "]";
        i++;
        continue;
      }
      nodes.push(out);
      const floor = opener.delimiter;
      emphasize(floor === undefined ? first : floor.next, floor?.position);
      if (floor === undefined) first = undefined;
      else floor.next = undefined;
      last = floor;
      if (opener.image) {
        nodes.length = opener.node;
        nodes.push({
          kind: "image",
          url: target.url,
          title: target.title,
          label,
        });
        out = "";
      } else {
        const content = render(nodes.slice(opener.node + 1), true, ctx);
        nodes.length = opener.node;
        out = `<a href="${attribute(href(target.url, ctx))}"${titleAttribute(target.title)}>${content}</a>`;
        activeFrom = opener.order;
      }
      i = target.end;
      continue;
    }

    if (ch === "*" || ch === "_" || ch === "~") {
      const end = runEnd(text, i, ch);
      const { canOpen, canClose } = flanking(text, i, end, ch);
      if ((canOpen || canClose) && (ch !== "~" || end - i === 2)) {
        const delimiter: Delimiter = {
          kind: "delimiter",
          char: ch,
          length: end - i,
          position: position++,
          canOpen,
          canClose,
          count: end - i,
          close: "",
          open: "",
          prev: last,
          next: undefined,
        };
        if (last === undefined) first = delimiter;
        else last.next = delimiter;
        last = delimiter;
        nodes.push(out, delimiter);
        out = "";
      } else {
        out += text.slice(i, end);
      }
      i = end;
      continue;
    }

    if (ch === "h" && (i === 0 || /[\s(*_~]/.test(text[i - 1] ?? ""))) {
      const url = (brackets.length > 0 ? BARE_URL_IN_BRACKETS : BARE_URL).exec(
        rest,
      );
      if (url !== null) {
        nodes.push(out, { kind: "url", url: url[0], text: url[0] });
        out = "";
        i += url[0].length;
        continue;
      }
    }

    if (ch === "\n") {
      out = out.endsWith("  ")
        ? `${out.trimEnd()}<br>\n`
        : `${out.trimEnd()}\n`;
      i++;
      continue;
    }

    out += escapeHtml(ch);
    i++;
  }
  if (nodes.length === 0) return out;
  nodes.push(out);
  emphasize(first);
  return render(nodes, false, ctx);
};

const href = (url: string, ctx: Context): string =>
  safeUrl((ctx.options.href ?? ((u) => u))(url));

const src = (url: string, ctx: Context): string =>
  ctx.options.src === undefined
    ? href(url, ctx)
    : safeUrl(ctx.options.src(url));

/**
 * An `a`, `img` or `source` tag, up to its `>`. As with other HTML, a `>` in
 * an attribute value ends it.
 */
const URL_TAG = /<(a|img|source)(?=[\s/>])[^<>]*>/gi;

/**
 * An attribute: a name, then `=` and a value in double quotes, in single
 * quotes or bare. A quoted text without a name is consumed too, so that no
 * attribute is found inside a value.
 */
const TAG_ATTRIBUTE =
  /([^\s"'<>/=]+)(?:(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?|"[^"]*"|'[^']*'/g;

const CHARACTER_REFERENCE =
  /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi;

const NAMED_CHARACTERS: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/**
 * The text of an attribute value. It decodes numeric references and the
 * five named ones of XML. A value with any other `&` reference gives
 * `undefined`, so that it stays as it is.
 */
const attributeText = (value: string): string | undefined => {
  const invalid: Array<number> = [];
  const text = value.replace(
    CHARACTER_REFERENCE,
    (reference, decimal?: string, hex?: string, name?: string) => {
      if (name !== undefined) return NAMED_CHARACTERS[name] ?? reference;
      const code =
        decimal === undefined ? parseInt(hex ?? "", 16) : Number(decimal);
      if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        invalid.push(code);
        return reference;
      }
      return String.fromCodePoint(code);
    },
  );
  const rest = value.replace(CHARACTER_REFERENCE, "");
  return invalid.length === 0 && !/&[\w#]/.test(rest) ? text : undefined;
};

/**
 * A `srcset` with each URL rewritten. A candidate is a URL, then
 * descriptors, and a comma ends it. A URL has no blank (a tab, a line break,
 * a form feed or a space) and does not start or end with a comma. A blank that the rewrite adds is percent-encoded, so that
 * it does not end the URL.
 */
const srcset = (value: string, rewrite: (url: string) => string): string =>
  value.replace(
    /(^|,)([\t\n\f\r ]*)([^\t\n\f\r ,](?:[^\t\n\f\r ]*[^\t\n\f\r ,])?)/g,
    (_match, comma: string, blank: string, url: string) =>
      `${comma}${blank}${rewrite(url).replace(/[\t\n\f\r ]/g, encodeURIComponent)}`,
  );

/** How a tag's attribute that holds a URL is rewritten, by tag and attribute. */
const urlAttribute = (
  tag: string,
  attribute: string | undefined,
  ctx: Context,
): ((text: string) => string) | undefined => {
  switch (`${tag.toLowerCase()} ${attribute?.toLowerCase() ?? ""}`) {
    case "a href":
      return (text) => href(text, ctx);
    case "img src":
    case "source src":
      return (text) => src(text, ctx);
    case "img srcset":
    case "source srcset":
      return (text) => srcset(text, (url) => src(url, ctx));
    default:
      return undefined;
  }
};

/**
 * HTML from the source, with the `href` of its `a` tags rewritten as link
 * targets, and the `src` and `srcset` of its `img` and `source` tags as image
 * sources. Without a `src` or `href` option, it passes through as it is.
 */
const passHtml = (html: string, ctx: Context): string =>
  ctx.options.src === undefined && ctx.options.href === undefined
    ? html
    : html.replace(URL_TAG, (tag, tagName: string) =>
        tag.replace(
          TAG_ATTRIBUTE,
          (
            attribute: string,
            name?: string,
            equals?: string,
            double?: string,
            single?: string,
            bare?: string,
          ) => {
            const rewrite = urlAttribute(tagName, name, ctx);
            const value = double ?? single ?? bare;
            const text = value === undefined ? undefined : attributeText(value);
            return rewrite === undefined || text === undefined
              ? attribute
              : `${name ?? ""}${equals ?? ""}"${escapeHtml(rewrite(text))}"`;
          },
        ),
      );

/** Text without Markdown punctuation, for `alt` attributes and slugs. */
const plain = (text: string): string =>
  withoutTags(withoutLinks(text)).replace(/[`*_~]/g, "");

/**
 * Each `[label](url)` and `![label](url)` as its label, as
 * `/!?\[([^\]]*)\]\([^)]*\)/g` matches them: to the first `]`, an `(`, then
 * the first `)`. Its cursors only move forward, so it takes linear time where
 * the expression would try each `[` to the end of the text.
 */
const withoutLinks = (text: string): string => {
  let out = "";
  let from = 0;
  let close = -1;
  let paren = -1;
  for (let open = text.indexOf("["); open >= 0;) {
    if (close <= open) close = text.indexOf("]", open + 1);
    if (close < 0) break;
    if (text[close + 1] !== "(") {
      open = text.indexOf("[", open + 1);
      continue;
    }
    if (paren < close + 2) paren = text.indexOf(")", close + 2);
    if (paren < 0) break;
    const bang = open > from && text[open - 1] === "!" ? 1 : 0;
    out += text.slice(from, open - bang) + text.slice(open + 1, close);
    from = paren + 1;
    open = text.indexOf("[", from);
  }
  return out + text.slice(from);
};

/** Text without `<…>` tags, as `/<[^>]*>/g` removes them, in linear time. */
const withoutTags = (text: string): string => {
  let out = "";
  let from = 0;
  for (
    let open = text.indexOf("<");
    open >= 0;
    open = text.indexOf("<", from)
  ) {
    const close = text.indexOf(">", open + 1);
    if (close < 0) break;
    out += text.slice(from, open);
    from = close + 1;
  }
  return out + text.slice(from);
};

// -------------------------------------------------------------------------------------
// blocks
// -------------------------------------------------------------------------------------

/**
 * The first line of a fenced block: its indent, its marker and its language.
 * A backtick can follow `~~~` on the line, but not three backticks, which then
 * start a code span. Nothing is matched after the language, so a line that is
 * no fence fails in linear time.
 */
const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})\s*(\S*)/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const HTML_BLOCK = /^ {0,3}(?:<\/?[A-Za-z][\w-]*(?:[\s/>]|$)|<!--)/;
const TABLE_DELIMITER = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const REFERENCE =
  /^ {0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?(?:\s+["'(](.*)["')])?\s*$/;

const isBlank = (line: string): boolean => line.trim() === "";

const startsBlock = (line: string, next: string | undefined): boolean =>
  FENCE.test(line) ||
  HEADING.test(line) ||
  RULE.test(line) ||
  QUOTE.test(line) ||
  LIST_ITEM.test(line) ||
  HTML_BLOCK.test(line) ||
  (line.includes("|") &&
    next !== undefined &&
    TABLE_DELIMITER.test(next) &&
    next.includes("-"));

const cells = (row: string): ReadonlyArray<string> => {
  const trimmed = row
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  const result: Array<string> = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed.charAt(i);
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "`") {
      inCode = !inCode;
      current += ch;
    } else if (ch === "|" && !inCode) {
      result.push(current.trim());
      current = "";
    } else current += ch;
  }
  result.push(current.trim());
  return result;
};

const alignment = (cell: string): string => {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  return left && right
    ? ' style="text-align:center"'
    : right
      ? ' style="text-align:right"'
      : left
        ? ' style="text-align:left"'
        : "";
};

const indentOf = (line: string): number =>
  line.length - line.trimStart().length;

const blocks = (
  lines: ReadonlyArray<string>,
  ctx: Context,
  tight = false,
): string => {
  if (ctx.depth > MAX_DEPTH)
    return `<p>${escapeHtml(lines.join("\n").trim())}</p>`;
  const out: Array<string> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (isBlank(line)) {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence !== null) {
      const indent = (fence[1] ?? "").length;
      const marker = fence[2] ?? "";
      const body: Array<string> = [];
      i++;
      while (
        i < lines.length &&
        !new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`).test(
          lines[i] ?? "",
        )
      ) {
        const content = lines[i] ?? "";
        body.push(content.slice(Math.min(indent, indentOf(content))));
        i++;
      }
      i++;
      const language = (fence[3] ?? "").toLowerCase();
      out.push(
        `<pre class="code"${language === "" ? "" : ` data-language="${attribute(language)}"`}><code>${ctx.options.code(body.join("\n"), language)}</code></pre>`,
      );
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading !== null) {
      const level = Math.min(
        6,
        (heading[1] ?? "").length + (ctx.options.headingOffset ?? 1) - 1,
      );
      const text = heading[2] ?? "";
      out.push(
        `<h${level} id="${attribute(ctx.slug(plain(text)))}">${inline(text, ctx)}</h${level}>`,
      );
      i++;
      continue;
    }

    if (RULE.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const body: Array<string> = [];
      while (i < lines.length && !isBlank(lines[i] ?? "")) {
        body.push((lines[i] ?? "").replace(QUOTE, ""));
        i++;
      }
      out.push(`<blockquote>\n${blocks(body, deeper(ctx))}\n</blockquote>`);
      continue;
    }

    const item = LIST_ITEM.exec(line);
    if (item !== null) {
      const ordered = /\d/.test(item[2] ?? "");
      const start = ordered ? Number.parseInt(item[2] ?? "", 10) : 1;
      const items: Array<Array<string>> = [];
      let loose = false;
      let sawBlank = false;
      while (i < lines.length) {
        const current = lines[i] ?? "";
        const match = LIST_ITEM.exec(current);
        if (
          match !== null &&
          /\d/.test(match[2] ?? "") === ordered &&
          indentOf(current) <= indentOf(line)
        ) {
          if (sawBlank && items.length > 0) loose = true;
          sawBlank = false;
          const contentIndent = match[0].length;
          const entry = [current.slice(contentIndent)];
          items.push(entry);
          i++;
          // continuation: indented lines, or lazy paragraph lines
          while (i < lines.length) {
            const next = lines[i] ?? "";
            if (isBlank(next)) {
              const following = lines[i + 1];
              if (
                following !== undefined &&
                !isBlank(following) &&
                indentOf(following) >= contentIndent
              ) {
                entry.push("");
                sawBlank = true;
                i++;
                continue;
              }
              sawBlank = true;
              i++;
              break;
            }
            if (indentOf(next) >= contentIndent) {
              entry.push(next.slice(contentIndent));
              i++;
              continue;
            }
            if (!sawBlank && !startsBlock(next, lines[i + 1])) {
              entry.push(next.trimStart());
              i++;
              continue;
            }
            break;
          }
          continue;
        }
        if (isBlank(current)) {
          sawBlank = true;
          i++;
          continue;
        }
        break;
      }
      const tag = ordered ? "ol" : "ul";
      const startAttribute = ordered && start !== 1 ? ` start="${start}"` : "";
      const rendered = items
        .map((body) => `<li>${blocks(body, deeper(ctx), !loose)}</li>`)
        .join("\n");
      out.push(`<${tag}${startAttribute}>\n${rendered}\n</${tag}>`);
      continue;
    }

    if (HTML_BLOCK.test(line)) {
      const body: Array<string> = [];
      while (i < lines.length && !isBlank(lines[i] ?? "")) {
        body.push(lines[i] ?? "");
        i++;
      }
      out.push(passHtml(body.join("\n"), ctx));
      continue;
    }

    const delimiter = lines[i + 1];
    if (
      line.includes("|") &&
      delimiter !== undefined &&
      TABLE_DELIMITER.test(delimiter) &&
      delimiter.includes("-")
    ) {
      const header = cells(line);
      const aligns = cells(delimiter).map(alignment);
      i += 2;
      const rows: Array<ReadonlyArray<string>> = [];
      while (
        i < lines.length &&
        !isBlank(lines[i] ?? "") &&
        (lines[i] ?? "").includes("|")
      ) {
        rows.push(cells(lines[i] ?? ""));
        i++;
      }
      const row = (values: ReadonlyArray<string>, cell: "th" | "td") =>
        `<tr>${header.map((_, k) => `<${cell}${aligns[k] ?? ""}>${inline(values[k] ?? "", ctx)}</${cell}>`).join("")}</tr>`;
      out.push(
        `<div class="table"><table>\n<thead>${row(header, "th")}</thead>\n<tbody>\n${rows
          .map((r) => row(r, "td"))
          .join("\n")}\n</tbody>\n</table></div>`,
      );
      continue;
    }

    const paragraph: Array<string> = [];
    while (i < lines.length && !isBlank(lines[i] ?? "")) {
      const current = lines[i] ?? "";
      if (
        paragraph.length > 0 &&
        startsBlock(current, lines[i + 1]) &&
        !LIST_ITEM.test(current)
      )
        break;
      if (
        paragraph.length > 0 &&
        LIST_ITEM.test(current) &&
        !/^\s*1[.)]|^\s*[-*+]/.test(current)
      ) {
        paragraph.push(current);
        i++;
        continue;
      }
      if (paragraph.length > 0 && LIST_ITEM.test(current)) break;
      paragraph.push(current.trimStart());
      i++;
    }
    const text = inline(paragraph.join("\n").trimEnd(), ctx);
    out.push(tight ? text : `<p>${text}</p>`);
  }
  return out.join("\n");
};

/**
 * Markdown to HTML.
 *
 * @category printers
 * @since 0.1.0
 */
export const markdownToHtml = (
  markdown: string,
  options: MarkupOptions,
): string => {
  const references = new Map<
    string,
    { readonly url: string; readonly title: string | undefined }
  >();
  const lines: Array<string> = [];
  let inFence = false;
  for (const line of markdown
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .split("\n")) {
    if (FENCE.test(line) || (inFence && /^ {0,3}(`{3,}|~{3,})\s*$/.test(line)))
      inFence = !inFence;
    const reference = inFence ? null : REFERENCE.exec(line);
    if (reference !== null) {
      references.set((reference[1] ?? "").toLowerCase().trim(), {
        url: reference[2] ?? "",
        title: reference[3],
      });
    } else lines.push(line);
  }
  const slugs = slugger();
  return blocks(lines, { options, references, slug: slugs.slug, depth: 0 });
};
