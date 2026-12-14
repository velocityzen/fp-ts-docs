import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as O from "fp-ts/lib/Option.js";
import { pipe } from "fp-ts/lib/function.js";
import { expect, test } from "vitest";
import {
  type Comment,
  getTag,
  getTags,
  getTagValues,
  hasTag,
  parseComment,
  printComment,
  type Tag,
} from "../../src/comment.ts";
import { anyText, chance, commentSafe, count, pick } from "./support.ts";

const WORDS = [
  "map",
  "the",
  "value",
  "`code`",
  "A",
  "(x)",
  "1.0",
  "é",
  "x*y",
  "end.",
  "{ a }",
  "<b>",
  "a_b",
  "😀",
  "*",
  "/",
  "@",
  "-",
  "\t",
];

/**
 * One line `printComment` can carry: no line terminator, no `*\/`, and no `@`
 * as its first non-blank, which would start a tag. Anything else goes: any
 * Unicode, lone surrogates, control characters, a leading `*` or `/`.
 */
const line = (tc: hegel.TestCase): string => {
  const raw = chance(tc)
    ? tc
        .draw(gs.arrays(gs.sampledFrom(WORDS), { minSize: 1, maxSize: 6 }))
        .join(pick(tc, [" ", "", "  "]))
    : anyText(tc, 80);
  const text = commentSafe(raw.replace(/[\n\r\u2028\u2029]/g, " "));
  return /^\s*@/.test(text) ? `x${text}` : text;
};

const lines = (tc: hegel.TestCase, max: number): string =>
  Array.from({ length: count(tc, 1, max) }, () =>
    count(tc, 0, 5) === 0 ? "" : line(tc),
  ).join("\n");

/** As the parser gives text back: without blanks around it, and absent when empty. */
const value = (text: string): O.Option<string> => {
  const trimmed = text.replace(/^\s+/, "").replace(/\s+$/, "");
  return trimmed.length > 0 ? O.some(trimmed) : O.none;
};

/** Example code: its first line unindented, later ones indented with spaces or tabs. */
const code = (tc: hegel.TestCase): string => {
  const body = Array.from({ length: count(tc, 0, 5) }, () =>
    count(tc, 0, 4) === 0
      ? ""
      : `${pick(tc, ["", "  ", "    ", "\t"])}${line(tc)}`,
  );
  return [line(tc), ...body].join("\n");
};

const tag = (tc: hegel.TestCase): Tag => {
  const title = chance(tc)
    ? pick(tc, [
        "since",
        "category",
        "deprecated",
        "param",
        "see",
        "example",
        "internal",
        "ignore",
      ])
    : tc.draw(gs.text({ alphabet: "abcXYZ0189", minSize: 1, maxSize: 10 }));
  if (title === "example") {
    // `<caption>…</caption>` is the example's title, not its code.
    const text = code(tc);
    return {
      title,
      description:
        chance(tc) && !text.includes("</caption>") ? value(text) : O.none,
    };
  }
  const text = chance(tc) ? line(tc) : lines(tc, 3);
  // A leading `- ` separates a tag from its value and is dropped.
  return {
    title,
    description: chance(tc) && !/^\s*-\s/.test(text) ? value(text) : O.none,
  };
};

const comment = (tc: hegel.TestCase): Comment => ({
  description: chance(tc) ? value(lines(tc, 6)) : O.none,
  tags: Array.from({ length: count(tc, 0, 6) }, () => tag(tc)),
});

test("parseComment reads back what printComment prints", () => {
  hegel.test((tc) => {
    const c = comment(tc);
    expect(parseComment(printComment(c))).toEqual(c);
  });
});

test("a comment with CRLF line ends reads as with LF, but for the line ends", () => {
  hegel.test((tc) => {
    const printed = printComment(comment(tc));
    const lf = (o: O.Option<string>) =>
      O.map((s: string) => s.replace(/\r\n/g, "\n"))(o);
    const crlf = parseComment(printed.replace(/\n/g, "\r\n"));
    expect({
      description: lf(crlf.description),
      tags: crlf.tags.map((t) => ({ ...t, description: lf(t.description) })),
    }).toEqual(parseComment(printed));
  });
});

test("parseComment never throws, on any text", () => {
  hegel.test((tc) => {
    const body = anyText(tc);
    parseComment(chance(tc) ? `/**${body}*/` : body);
  });
});

test("every tag's title follows its @ in the comment's own text, so a text search finds a tag without a parse", () => {
  hegel.test((tc) => {
    const injected = pick(tc, [
      "\n * @internal",
      "\n@ignore ",
      "\n *\t@internal\n",
      "* @ignore",
      "@",
      "",
    ]);
    const raw = chance(tc)
      ? printComment(comment(tc))
      : `/**${anyText(tc)}${injected}${anyText(tc)}*/`;
    const text = chance(tc)
      ? raw
      : raw.replace(/\n/g, pick(tc, ["\r\n", "\r", " ", "\n *  ", "\n*"]));
    for (const t of parseComment(text).tags)
      expect(text).toContain(`@${t.title}`);
  });
});

/** A tag title to look up: one the comment has, or one it may not have. */
const title = (tc: hegel.TestCase, c: Comment): string =>
  pick(tc, ["since", "example", "missing", ...c.tags.map((t) => t.title)]);

test("hasTag, getTags and getTag agree on whether a comment has a tag", () => {
  hegel.test((tc) => {
    const c = comment(tc);
    const t = title(tc, c);
    const tags = getTags(t)(c);
    expect([hasTag(t)(c), O.isSome(getTag(t)(c))]).toEqual([
      tags.length > 0,
      tags.length > 0,
    ]);
  });
});

test("getTag gives the value of the first tag with the title", () => {
  hegel.test((tc) => {
    const c = comment(tc);
    const t = title(tc, c);
    expect(getTag(t)(c)).toEqual(
      pipe(
        O.fromNullable(c.tags.find((tag) => tag.title === t)),
        O.map((tag) => tag.description),
      ),
    );
  });
});

test("getTagValues gives the value of every tag with the title, in order", () => {
  hegel.test((tc) => {
    const c = comment(tc);
    const t = title(tc, c);
    expect(getTagValues(t)(c)).toEqual(
      c.tags.flatMap((tag) =>
        tag.title === t && O.isSome(tag.description)
          ? [tag.description.value]
          : [],
      ),
    );
  });
});
