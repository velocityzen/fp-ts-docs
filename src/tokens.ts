/**
 * A small, lossless TypeScript tokenizer for laying out signatures and
 * highlighting code. Joining the tokens always gives back the input, even for
 * code that does not parse.
 *
 * @since 0.1.0
 */
import { Iterable as I } from "fp-ts-iterators";
import { pipe } from "fp-ts/lib/function.js";

/**
 * @category model
 * @since 0.1.0
 */
export type TokenKind =
  | "whitespace"
  | "newline"
  | "comment"
  | "string"
  | "template"
  | "regexp"
  | "number"
  | "keyword"
  | "identifier"
  | "punctuation"
  | "other";

/**
 * @category model
 * @since 0.1.0
 */
export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
}

/**
 * @category constants
 * @since 0.1.0
 */
export const keywords: ReadonlySet<string> = new Set(
  (
    "abstract accessor any as asserts async await bigint boolean break case catch class const constructor continue " +
    "debugger declare default delete do else enum export extends false finally for from function get if implements " +
    "import in infer instanceof interface is keyof let module namespace never new null number object of out override " +
    "package private protected public readonly require return satisfies set static string super switch symbol this " +
    "throw true try type typeof undefined unique unknown using var void while with yield"
  ).split(" "),
);

// `<` and `>` are never merged, so that `Foo<Bar<X>>` and `Array<<A>() => A>`
// keep balanced brackets.
const punctuators: ReadonlyArray<string> = [
  "...",
  "===",
  "!==",
  "**=",
  "&&=",
  "||=",
  "??=",
  "=>",
  "==",
  "!=",
  "&&",
  "||",
  "??",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "**",
];

/** The punctuators by their first character, longest first as in the list. */
const punctuatorsByFirst: ReadonlyMap<
  string,
  ReadonlyArray<string>
> = punctuators.reduce((map, p) => {
  map.set(p.charAt(0), [...(map.get(p.charAt(0)) ?? []), p]);
  return map;
}, new Map<string, Array<string>>());

const isNewline = (ch: string): boolean =>
  ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029";
const isSpace = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0b ||
    code === 0x0c ||
    code === 0xa0 ||
    code === 0xfeff
  );
};

const isDigit = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  return code >= 0x30 && code <= 0x39;
};

const isAsciiLetter = (code: number): boolean =>
  (code >= 0x61 && code <= 0x7a) || (code >= 0x41 && code <= 0x5a);

// ASCII is decided by character code; the Unicode classes are tested only beyond it.
const isIdentifierStart = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  if (code < 0x80)
    return (
      isAsciiLetter(code) || code === 0x24 || code === 0x5f || code === 0x23
    );
  return /^[\p{L}\p{Nl}]$/u.test(ch);
};

const isIdentifierPart = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  if (code < 0x80)
    return (
      isAsciiLetter(code) ||
      (code >= 0x30 && code <= 0x39) ||
      code === 0x24 ||
      code === 0x5f
    );
  return /^[\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}\u200c\u200d]$/u.test(ch);
};

const isHighSurrogate = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  return code >= 0xd800 && code <= 0xdbff;
};

/** Read at `lastIndex`, without slicing the source. */
const numberPattern =
  /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)n?/y;

const numberLength = (source: string, start: number): number => {
  numberPattern.lastIndex = start;
  return numberPattern.exec(source)?.[0].length ?? 1;
};

/** End (exclusive) of a quoted string starting at `start`; stops before a newline. */
const scanString = (source: string, start: number): number => {
  const quote = source.charAt(start);
  let i = start + 1;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (ch === "\\") i += 2;
    else if (ch === quote) return i + 1;
    else if (isNewline(ch)) return i;
    else i += 1;
  }
  return source.length;
};

/**
 * End (exclusive) of a template literal starting at `start`, `${}` included.
 * A loop with its own stack, not recursion, reads the templates inside `${}`,
 * so deeply nested ones do not run out of stack.
 */
const scanTemplate = (source: string, start: number): number => {
  /** Open braces of the innermost `${}`, or 0 in the text of a template. */
  let depth = 0;
  /** The same for each template around the innermost one. */
  const outer: Array<number> = [];
  let i = start + 1;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (depth === 0) {
      if (ch === "\\") i += 2;
      else if (ch === "$" && source.charAt(i + 1) === "{") {
        depth = 1;
        i += 2;
      } else {
        i += 1;
        if (ch === "`") {
          const around = outer.pop();
          if (around === undefined) return i;
          depth = around;
        }
      }
    } else if (ch === "'" || ch === '"') i = scanString(source, i);
    else {
      i += 1;
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === "`") {
        outer.push(depth);
        depth = 0;
      }
    }
  }
  return source.length;
};

/**
 * End (exclusive) of a regular expression literal, or `undefined` when there
 * is none.
 *
 * A scan goes through states: a position, and whether that position is in a
 * character class. The state `2 * position + 1` is in a class, and
 * `2 * position` is not. The rest of a scan depends only on its state. A scan
 * that finds no end adds each of its states to `failed`. A later scan that
 * comes to a failed state stops there, because it cannot find an end either.
 * So no two failed scans read the same state, and the scans of one input take
 * linear time together, even on a long line with a `[` that never closes.
 */
const scanRegExp = (
  source: string,
  start: number,
  failed: Set<number>,
): number | undefined => {
  const states: Array<number> = [];
  let i = start + 1;
  let inClass = false;
  while (i < source.length && !isNewline(source.charAt(i))) {
    const state = 2 * i + (inClass ? 1 : 0);
    if (failed.has(state)) break;
    states.push(state);
    const ch = source.charAt(i);
    if (ch === "\\") i += 2;
    else if (ch === "[" || ch === "]") {
      inClass = ch === "[";
      i += 1;
    } else if (ch === "/" && !inClass) {
      i += 1;
      while (i < source.length && /[a-z]/.test(source.charAt(i))) i += 1;
      return i;
    } else i += 1;
  }
  for (const state of states) failed.add(state);
  return undefined;
};

/** A `/` starts a regular expression unless it follows something that ends an expression. */
const regExpAllowedAfter = (previous: Token | undefined): boolean => {
  if (previous === undefined) return true;
  switch (previous.kind) {
    case "identifier":
    case "number":
    case "string":
    case "template":
    case "regexp":
      return false;
    case "keyword":
      return !["this", "super", "true", "false", "null", "undefined"].includes(
        previous.text,
      );
    case "punctuation":
      return ![")", "]", "}"].includes(previous.text);
    default:
      return true;
  }
};

const token = (kind: TokenKind, text: string): Token => ({ kind, text });

/**
 * Splits source text into tokens. Never fails: unterminated strings and
 * comments run to the end of the line or the input.
 *
 * @category parsers
 * @since 0.1.0
 */
export function* tokenize(source: string): Generator<Token> {
  let i = 0;
  let previous: Token | undefined;
  const failedRegExpStates = new Set<number>();
  while (i < source.length) {
    const ch = source.charAt(i);
    const next = source.charAt(i + 1);
    // A comment starts with `//` or `/*`; any other `/` can start a regular
    // expression, unless it follows the end of an expression.
    const regExpEnd =
      ch === "/" && next !== "/" && next !== "*" && regExpAllowedAfter(previous)
        ? scanRegExp(source, i, failedRegExpStates)
        : undefined;
    let end: number;
    let kind: TokenKind;
    if (isNewline(ch)) {
      end = ch === "\r" && next === "\n" ? i + 2 : i + 1;
      kind = "newline";
    } else if (isSpace(ch)) {
      end = i + 1;
      while (end < source.length && isSpace(source.charAt(end))) end += 1;
      kind = "whitespace";
    } else if (ch === "/" && next === "/") {
      end = i + 2;
      while (end < source.length && !isNewline(source.charAt(end))) end += 1;
      kind = "comment";
    } else if (ch === "/" && next === "*") {
      const close = source.indexOf("*/", i + 2);
      end = close < 0 ? source.length : close + 2;
      kind = "comment";
    } else if (ch === "'" || ch === '"') {
      end = scanString(source, i);
      kind = "string";
    } else if (ch === "`") {
      end = scanTemplate(source, i);
      kind = "template";
    } else if (isDigit(ch) || (ch === "." && isDigit(next))) {
      end = i + numberLength(source, i);
      kind = "number";
    } else if (isIdentifierStart(ch)) {
      end = i + 1;
      while (end < source.length && isIdentifierPart(source.charAt(end)))
        end += 1;
      kind = keywords.has(source.slice(i, end)) ? "keyword" : "identifier";
    } else if (regExpEnd !== undefined) {
      end = regExpEnd;
      kind = "regexp";
    } else {
      const punctuator = punctuatorsByFirst
        .get(ch)
        ?.find((p) => source.startsWith(p, i));
      if (punctuator !== undefined) {
        end = i + punctuator.length;
        kind = "punctuation";
      } else {
        end = i + 1;
        kind = /[{}()[\];,.<>?:=+\-*/%&|^!~@]/.test(ch)
          ? "punctuation"
          : "other";
      }
    }
    // A surrogate pair must not be split in two tokens.
    if (end < source.length && isHighSurrogate(source.charAt(end - 1)))
      end += 1;
    const t = token(kind, source.slice(i, end));
    if (kind !== "whitespace" && kind !== "newline" && kind !== "comment")
      previous = t;
    yield t;
    i = end;
  }
}

/**
 * @category utils
 * @since 0.1.0
 */
export const tokens = (source: string): ReadonlyArray<Token> =>
  pipe(tokenize(source), I.toArray);

/**
 * @category utils
 * @since 0.1.0
 */
export const isTrivia = (t: Token): boolean =>
  t.kind === "whitespace" || t.kind === "newline" || t.kind === "comment";
