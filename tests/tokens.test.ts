import { describe, expect, test } from "vitest";
import { tokens } from "../src/tokens.ts";

const kinds = (source: string) => tokens(source).map((t) => [t.kind, t.text]);

describe("tokenize", () => {
  test("splits a signature into tokens", () => {
    expect(kinds("const a: Array<string> = []")).toEqual([
      ["keyword", "const"],
      ["whitespace", " "],
      ["identifier", "a"],
      ["punctuation", ":"],
      ["whitespace", " "],
      ["identifier", "Array"],
      ["punctuation", "<"],
      ["keyword", "string"],
      ["punctuation", ">"],
      ["whitespace", " "],
      ["punctuation", "="],
      ["whitespace", " "],
      ["punctuation", "["],
      ["punctuation", "]"],
    ]);
  });

  test("never merges angle brackets", () => {
    expect(tokens("A<B<C>>").filter((t) => t.text === ">").length).toBe(2);
  });

  test("reads strings, templates, comments, numbers and regular expressions", () => {
    expect(kinds("'a\\'b' `x${y}` // c\n/* d */ 1_000n, /re/g")).toEqual([
      ["string", "'a\\'b'"],
      ["whitespace", " "],
      ["template", "`x${y}`"],
      ["whitespace", " "],
      ["comment", "// c"],
      ["newline", "\n"],
      ["comment", "/* d */"],
      ["whitespace", " "],
      ["number", "1_000n"],
      ["punctuation", ","],
      ["whitespace", " "],
      ["regexp", "/re/g"],
    ]);
  });

  test("a slash whose regular expression has no end is punctuation, and a later slash can still start one", () => {
    // The first scan fails inside the class that `[` opens; the scan from the
    // second `/` starts outside any class and finds `/x/`.
    expect(kinds("(/[ /x/")).toEqual([
      ["punctuation", "("],
      ["punctuation", "/"],
      ["punctuation", "["],
      ["whitespace", " "],
      ["regexp", "/x/"],
    ]);
    expect(kinds("(/[\n/x/")).toEqual([
      ["punctuation", "("],
      ["punctuation", "/"],
      ["punctuation", "["],
      ["newline", "\n"],
      ["regexp", "/x/"],
    ]);
  });

  test("a slash after a value is division", () => {
    expect(kinds("a / b").map(([kind]) => kind)).toEqual([
      "identifier",
      "whitespace",
      "punctuation",
      "whitespace",
      "identifier",
    ]);
  });
});
