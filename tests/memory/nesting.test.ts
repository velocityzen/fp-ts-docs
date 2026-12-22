import { describe, expect, test } from "vitest";
import { decode, format, processors, run } from "./support.ts";

/** What opens a level, what is inside the last one, and what closes a level. */
type Shape = readonly [open: string, inside: string, close: string];

/** Syntax that nests, closed and not closed. */
const shapes: ReadonlyArray<Shape> = [
  // types
  ["(", "A", ")"],
  ["(", "A", ""],
  ["[", "A", "]"],
  ["{ a: ", "A", " }"],
  ["F<", "A", ">"],
  ["(a: A) => ", "A", ""],
  ["(a: A) => (", "A", ")"],
  ["A extends B ? ", "A", " : C"],
  ["A extends B ? C : ", "A", ""],
  // templates
  ["`${", "a", "}`"],
  ["`${", "", ""],
  ["`${{", "a", "}}`"],
  // statements and expressions
  ["if (a) {", "", "}"],
  ["a + ", "a", ""],
  // Markdown
  ["> ", "a", ""],
  ["- ", "a", ""],
  ["[", "a", "](u)"],
  ["**a ", "b", " a**"],
  ["*a _b ", "c", " b_ a*"],
  ["<b>", "a", "</b>"],
];

const nest = ([open, inside, close]: Shape, depth: number): string =>
  open.repeat(depth) + inside + close.repeat(depth);

/** Around the limits of the formatter and of the Markdown renderer, and far past them. */
const DEPTHS = [50, 64, 500, 20_000];

// The `memory` project gives Node a small heap. A function that calls itself
// for each level runs out of stack here, and one that keeps much for each
// level runs out of memory, which ends the test process.
describe.each([...processors, ["formatSignature", format] as const])(
  "%s",
  (_, f) => {
    test.each(shapes)("nested %j %j %j", (...shape) => {
      for (const depth of DEPTHS)
        expect(() => f(nest(shape, depth)), `${depth} levels`).not.toThrow();
    });
  },
);

test.each([
  ["[", "", "]"],
  ['{"exclude":', "1", "}"],
  ['{"exclude":[', "", "]}"],
] as const)("configuration: nested %j %j %j", (...shape) => {
  for (const depth of DEPTHS)
    expect(() => decode(nest(shape, depth)), `${depth} levels`).not.toThrow();
});

// TypeScript's own parser runs out of stack on a type about 1000 levels deep.
test.each([
  ["(", "1", ")"],
  ["Array<", "1", ">"],
  ["{ readonly a: ", "1", " }"],
  ["(a: 1) => ", "1", ""],
  ["1 extends 2 ? 3 : ", "1", ""],
  ["`${", "1", "}`"],
] as const)("a run: nested %j %j %j", async (...shape) => {
  const source = `/** @since 1.0.0 */\nexport type T = ${nest(shape, 200)};\n`;
  expect(await run(source)).toEqual(["T"]);
});
