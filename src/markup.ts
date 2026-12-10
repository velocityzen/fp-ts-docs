/**
 * The Markdown of descriptions and home pages as HTML, without a dependency:
 * headings, paragraphs, fenced code, lists, block quotes, tables, rules,
 * links (inline, reference and bare URLs), images, emphasis, strike-through
 * and inline code. HTML in the source passes through, as in CommonMark; all
 * other text is escaped.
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
  /** Rewrites link targets, e.g. `.md` pages to `.html`. */
  readonly href?: (url: string) => string;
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
  /** How deeply the current text is nested in quotes, list items, links and emphasis. */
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
const BARE_URL = /^https?:\/\/[^\s<]*[^\s<.,:;"')\]!?]/;
const ENTITY = /^&(?:#\d+|#x[\da-fA-F]+|[A-Za-z][\w]*);/;

const attribute = (value: string): string => escapeHtml(value);

const safeUrl = (url: string): string =>
  /^\s*javascript:/i.test(url) ? "#" : url;

/** The index of the `]` closing the `[` at `start`, skipping code spans and nested brackets. */
const closingBracket = (text: string, start: number): number => {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") i++;
    else if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) return i;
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
    /^\(\s*(<[^>]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/.exec(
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
  const key = (
    reference === null || reference[1] === "" ? label : (reference[1] ?? "")
  )
    .toLowerCase()
    .trim();
  const found = ctx.references.get(key);
  return found === undefined
    ? undefined
    : { ...found, end: close + 1 + (reference?.[0].length ?? 0) };
};

const emphasisTags: Readonly<Record<string, string>> = {
  "*": "em",
  _: "em",
  "**": "strong",
  __: "strong",
  "~~": "del",
};

/** The closing delimiter of an emphasis opened at `start`, if it closes. */
const closingDelimiter = (
  text: string,
  start: number,
  delimiter: string,
): number => {
  const from = start + delimiter.length;
  if (from >= text.length || /\s/.test(text[from] ?? "")) return -1;
  if (
    delimiter.startsWith("_") &&
    start > 0 &&
    /\w/.test(text[start - 1] ?? "")
  )
    return -1;
  for (let i = from + 1; i <= text.length - delimiter.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end < 0) return -1;
      i = end;
      continue;
    }
    if (
      text.startsWith(delimiter, i) &&
      !/\s/.test(text[i - 1] ?? "") &&
      text[i + delimiter.length] !== delimiter[0] &&
      !(
        delimiter.startsWith("_") && /\w/.test(text[i + delimiter.length] ?? "")
      )
    ) {
      return i;
    }
  }
  return -1;
};

const inline = (text: string, ctx: Context): string => {
  if (ctx.depth > MAX_DEPTH) return escapeHtml(text);
  let out = "";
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
      const run = /^`+/.exec(rest)?.[0] ?? "`";
      const end = text.indexOf(run, i + run.length);
      if (end >= 0 && text[end + run.length] !== "`") {
        const code = text.slice(i + run.length, end).replace(/\n/g, " ");
        const trimmed =
          /^ .* $/.test(code) && code.trim() !== "" ? code.slice(1, -1) : code;
        out += `<code>${escapeHtml(trimmed)}</code>`;
        i = end + run.length;
      } else {
        out += run;
        i += run.length;
      }
      continue;
    }

    if (ch === "<") {
      const auto = AUTOLINK.exec(rest);
      if (auto !== null) {
        const url = auto[1] ?? "";
        out += `<a href="${attribute(href(url, ctx))}">${escapeHtml(url.replace(/^mailto:/, ""))}</a>`;
        i += auto[0].length;
        continue;
      }
      const tag = HTML_TAG.exec(rest);
      if (tag !== null) {
        out += tag[0];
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
      const open = ch === "!" ? i + 1 : i;
      const close = closingBracket(text, open);
      if (close > 0) {
        const label = text.slice(open + 1, close);
        const target = linkTarget(text, close, label, ctx);
        if (target !== undefined) {
          const title =
            target.title === undefined
              ? ""
              : ` title="${attribute(target.title)}"`;
          out +=
            ch === "!"
              ? `<img src="${attribute(href(target.url, ctx))}" alt="${attribute(plain(label))}"${title}>`
              : `<a href="${attribute(href(target.url, ctx))}"${title}>${inline(label, deeper(ctx))}</a>`;
          i = target.end;
          continue;
        }
      }
    }

    if (ch === "*" || ch === "_" || ch === "~") {
      const double = text[i + 1] === ch;
      const delimiter = double ? ch + ch : ch;
      const tag = emphasisTags[delimiter];
      if (tag !== undefined) {
        const end = closingDelimiter(text, i, delimiter);
        if (end > 0) {
          out += `<${tag}>${inline(text.slice(i + delimiter.length, end), deeper(ctx))}</${tag}>`;
          i = end + delimiter.length;
          continue;
        }
      }
      out += escapeHtml(delimiter);
      i += delimiter.length;
      continue;
    }

    if (ch === "h" && (i === 0 || /[\s(]/.test(text[i - 1] ?? ""))) {
      const url = BARE_URL.exec(rest);
      if (url !== null) {
        out += `<a href="${attribute(href(url[0], ctx))}">${escapeHtml(url[0])}</a>`;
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
  return out;
};

const href = (url: string, ctx: Context): string =>
  safeUrl((ctx.options.href ?? ((u) => u))(url));

/** Text without Markdown punctuation, for `alt` attributes and slugs. */
const plain = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/[`*_~]/g, "");

// -------------------------------------------------------------------------------------
// blocks
// -------------------------------------------------------------------------------------

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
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
      out.push(body.join("\n"));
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
