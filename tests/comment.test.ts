import * as O from "fp-ts/lib/Option.js";
import { describe, expect, test } from "vitest";
import {
  getTag,
  getTagValues,
  hasTag,
  parseComment,
  printComment,
  unwrap,
} from "../src/comment.ts";

describe("unwrap", () => {
  test("removes the comment markers, the stars and one space, as doctrine does", () => {
    expect(unwrap("/**\n * a\n *   b\n *\n * c\n */")).toBe("\na\n  b\n\nc");
  });

  test("keeps a one-line comment's text", () => {
    expect(unwrap("/** @since 1.0.0 */")).toBe("@since 1.0.0");
  });
});

describe("parseComment", () => {
  const comment = parseComment(`/**
 * Maps a value.
 *
 * Second paragraph.
 *
 * @example
 * import { map } from 'lib'
 *
 * if (x) {
 *   map(f)
 * }
 *
 * @category mapping
 * @since 1.0.0
 * @deprecated
 * @param f - the function
 */`);

  test("reads the description up to the first tag", () => {
    expect(comment.description).toEqual(
      O.some("Maps a value.\n\nSecond paragraph."),
    );
  });

  test("keeps an example's code, with its indentation", () => {
    expect(getTagValues("example")(comment)).toEqual([
      "import { map } from 'lib'\n\nif (x) {\n  map(f)\n}",
    ]);
  });

  test("reads tag values, with or without one", () => {
    expect(getTag("since")(comment)).toEqual(O.some(O.some("1.0.0")));
    expect(getTag("category")(comment)).toEqual(O.some(O.some("mapping")));
    expect(getTag("deprecated")(comment)).toEqual(O.some(O.none));
    expect(getTag("internal")(comment)).toEqual(O.none);
    expect(hasTag("deprecated")(comment)).toBe(true);
  });

  test("drops the dash after a tag name, as doctrine does", () => {
    expect(getTagValues("param")(comment)).toEqual(["f - the function"]);
  });

  test("drops an example's caption", () => {
    expect(
      getTagValues("example")(
        parseComment("/**\n * @example <caption>A</caption>\n * code()\n */"),
      ),
    ).toEqual(["code()"]);
  });

  test("a comment without a description", () => {
    expect(parseComment("/** @since 1.0.0 */").description).toEqual(O.none);
  });
});

describe("printComment", () => {
  test("prints what parseComment reads back", () => {
    const text =
      "/**\n * Hello.\n *\n * @example\n * a()\n *\n * @since 1.0.0\n */";
    expect(printComment(parseComment(text))).toBe(text);
  });
});
