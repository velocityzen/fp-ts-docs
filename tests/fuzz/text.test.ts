import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { parseComment, unwrap } from "../../src/comment.ts";
import { addAssertImport, rewriteImports } from "../../src/examples.ts";
import { escapeHtml, highlight } from "../../src/highlight.ts";
import { markdownToHtml } from "../../src/markup.ts";
import { formatSignature, requote } from "../../src/signature.ts";
import { slugger } from "../../src/slug.ts";
import { tokens } from "../../src/tokens.ts";
import { stripImportTypes, ts } from "../../src/typescript.ts";
import { anyText, soup } from "../properties/support.ts";
import { time } from "../support.ts";

/** Longest input, in characters. Linear work on it takes well under a millisecond per kilobyte. */
const MAX_LENGTH = 20_000;
/** Time any processor may take on one input: far above linear, far below quadratic. */
const BUDGET_MS = 250;

/**
 * Text that stresses regular expressions and nested structures: one short
 * motif repeated thousands of times (`*a*a*a`, `[[[[`, `<a <a <a`) with a
 * little noise, or any text at all, lone surrogates and control characters
 * included.
 */
const adversarial = (tc: hegel.TestCase): string => {
  if (tc.draw(gs.booleans())) return anyText(tc, MAX_LENGTH);
  const motif = tc.draw(gs.booleans())
    ? soup(tc, 4)
    : tc.draw(gs.text({ minSize: 1, maxSize: 4 }));
  tc.assume(motif.length > 0);
  const times = tc.draw(
    gs.integers({
      minValue: 1,
      maxValue: Math.floor(MAX_LENGTH / motif.length),
    }),
  );
  return motif.repeat(times) + anyText(tc, 40);
};

/**
 * Runs `f` on adversarial input within the budget, steering Hegel toward
 * slower inputs. `make` draws the options of `f` before the clock starts.
 */
const fuzz = (
  name: string,
  make: (tc: hegel.TestCase) => (input: string) => unknown,
) => {
  test(`${name}: any input, in time`, () => {
    hegel.test((tc) => {
      const f = make(tc);
      const input = adversarial(tc);
      const elapsed = time(() => f(input));
      tc.note(`${JSON.stringify(input.slice(0, 40))}…`);
      // Time per character, so the search favors inputs that scale badly.
      tc.target(
        (elapsed * 1000) / Math.max(1, input.length),
        "microseconds per character",
      );
      tc.target(elapsed, "milliseconds");
      expect(
        elapsed,
        `${input.length} characters took ${elapsed.toFixed(1)} ms`,
      ).toBeLessThan(BUDGET_MS);
    });
  });
};

/** Five times the longest fuzz input: quadratic work takes seconds on it. */
const LONG = 5 * MAX_LENGTH;

/**
 * Checks that `f` ends within the budget on a fixed input. A busy machine can
 * hold up one run, so `f` has three tries. Quadratic work fails them all.
 */
const expectInTime = (name: string, f: (attempt: number) => unknown): void => {
  let best = Infinity;
  for (let n = 0; n < 3 && best >= BUDGET_MS; n += 1)
    best = Math.min(
      best,
      time(() => f(n)),
    );
  expect(best, `${name} took ${best.toFixed(1)} ms`).toBeLessThan(BUDGET_MS);
};

/** Any width that the configuration allows, and either quote style. */
const formatOptions = (tc: hegel.TestCase) => ({
  printWidth: tc.draw(gs.integers({ minValue: 40, maxValue: 200 })),
  singleQuote: tc.draw(gs.booleans()),
});

fuzz("tokenize", () => tokens);
fuzz("formatSignature", (tc) => formatSignature(formatOptions(tc)));
fuzz("highlight", () => (input) => highlight(input));
fuzz(
  "markdownToHtml",
  () => (input) => markdownToHtml(input, { code: escapeHtml }),
);

test("markdownToHtml: inputs that once took quadratic time, in time", () => {
  const fill = (motif: string, prefix = "") =>
    prefix +
    motif.repeat(Math.floor((MAX_LENGTH - prefix.length) / motif.length));
  for (const input of [
    fill("*a "),
    fill("a *b "),
    fill("["),
    fill("[`"),
    fill("!["),
    fill("[](<"),
    fill("[x]["),
    fill("[").slice(MAX_LENGTH / 2) + fill("[x](u)").slice(MAX_LENGTH / 2),
    fill("[", "# "),
    fill("<", "# "),
    fill("[a](", "# "),
  ]) {
    const elapsed = time(() => markdownToHtml(input, { code: escapeHtml }));
    expect(
      elapsed,
      `${JSON.stringify(input.slice(0, 12))}… took ${elapsed.toFixed(1)} ms`,
    ).toBeLessThan(BUDGET_MS);
  }
});

test("formatSignature: a chain of parameter lists, in time", () => {
  // Each list once doubled the time: 22 of them took seconds, 40 took days.
  // The formatter lays out up to 500 brackets, so 450 lists are close to its limit.
  const format = formatSignature({ printWidth: 80, singleQuote: false });
  for (const motif of ["(a: string) => ", "<A>(a: A) => ", "[a](b)=>", ":(b)"])
    for (const times of [22, 450])
      // A new name for each try: `formatSignature` keeps its results.
      expectInTime(`${motif} ${times} times`, (n) =>
        format(`export declare const f${n}: ${motif.repeat(times)}void`),
      );
});

test("markdownToHtml: a long line of backticks that do not close, in time", () => {
  // The backslash escapes one backtick of three, so two open a code span that
  // no later run of three closes.
  const input = "\\```".repeat(LONG / 4);
  expectInTime("backticks", () => markdownToHtml(input, { code: escapeHtml }));
});

test("markdownToHtml: a long line of tildes with a backtick, in time", () => {
  // This once took cubic time: 2,000 tildes took seconds, 20,000 half an hour.
  for (const input of ["~".repeat(2_000) + "`", "~".repeat(LONG) + "`"])
    expectInTime(`${input.length} characters`, () =>
      markdownToHtml(input, { code: escapeHtml }),
    );
});

test("tokenize: a long line of regular expressions that do not end, in time", () => {
  // Each `/` here can start a regular expression, and its `[` never closes.
  for (const motif of ["(/[", "=/[\\", "[\u{d800}1/0\u{1c5}"]) {
    const input = motif.repeat(Math.floor(LONG / motif.length));
    expectInTime(JSON.stringify(motif), () => tokens(input));
  }
});

test("parseComment: a long run of blanks before other text, in time", () => {
  for (const blank of [" ", "\t", "\r", "\n", "\u{a0}"]) {
    const blanks = blank.repeat(LONG);
    for (const input of [
      `/**${blanks}0*/`,
      `/** a${blanks}0*/`,
      `/** @a b${blanks}0*/`,
      `/** @example <caption>a</caption>b${blanks}0*/`,
    ])
      expectInTime(JSON.stringify(input.slice(0, 40)), () =>
        parseComment(input),
      );
  }
});
fuzz(
  "parseComment",
  () => (input) => parseComment(`/**${input.replace(/\*\//g, "* /")}*/`),
);
fuzz("parseComment, unwrapped", () => parseComment);
fuzz("unwrap", () => unwrap);
fuzz("requote", (tc) => {
  const singleQuote = tc.draw(gs.booleans());
  return (input) => requote(input, singleQuote);
});
fuzz("slug", () => (input) => slugger().slug(input));
/**
 * Runs `f`, which parses its input with TypeScript, on adversarial input. The
 * TypeScript parser takes quadratic time on some text, such as `a<a<a<`. The
 * type-check of each example parses the example again in any case. So the
 * budget applies to the work beyond the parse: `f` can take one and a half
 * times the time of one parse of the same text, and the budget on top.
 */
const fuzzParsed = (
  name: string,
  make: (tc: hegel.TestCase) => (input: string) => unknown,
) => {
  test(`${name}: any input, in time beyond the TypeScript parser`, () => {
    hegel.test((tc) => {
      const f = make(tc);
      const input = adversarial(tc);
      const parse = time(() => {
        try {
          ts.createSourceFile("x.ts", input, ts.ScriptTarget.Latest, true);
        } catch {
          // Too deep for the parser's stack: `f` returns the input unchanged.
        }
      });
      const elapsed = time(() => f(input));
      tc.note(
        `${JSON.stringify(input.slice(0, 40))}…: parse ${parse.toFixed(1)} ms, ${name} ${elapsed.toFixed(1)} ms`,
      );
      const beyond = elapsed - 1.5 * parse;
      tc.target(
        (beyond * 1000) / Math.max(1, input.length),
        "microseconds per character",
      );
      tc.target(beyond, "milliseconds");
      expect(
        beyond,
        `${input.length} characters took ${beyond.toFixed(1)} ms beyond the parser`,
      ).toBeLessThan(BUDGET_MS);
    });
  });
};

fuzzParsed("rewriteImports", (tc) =>
  rewriteImports(
    tc.draw(gs.sampledFrom(["fuzz", "fp-ts", "@scope/pkg", "a(b)|c"])),
    tc.draw(gs.sampledFrom(["../src", "./src", "/abs/src", "../$&/$1/src"])),
  ),
);
fuzzParsed("addAssertImport", () => addAssertImport);
fuzz("stripImportTypes", () => stripImportTypes);
