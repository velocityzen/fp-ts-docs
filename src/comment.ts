/**
 * Doc comment parsing. It follows doctrine, the parser that docs-ts used, so
 * the same comments give the same descriptions, tags and examples.
 *
 * @since 0.1.0
 */
import { Iterable as I } from "fp-ts-iterators";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import { flow, pipe } from "fp-ts/lib/function.js";

/**
 * A block tag such as `@since 0.1.0`: its title without the `@`, and its text.
 * The text is `None` when the tag has no text.
 *
 * @category model
 * @since 0.1.0
 */
export interface Tag {
  readonly title: string;
  readonly description: O.Option<string>;
}

/**
 * A parsed doc comment: the text before the first tag, and the tags in order.
 *
 * @category model
 * @since 0.1.0
 */
export interface Comment {
  readonly description: O.Option<string>;
  readonly tags: ReadonlyArray<Tag>;
}

const isLineTerminator = (ch: string): boolean =>
  ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029";

/** ECMAScript's white space, other than line terminators, as doctrine reads it. */
const isWhiteSpace = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0b ||
    code === 0x0c ||
    (code >= 0xa0 && isWideWhiteSpace(code))
  );
};

const isWideWhiteSpace = (code: number): boolean =>
  code === 0xa0 ||
  code === 0xfeff ||
  code === 0x1680 ||
  (code >= 0x2000 && code <= 0x200a) ||
  code === 0x202f ||
  code === 0x205f ||
  code === 0x3000;

const trim = (s: string): string => s.replace(/^\s+/, "").replace(/\s+$/, "");

const nonEmpty = (s: string): O.Option<string> =>
  s.length > 0 ? O.some(s) : O.none;

type UnwrapMode = "beforeStar" | "star" | "afterStar";

/** One character of doctrine's unwrap state machine: the next mode and what to keep. */
const unwrapStep = (
  mode: UnwrapMode,
  ch: string,
): readonly [UnwrapMode, string] => {
  switch (mode) {
    case "beforeStar":
      if (isLineTerminator(ch)) return ["beforeStar", ch];
      if (ch === "*") return ["star", ""];
      return isWhiteSpace(ch) ? ["beforeStar", ""] : ["afterStar", ch];
    case "star":
      return [
        isLineTerminator(ch) ? "beforeStar" : "afterStar",
        isWhiteSpace(ch) ? "" : ch,
      ];
    case "afterStar":
      return [isLineTerminator(ch) ? "beforeStar" : "afterStar", ch];
  }
};

/**
 * Removes the comment delimiters and the leading `*` of every line, as
 * doctrine's `unwrap` does. It keeps the indentation after the first space.
 *
 * @category parsers
 * @since 0.1.0
 */
export const unwrap = (text: string): string => {
  const body = text.replace(/^\/\*\*?/, "").replace(/\*\/$/, "");
  // A loop rather than a fold: this runs on every character of every comment.
  let mode: UnwrapMode = "beforeStar";
  let out = "";
  for (let i = 0; i < body.length; i += 1) {
    const [next, keep] = unwrapStep(mode, body.charAt(i));
    mode = next;
    out += keep;
  }
  return out.replace(/\s+$/, "");
};

/** Index of the next tag: an `@` that is the first non-blank of a line. */
const seekContent = (source: string, from: number): number => {
  let waiting = false;
  let last = from;
  while (last < source.length) {
    const ch = source.charAt(last);
    if (
      isLineTerminator(ch) &&
      !(ch === "\r" && source.charAt(last + 1) === "\n")
    ) {
      waiting = true;
    } else if (waiting) {
      if (ch === "@") break;
      if (!isWhiteSpace(ch)) waiting = false;
    }
    last += 1;
  }
  return last;
};

/** End of the description: the first `@` that starts a line. */
const scanDescription = (source: string): number => {
  let atAllowed = true;
  let index = 0;
  while (index < source.length) {
    const ch = source.charAt(index);
    if (atAllowed && ch === "@") break;
    if (isLineTerminator(ch)) atAllowed = true;
    else if (atAllowed && !isWhiteSpace(ch)) atAllowed = false;
    index += 1;
  }
  return index;
};

const tagDescription = (title: string, content: string): O.Option<string> => {
  const text = trim(content);
  if (title === "example") {
    const start = text.indexOf("<caption>");
    const end = text.indexOf("</caption>");
    return nonEmpty(
      start >= 0 && end >= 0
        ? trim(text.substring(end + "</caption>".length))
        : text,
    );
  }
  return nonEmpty(/^-\s+/.test(text) ? text.substring(2) : text);
};

const isTagCharacter = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a);

function* scanTags(source: string, from: number): Generator<Tag> {
  let index = source.indexOf("@", from);
  while (index >= 0 && index < source.length) {
    let end = index + 1;
    while (end < source.length && isTagCharacter(source.charCodeAt(end)))
      end += 1;
    const title = source.substring(index + 1, end);
    const last = seekContent(source, end);
    if (title.length > 0) {
      yield {
        title,
        description: tagDescription(title, source.substring(end, last)),
      };
    }
    index = last < source.length ? last : -1;
  }
}

/**
 * Parses an unwrapped or raw `/** ... *\/` comment.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseComment = (text: string): Comment => {
  const source = text.trimStart().startsWith("/*") ? unwrap(text.trim()) : text;
  const end = scanDescription(source);
  return {
    description: nonEmpty(trim(source.substring(0, end))),
    tags: pipe(scanTags(source, end), I.toArray),
  };
};

/**
 * All tags with the given title, in order.
 *
 * @category utils
 * @since 0.1.0
 */
export const getTags =
  (title: string) =>
  (comment: Comment): ReadonlyArray<Tag> =>
    pipe(
      comment.tags,
      RA.filter((tag) => tag.title === title),
    );

/**
 * Whether the comment has at least one tag with the given title.
 *
 * @category utils
 * @since 0.1.0
 */
export const hasTag = (title: string): ((comment: Comment) => boolean) =>
  flow(getTags(title), RA.isNonEmpty);

/**
 * The value of the first tag with the given title. `Some(None)` means that the
 * tag is there without a value.
 *
 * @category utils
 * @since 0.1.0
 */
export const getTag = (
  title: string,
): ((comment: Comment) => O.Option<O.Option<string>>) =>
  flow(
    getTags(title),
    RA.head,
    O.map((tag) => tag.description),
  );

/**
 * Every non-empty value of the tags with the given title.
 *
 * @category utils
 * @since 0.1.0
 */
export const getTagValues = (
  title: string,
): ((comment: Comment) => ReadonlyArray<string>) =>
  flow(
    getTags(title),
    RA.filterMap((tag) => tag.description),
  );

/**
 * Prints a comment back as a `/** ... *\/` block. When `printComment` can
 * represent a comment, `parseComment` reads the same comment back.
 *
 * @category printers
 * @since 0.1.0
 */
export const printComment = (comment: Comment): string => {
  const sections = [
    ...pipe(
      comment.description,
      O.match(
        () => [],
        (d) => [d],
      ),
    ),
    ...comment.tags.map((tag) =>
      pipe(
        tag.description,
        O.match(
          () => `@${tag.title}`,
          (d) =>
            tag.title === "example" || d.includes("\n")
              ? `@${tag.title}\n${d}`
              : `@${tag.title} ${d}`,
        ),
      ),
    ),
  ];
  const lines = sections.join("\n\n").split("\n");
  return [
    "/**",
    ...lines.map((line) => (line.length === 0 ? " *" : ` * ${line}`)),
    " */",
  ].join("\n");
};
