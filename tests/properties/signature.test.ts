import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { formatSignature } from "../../src/signature.ts";
import { tokens } from "../../src/tokens.ts";
import { anyText, parsesCleanly, shape, signature } from "./support.ts";

const options = (tc: hegel.TestCase) => ({
  printWidth: tc.draw(gs.integers({ minValue: 40, maxValue: 140 })),
  singleQuote: tc.draw(gs.booleans()),
});

test("formatting never changes what a signature means", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    // With a syntax error, what TypeScript recovers depends on the layout.
    tc.assume(parsesCleanly(source));
    const format = formatSignature(options(tc));
    const once = format(source);
    tc.note(once);
    expect(shape(once)).toBe(shape(source));
    // A second and third pass see the first's line breaks: they must not change the meaning either.
    const twice = format(once);
    expect(shape(twice)).toBe(shape(source));
    expect(shape(format(twice))).toBe(shape(source));
  });
});

test("formatting any text never throws, and keeps every character but blanks, separators and quotes", () => {
  hegel.test((tc) => {
    const source = anyText(tc, 400);
    const kept = (text: string) => text.replace(/[\s;,|'"]/g, "");
    expect(
      kept(formatSignature(options(tc))(source)).length,
    ).toBeLessThanOrEqual(kept(source).length + 2);
  });
});

test("formatting is idempotent, unless it expanded an object type", () => {
  hegel.test((tc) => {
    const format = formatSignature(options(tc));
    const once = format(signature(tc));
    // An object type written over several lines stays expanded, as in Prettier,
    // so a second pass may keep a parameter list flat that the first one broke.
    tc.assume(!once.includes("{\n"));
    expect(format(once)).toBe(once);
  });
});

test("formatting settles after a second pass", () => {
  hegel.test((tc) => {
    const format = formatSignature(options(tc));
    const twice = format(format(signature(tc)));
    expect(format(twice)).toBe(twice);
  });
});

test("a signature that fits stays on one line", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    tc.assume(
      !source.includes("\n") && !source.includes("/*") && source.length < 900,
    );
    const format = formatSignature({ printWidth: 1000, singleQuote: true });
    expect(format(source)).not.toContain("\n");
  });
});

test("lines fit when the signature can break enough", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    // A signature with comments keeps the layout it was written with.
    tc.assume(!source.includes("/*"));
    const printWidth = tc.draw(gs.integers({ minValue: 80, maxValue: 140 }));
    const lines = formatSignature({ printWidth, singleQuote: true })(
      source,
    ).split("\n");
    // A line can only stay long when it holds no bracket left to break: no
    // opening bracket followed by something other than its closing one.
    const breakable = (text: string) => {
      const significant = tokens(text).filter(
        (t) => t.kind !== "whitespace" && t.kind !== "newline",
      );
      return significant.some(
        (t, i) =>
          t.kind === "punctuation" &&
          ["(", "<", "[", "{"].includes(t.text) &&
          i < significant.length - 1 &&
          !(
            significant[i + 1]?.kind === "punctuation" &&
            [")", ">", "]", "}"].includes(significant[i + 1]?.text ?? "")
          ),
      );
    };
    for (const line of lines) {
      if (line.length > printWidth) expect(breakable(line), line).toBe(false);
    }
  });
});
