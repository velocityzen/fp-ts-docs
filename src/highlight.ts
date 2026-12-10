/**
 * Build-time syntax highlighting for TypeScript, on the lossless tokenizer:
 * the text of the output, tags removed and entities decoded, is the input.
 * Type names can be linked to their documentation.
 *
 * @since 0.1.0
 */
import * as O from "fp-ts/lib/Option.js";
import { pipe } from "fp-ts/lib/function.js";
import { type Token, tokenize } from "./tokens.ts";

const hasSpecial = /[&<>"']/;

const escapeCharacter = (ch: string): string =>
  ch === "&"
    ? "&amp;"
    : ch === "<"
      ? "&lt;"
      : ch === ">"
        ? "&gt;"
        : ch === '"'
          ? "&quot;"
          : "&#39;";

/**
 * @category utils
 * @since 0.1.0
 */
export const escapeHtml = (text: string): string =>
  // Most tokens need no escape: testing first saves building a new string.
  hasSpecial.test(text) ? text.replace(/[&<>"']/g, escapeCharacter) : text;

/** Keywords that name values or types rather than structure. */
const builtins: ReadonlySet<string> = new Set(
  "any bigint boolean false never null number object string symbol this true undefined unknown void".split(
    " ",
  ),
);

/** Keywords after which an identifier is being declared. */
const declarers: ReadonlySet<string> = new Set(
  "class const enum function interface let namespace type var".split(" "),
);

/**
 * How a token is shown: a CSS class (`tok-…`) or none.
 *
 * @category model
 * @since 0.1.0
 */
export type Style =
  | "keyword"
  | "builtin"
  | "string"
  | "number"
  | "comment"
  | "regexp"
  | "type"
  | "function"
  | "declaration"
  | "punctuation";

const isSignificant = (token: Token): boolean =>
  token.kind !== "whitespace" &&
  token.kind !== "newline" &&
  token.kind !== "comment";

const styleOf = (
  token: Token,
  previous: Token | undefined,
  next: Token | undefined,
): O.Option<Style> => {
  switch (token.kind) {
    case "keyword":
      return O.some(builtins.has(token.text) ? "builtin" : "keyword");
    case "string":
    case "template":
      return O.some("string");
    case "number":
      return O.some("number");
    case "comment":
      return O.some("comment");
    case "regexp":
      return O.some("regexp");
    case "punctuation":
      return O.some("punctuation");
    case "identifier":
      if (previous?.kind === "keyword" && declarers.has(previous.text))
        return O.some("declaration");
      if (next?.text === ".") return O.none; // a namespace: `O.Option`, `M.some`
      if (/^[A-Z]/.test(token.text)) return O.some("type");
      if (next?.text === "(") return O.some("function");
      return O.none;
    default:
      return O.none;
  }
};

/**
 * @category model
 * @since 0.1.0
 */
export interface HighlightOptions {
  /**
   * Where a type name links to, if anywhere. A name after one namespace
   * (`M.Module`) comes with its `qualifier`, `M`; longer paths (`a.b.C`) and
   * names being declared are not asked for.
   */
  readonly link?: (name: string, qualifier?: string) => O.Option<string>;
}

/** `M` in `M.Module`, when the name after `.` follows a single identifier. */
const qualifierOf = (
  significant: ReadonlyArray<{ readonly token: Token }>,
  k: number,
): string | undefined => {
  const qualifier = significant[k - 2]?.token;
  return significant[k - 1]?.token.text === "." &&
    qualifier?.kind === "identifier" &&
    significant[k - 3]?.token.text !== "."
    ? qualifier.text
    : undefined;
};

/**
 * Highlights TypeScript source as HTML spans.
 *
 * @category utils
 * @since 0.1.0
 */
export const highlight = (
  source: string,
  options: HighlightOptions = {},
): string => {
  const tokens = [...tokenize(source)];
  const significant = tokens
    .map((token, i) => ({ token, i }))
    .filter(({ token }) => isSignificant(token));
  const neighbours = new Map(
    significant.map(({ i }, k) => [
      i,
      {
        previous: significant[k - 1]?.token,
        next: significant[k + 1]?.token,
        qualifier: qualifierOf(significant, k),
      },
    ]),
  );
  const { link } = options;
  return tokens
    .map((token, i) => {
      const { previous, next, qualifier } = neighbours.get(i) ?? {};
      const style = styleOf(token, previous, next);
      const text = escapeHtml(token.text);
      const linked =
        token.kind !== "identifier" ||
        link === undefined ||
        !pipe(
          style,
          O.exists((s) => s === "type"),
        )
          ? O.none
          : previous?.text !== "."
            ? link(token.text)
            : qualifier !== undefined
              ? link(token.text, qualifier)
              : O.none;
      const inner = pipe(
        linked,
        O.match(
          () => text,
          (href) => `<a href="${escapeHtml(href)}">${text}</a>`,
        ),
      );
      return pipe(
        style,
        O.match(
          () => inner,
          (s) => `<span class="tok-${s}">${inner}</span>`,
        ),
      );
    })
    .join("");
};
