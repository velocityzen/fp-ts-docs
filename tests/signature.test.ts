import { describe, expect, test } from "vitest";
import { formatSignature, requote } from "../src/signature.ts";

const format = formatSignature({ printWidth: 120, singleQuote: true });

describe("formatSignature", () => {
  test("leaves a signature that fits alone, minus its semicolon", () => {
    expect(format("export declare const some: <A>(a: A) => Option<A>;")).toBe(
      "export declare const some: <A>(a: A) => Option<A>",
    );
  });

  test("breaks the first parameter list of a curried signature, as Prettier does", () => {
    expect(
      format(
        "export declare const apTask: <A>(fa: AsyncIterable<A>) => <B>(fab: AsyncIterable<(a: A) => T.Task<B>>) => AsyncIterable<B>",
      ),
    ).toBe(
      [
        "export declare const apTask: <A>(",
        "  fa: AsyncIterable<A>",
        ") => <B>(fab: AsyncIterable<(a: A) => T.Task<B>>) => AsyncIterable<B>",
      ].join("\n"),
    );
  });

  test("breaks later groups only when the rest still does not fit", () => {
    expect(
      format(
        "export declare const apS: <N, A, E, B>(name: Exclude<N, keyof A>, fb: AsyncIterableEither<E, B>) => (fa: AsyncIterableEither<E, A>) => AsyncIterableEither<E, { readonly [K in N | keyof A]: K extends keyof A ? A[K] : B }>",
      ),
    ).toBe(
      [
        "export declare const apS: <N, A, E, B>(",
        "  name: Exclude<N, keyof A>,",
        "  fb: AsyncIterableEither<E, B>",
        ") => (",
        "  fa: AsyncIterableEither<E, A>",
        ") => AsyncIterableEither<E, { readonly [K in N | keyof A]: K extends keyof A ? A[K] : B }>",
      ].join("\n"),
    );
  });

  test("keeps a written-out object type expanded, without semicolons", () => {
    expect(
      format(
        'export interface Some<A> {\n  readonly _tag: "Some";\n  readonly value: A;\n}',
      ),
    ).toBe(
      "export interface Some<A> {\n  readonly _tag: 'Some'\n  readonly value: A\n}",
    );
  });

  test("breaks a long union after `=`", () => {
    const members = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"].map(
      (m) => `${m}WithAVeryLongName<A>`,
    );
    expect(format(`export type Greek<A> = ${members.join(" | ")}`)).toBe(
      ["export type Greek<A> =", ...members.map((m) => `  | ${m}`)].join("\n"),
    );
  });

  test("a union with a member written over several lines breaks, and stays broken", () => {
    const once = format(
      "export type A = (() => B) | {\n  readonly aVeryLongPropertyNameIndeed: string\n}",
    );
    expect(once).toBe(
      [
        "export type A =",
        "  | (() => B)",
        "  | {",
        "      readonly aVeryLongPropertyNameIndeed: string",
        "    }",
      ].join("\n"),
    );
    expect(format(once)).toBe(once);
  });

  test("breaks a long union after a declaration's or a property's colon", () => {
    const narrow = formatSignature({ printWidth: 60, singleQuote: true });
    expect(
      narrow(
        "export declare const map: [{ aVeryLongPropertyName: A }] | (() => string) | B",
      ),
    ).toBe(
      [
        "export declare const map:",
        "  | [{ aVeryLongPropertyName: A }]",
        "  | (() => string)",
        "  | B",
      ].join("\n"),
    );
    expect(
      narrow(
        'export interface I {\n  readonly status: "pending" | "running" | "finished" | "failed" | "cancelled";\n}',
      ),
    ).toBe(
      [
        "export interface I {",
        "  readonly status:",
        "    | 'pending'",
        "    | 'running'",
        "    | 'finished'",
        "    | 'failed'",
        "    | 'cancelled'",
        "}",
      ].join("\n"),
    );
  });

  test("a function's return type is not split as a union", () => {
    const narrow = formatSignature({ printWidth: 60, singleQuote: true });
    expect(
      narrow(
        "export declare function f(a: A): AVeryLongReturnTypeName | AnotherVeryLongReturnType",
      ),
    ).toBe(
      [
        "export declare function f(",
        "  a: A",
        "): AVeryLongReturnTypeName | AnotherVeryLongReturnType",
      ].join("\n"),
    );
  });

  test("prints a signature too large or deep to lay out as written, without overflowing the stack", () => {
    const deep = `export type Deep = ${"Array<".repeat(100)}A${">".repeat(100)};`;
    expect(format(deep)).toBe(deep.slice(0, -1));
    const long = `export declare const f: ${"(a: A) => ".repeat(2000)}B`;
    expect(format(long)).toBe(long);
    const tests = `export type Tests = ${"A extends B ? C : ".repeat(501)}D`;
    expect(format(tests)).toBe(tests);
  });

  test("an empty body written over several lines is not expanded", () => {
    const narrow = formatSignature({ printWidth: 40, singleQuote: true });
    expect(narrow("export interface A extends A<A>, A {\n\n}")).toBe(
      "export interface A extends A<A>, A {}",
    );
  });

  test("drops parentheses around a returned function type", () => {
    expect(format("export declare const f: <A>(a: A) => ((b: A) => A)")).toBe(
      "export declare const f: <A>(a: A) => (b: A) => A",
    );
  });

  test("keeps parentheses that change the meaning", () => {
    expect(format("export declare const f: ((a: A) => B)[]")).toBe(
      "export declare const f: ((a: A) => B)[]",
    );
  });

  test("keeps the layout of a signature with comments", () => {
    const signature =
      "export interface A {\n  // the name\n  readonly name: string;\n}";
    expect(format(signature)).toBe(
      "export interface A {\n  // the name\n  readonly name: string\n}",
    );
  });

  test("keeps a semicolon that more code follows on its line, after a comment", () => {
    expect(format("export type A = { a: string; /* note */ b: number }")).toBe(
      "export type A = { a: string; /* note */ b: number }",
    );
    expect(
      format(
        "export interface A {\n  a: string; // note\n  b: number; /* note */\n}",
      ),
    ).toBe(
      "export interface A {\n  a: string // note\n  b: number /* note */\n}",
    );
  });

  test("gives LF line ends without blanks before them, for CRLF line ends too", () => {
    expect(
      format("export interface A {\r\n  /** doc */  \r\n  a: string;\r\n}"),
    ).toBe("export interface A {\n  /** doc */\n  a: string\n}");
  });

  test("a sole destructuring pattern hugs its `(` and keeps its commas, one after the last item too", () => {
    const narrow = formatSignature({ printWidth: 40, singleQuote: true });
    expect(
      narrow(
        "export declare const g: ({ aaaaaaaaaa, bbbbbbbbbbbb, cccccccccc }: Opts) => void",
      ),
    ).toBe(
      [
        "export declare const g: ({",
        "  aaaaaaaaaa,",
        "  bbbbbbbbbbbb,",
        "  cccccccccc,",
        "}: Opts) => void",
      ].join("\n"),
    );
    expect(
      narrow(
        "export declare const g: ({ aaaaaaaaaa: { bbbbbbbbbbbb, cccccccccc }, d }: Opts) => void",
      ),
    ).toBe(
      [
        "export declare const g: ({",
        "  aaaaaaaaaa: {",
        "    bbbbbbbbbbbb,",
        "    cccccccccc,",
        "  },",
        "  d,",
        "}: Opts) => void",
      ].join("\n"),
    );
  });

  test("keeps the commas of a pattern without a type, and of an object literal", () => {
    expect(
      formatSignature({ printWidth: 30, singleQuote: true })(
        "static m({ aaaaaaaaaa, bbbbbbbbbbbb }): void",
      ),
    ).toBe("static m({\n  aaaaaaaaaa,\n  bbbbbbbbbbbb,\n}): void");
    expect(
      formatSignature({ printWidth: 40, singleQuote: true })(
        "export declare function f(options = { aaaaaaaaaa: 1, bbbbbbbbbbbb: 2 }): void",
      ),
    ).toBe(
      [
        "export declare function f(",
        "  options = {",
        "    aaaaaaaaaa: 1,",
        "    bbbbbbbbbbbb: 2,",
        "  }",
        "): void",
      ].join("\n"),
    );
  });

  test("keeps the holes of an array pattern", () => {
    expect(
      format("export declare const g: ([, a, , b, ,]: Opts) => void"),
    ).toBe("export declare const g: ([, a, , b, ,]: Opts) => void");
    expect(
      formatSignature({ printWidth: 40, singleQuote: true })(
        "export declare const g: ([, aaaaaaaaaa, , bbbbbbbbbbbb, ,]: Opts) => void",
      ),
    ).toBe(
      [
        "export declare const g: ([",
        "  ,",
        "  aaaaaaaaaa,",
        "  ,",
        "  bbbbbbbbbbbb,",
        "  ,",
        "]: Opts) => void",
      ].join("\n"),
    );
  });

  test("keeps the commas of an enum body, one after the last member too", () => {
    expect(format("export declare enum E {\n  A = 1,\n  B = 2\n}")).toBe(
      "export declare enum E {\n  A = 1,\n  B = 2,\n}",
    );
  });

  test("an object type that breaks loses its separators, commas too", () => {
    const narrow = formatSignature({ printWidth: 40, singleQuote: true });
    expect(
      narrow(
        "export declare const f: (o: { aaaaaaaaaa: string, bbbbbbbbbbbb: number }) => void",
      ),
    ).toBe(
      [
        "export declare const f: (o: {",
        "  aaaaaaaaaa: string",
        "  bbbbbbbbbbbb: number",
        "}) => void",
      ].join("\n"),
    );
    // Prettier 2 also drops the parentheses, which the formatter keeps.
    expect(
      narrow(
        "export type A<B> = B extends string ? ({ aaaaaaaaaa: string, bbbbbbbbbbbb: number }) : B",
      ),
    ).toBe(
      [
        "export type A<B> = B extends string",
        "  ? ({",
        "      aaaaaaaaaa: string",
        "      bbbbbbbbbbbb: number",
        "    })",
        "  : B",
      ].join("\n"),
    );
  });

  test("respects the print width", () => {
    const narrow = formatSignature({ printWidth: 40, singleQuote: true });
    for (const line of narrow(
      "export declare const map: <A, B>(f: (a: A) => B) => (fa: Option<A>) => Option<B>",
    ).split("\n")) {
      expect(line.length).toBeLessThanOrEqual(40);
    }
  });

  test("a lone object type argument hugs its `<`, as in Prettier, even when the line stays too long", () => {
    // The name alone is wider than the line, so breaking `<` cannot help.
    const narrow = formatSignature({ printWidth: 80, singleQuote: true });
    expect(
      narrow(
        "export declare const A: an_identifier_that_is_much_longer_than_any_reasonable_name_would_ever_be<{ [K in A]: A }>",
      ),
    ).toBe(
      [
        "export declare const A: an_identifier_that_is_much_longer_than_any_reasonable_name_would_ever_be<{",
        "  [K in A]: A",
        "}>",
      ].join("\n"),
    );
  });

  test("only the line before a bracket leaves room for it, so a group broken earlier settles", () => {
    // The line inside `<` is 52 wide: it fits at 53, though the `(` and the
    // `{` after `>` would not fit on it.
    const narrow = formatSignature({ printWidth: 53, singleQuote: false });
    const once = narrow(
      'static A<const A extends { readonly [K in A as A]: string }>(A0?: A): { [K in A as A]: A } extends A ? infer A : "say \\"hi\\""',
    );
    expect(once).toBe(
      [
        "static A<",
        "  const A extends { readonly [K in A as A]: string }",
        ">(",
        "  A0?: A",
        "): { [K in A as A]: A } extends A",
        "  ? infer A",
        "  : 'say \"hi\"'",
      ].join("\n"),
    );
    expect(narrow(once)).toBe(once);
  });
});

/** The formatter at a print width, with single quotes. */
const at = (printWidth: number) =>
  formatSignature({ printWidth, singleQuote: true });

describe("formatSignature lays out as Prettier 2", () => {
  test("a lone tuple type argument and a tuple of one object do not hug their brackets", () => {
    expect(
      at(60)(
        "export declare const pair: Readonly<[AVeryLongTypeName, AnotherVeryLongTypeName, YetAnotherVeryLongTypeName]>",
      ),
    ).toBe(
      [
        "export declare const pair: Readonly<",
        "  [",
        "    AVeryLongTypeName,",
        "    AnotherVeryLongTypeName,",
        "    YetAnotherVeryLongTypeName",
        "  ]",
        ">",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export declare const one: Array<[{ readonly aaaaaaaaaa: string; readonly bbbbbbbbbbbb: number }]>",
      ),
    ).toBe(
      [
        "export declare const one: Array<",
        "  [",
        "    {",
        "      readonly aaaaaaaaaa: string",
        "      readonly bbbbbbbbbbbb: number",
        "    }",
        "  ]",
        ">",
      ].join("\n"),
    );
  });

  test("a lone simple type argument stays on its line, even past the print width", () => {
    const signature =
      "export declare const aVeryLongConstantName: Option<AVeryLongTypeNameThatGoesOnAndOn>";
    expect(at(40)(signature)).toBe(signature);
  });

  test("a union of an object type and `null` hugs its `<`", () => {
    expect(
      at(60)(
        "export declare const value: Option<{ readonly aaaaaaaaaa: string; readonly bbbbbbbbbbbb: number } | null>",
      ),
    ).toBe(
      [
        "export declare const value: Option<{",
        "  readonly aaaaaaaaaa: string",
        "  readonly bbbbbbbbbbbb: number",
        "} | null>",
      ].join("\n"),
    );
  });

  test("a sole parameter stays on its line before an object return type, so a second pass agrees", () => {
    const once = at(80)(
      "export declare function omega(a: string): { readonly a: ALongTypeNameThatForcesBreaks<(_private: unknown) => A, symbol> }",
    );
    expect(once).toBe(
      [
        "export declare function omega(a: string): {",
        "  readonly a: ALongTypeNameThatForcesBreaks<(_private: unknown) => A, symbol>",
        "}",
      ].join("\n"),
    );
    expect(at(80)(once)).toBe(once);
  });

  test("keeps the blanks at a line end in a template literal, which are part of its value", () => {
    const signature = "export declare const t: `a  \nb`";
    expect(format(signature)).toBe(signature);
  });

  test("removes the blanks at the end of a string without a closing quote", () => {
    expect(format("export declare const a: 'abc  \n<")).toBe(
      "export declare const a: 'abc\n<",
    );
  });

  test("always breaks a non-empty interface, class, namespace or enum body", () => {
    expect(format("export interface A { a: string }")).toBe(
      "export interface A {\n  a: string\n}",
    );
    expect(format("export declare class B { b: string }")).toBe(
      "export declare class B {\n  b: string\n}",
    );
    expect(format("export declare namespace C { const c: string }")).toBe(
      "export declare namespace C {\n  const c: string\n}",
    );
    expect(format("export declare enum D { E = 1 }")).toBe(
      "export declare enum D {\n  E = 1,\n}",
    );
  });

  test("drops the quotes of a property name that is an identifier, but not of a method name", () => {
    expect(
      format(
        "export declare const o: { 'a': A; 'b-c': B; readonly 'd'?: D; 'm'(): void }",
      ),
    ).toBe(
      "export declare const o: { a: A; 'b-c': B; readonly d?: D; 'm'(): void }",
    );
  });

  test("keeps the quotes of a name that is not an ES5 identifier, such as one with a letter outside the Basic Multilingual Plane", () => {
    expect(
      format(
        "export declare const o: { '\u{1d518}nicode': A; 'ñandú': B; '1': C }",
      ),
    ).toBe(
      "export declare const o: { '\u{1d518}nicode': A; ñandú: B; '1': C }",
    );
  });

  test("puts the members of a union on lines of their own in type arguments that do not fit, and in broken parentheses", () => {
    expect(
      at(60)(
        "export declare const u: Either<AVeryLongTypeName | AnotherVeryLongTypeName | YetAnotherVeryLongTypeName, B>",
      ),
    ).toBe(
      [
        "export declare const u: Either<",
        "  | AVeryLongTypeName",
        "  | AnotherVeryLongTypeName",
        "  | YetAnotherVeryLongTypeName,",
        "  B",
        ">",
      ].join("\n"),
    );
    // `A | A` fits on its line, but the parentheses break with their union.
    expect(at(34)("export declare const map: (A | A)[]")).toBe(
      ["export declare const map: (", "  | A", "  | A", ")[]"].join("\n"),
    );
  });

  test("prints numbers in lower case, without a `+`, extra zeros or a trailing dot", () => {
    expect(
      format(
        "export declare const n: 0XFF | 1.50 | 1E+5 | .5 | 5. | 0B11 | 10n | 0.0e-05 | .5E10 | 1_000.000 | 5.e3",
      ),
    ).toBe(
      "export declare const n: 0xff | 1.5 | 1e5 | 0.5 | 5 | 0b11 | 10n | 0.0e-5 | 0.5e10 | 1_000.0 | 5e3",
    );
  });

  test("keeps a number that follows a word as written, so that it does not grow on each pass", () => {
    // `a1` and `.5e3`: not valid code. As `0.5e3`, the number would join the word.
    const signature = "export declare const a: a1.5e3";
    expect(format(signature)).toBe(signature);
  });

  test("a forced break at the end of a curried type stays there", () => {
    // Each parameter list asks whether what follows it holds the break.
    expect(
      at(80)(
        "export declare const f: (a: A, b: B) => (b: B) => (c: C) => (d: D) => {\n  a: A\n}",
      ),
    ).toBe(
      [
        "export declare const f: (",
        "  a: A,",
        "  b: B",
        ") => (b: B) => (c: C) => (d: D) => {",
        "  a: A",
        "}",
      ].join("\n"),
    );
  });

  test("parentheses around a union with only null or void beside one type do not break", () => {
    // The layout of Prettier 2.8.7.
    const narrow = at(24);
    expect(narrow("export type T = (AVeryLongTypeName | void)[]")).toBe(
      "export type T =\n  (AVeryLongTypeName | void)[]",
    );
    expect(narrow("export type T = (AVeryLongTypeName | string)[]")).toBe(
      "export type T = (\n  | AVeryLongTypeName\n  | string\n)[]",
    );
  });

  test("an indexed access breaks only inside its brackets", () => {
    expect(
      at(60)(
        "export declare const i: Lookup[Pick<AVeryLongTypeName, AnotherVeryLongTypeName | YetAnotherVeryLongTypeName>]",
      ),
    ).toBe(
      [
        "export declare const i: Lookup[Pick<",
        "  AVeryLongTypeName,",
        "  AnotherVeryLongTypeName | YetAnotherVeryLongTypeName",
        ">]",
      ].join("\n"),
    );
    // In a tuple, too: the `[{` of an indexed access on a mapped type hugs.
    expect(
      at(25)("export declare const A: A<[{ [K in A]: A }[{ A0(): A }]]>"),
    ).toBe(
      [
        "export declare const A: A<",
        "  [",
        "    { [K in A]: A }[{",
        "      A0(): A",
        "    }]",
        "  ]",
        ">",
      ].join("\n"),
    );
  });

  test("breaks the parameters of a call signature on their own", () => {
    expect(
      at(50)(
        "export interface F { (aaaaaaaaaaaaaaa: string, bbbbbbbbbbbbbbbbbb: number): Promise<void> }",
      ),
    ).toBe(
      [
        "export interface F {",
        "  (",
        "    aaaaaaaaaaaaaaa: string,",
        "    bbbbbbbbbbbbbbbbbb: number",
        "  ): Promise<void>",
        "}",
      ].join("\n"),
    );
  });

  test("the type parameters of a declaration break when `<A>(` and a hugged parameter's start do not fit, and the rest is laid out again", () => {
    expect(
      at(80)(
        "export declare function ALongTypeNameThatForcesBreaks<A>(ALongTypeNameThatForcesBreakss0?: { a: string; b: number }): void",
      ),
    ).toBe(
      [
        "export declare function ALongTypeNameThatForcesBreaks<",
        "  A",
        ">(ALongTypeNameThatForcesBreakss0?: { a: string; b: number }): void",
      ].join("\n"),
    );
  });

  test("in a function type, a hugged parameter breaks with the type parameters", () => {
    expect(
      at(80)(
        "export declare const ALongTypeNameThatForcesBreaks: <A>(ALongTypeNameThatForcesBreaks0?: { a: string; b: number }) => void",
      ),
    ).toBe(
      [
        "export declare const ALongTypeNameThatForcesBreaks: <",
        "  A",
        ">(ALongTypeNameThatForcesBreaks0?: {",
        "  a: string",
        "  b: number",
        "}) => void",
      ].join("\n"),
    );
  });

  test("always breaks a pattern that holds a pattern, unless it is the only parameter", () => {
    expect(
      format("export declare function f(x: number, { a: { b } }: O): void"),
    ).toBe(
      [
        "export declare function f(",
        "  x: number,",
        "  {",
        "    a: { b },",
        "  }: O",
        "): void",
      ].join("\n"),
    );
    const sole = "export declare function f({ a: { b } }: O): void";
    expect(format(sole)).toBe(sole);
  });

  test("a hugged parameter joins an object type or a pattern written over several lines", () => {
    expect(
      format("export declare const f: (o: {\n  a: string\n}) => void"),
    ).toBe("export declare const f: (o: { a: string }) => void");
    expect(format("export declare const f: ({\n  a,\n  b\n}: O) => void")).toBe(
      "export declare const f: ({ a, b }: O) => void",
    );
  });

  test("keeps a mapped type written over several lines broken", () => {
    expect(
      format("export type M = { [K in keyof A]: Foo<\n  A,\n  B\n> }"),
    ).toBe("export type M = {\n  [K in keyof A]: Foo<A, B>\n}");
  });

  test("the key of a mapped type is not a union: only the types after `in` and `as` break", () => {
    // The nightly property tests found these: the conditional type took in
    // `K in`, and its union broke into `| K in A`, which does not parse.
    expect(
      at(20)(
        "export declare const A: { [K in A | A as A extends A ? infer A : A]: A }",
      ),
    ).toBe(
      [
        "export declare const A: {",
        "  [K in A | A as A extends A",
        "    ? infer A",
        "    : A]: A",
        "}",
      ].join("\n"),
    );
    expect(
      at(20)("export declare const A: { [K in A | A extends A ? B : C]: A }"),
    ).toBe(
      [
        "export declare const A: {",
        "  [K in",
        "    | A",
        "    | A extends A",
        "    ? B",
        "    : C]: A",
        "}",
      ].join("\n"),
    );
  });

  test("parentheses around a type other than a union never break", () => {
    expect(
      at(80)(
        "export type M = (<A>(aaaaaaaaaaaaaaaaaaaaaa: A, bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb: B, ccccccccccccccccccccc: C) => B)[]",
      ),
    ).toBe(
      [
        "export type M = (<A>(",
        "  aaaaaaaaaaaaaaaaaaaaaa: A,",
        "  bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb: B,",
        "  ccccccccccccccccccccc: C",
        ") => B)[]",
      ].join("\n"),
    );
  });

  test("always breaks an array literal of literals, and a spread in a literal takes a trailing comma", () => {
    expect(
      format(
        "export declare function f(x?: number, c = [{a: 1, b: 2}, {a: 3, b: 4}]): void",
      ),
    ).toBe(
      [
        "export declare function f(",
        "  x?: number,",
        "  c = [",
        "    { a: 1, b: 2 },",
        "    { a: 3, b: 4 },",
        "  ]",
        "): void",
      ].join("\n"),
    );
    expect(
      at(80)(
        "export declare function f(x?: number, c = { ...a, ...b, ...ccccccccccccccccccccccccccccccc, ...ddddddddddddddddddddddddddddddddddddd }): void",
      ),
    ).toBe(
      [
        "export declare function f(",
        "  x?: number,",
        "  c = {",
        "    ...a,",
        "    ...b,",
        "    ...ccccccccccccccccccccccccccccccc,",
        "    ...ddddddddddddddddddddddddddddddddddddd,",
        "  }",
        "): void",
      ].join("\n"),
    );
  });

  test("the computed name of a pattern's property never breaks", () => {
    expect(
      at(60)(
        "export declare function f(x: number, { [aaaaaaaaaaaaaaaa]: bbbbbbbbbbbbbbbbbbbb, cccccccccccccccccc }: O): void",
      ),
    ).toBe(
      [
        "export declare function f(",
        "  x: number,",
        "  {",
        "    [aaaaaaaaaaaaaaaa]: bbbbbbbbbbbbbbbbbbbb,",
        "    cccccccccccccccccc,",
        "  }: O",
        "): void",
      ].join("\n"),
    );
  });
});

describe("formatSignature lays out heritage, conditional types, type aliases and intersections as Prettier 2", () => {
  test("a conditional type that does not fit puts each branch on a line of its own, and a chain stays at one level", () => {
    expect(
      at(80)(
        "export type TypeName<T> = T extends string ? 'string' : T extends number ? 'number' : T extends boolean ? 'boolean' : 'object'",
      ),
    ).toBe(
      [
        "export type TypeName<T> = T extends string",
        "  ? 'string'",
        "  : T extends number",
        "  ? 'number'",
        "  : T extends boolean",
        "  ? 'boolean'",
        "  : 'object'",
      ].join("\n"),
    );
    expect(
      at(80)(
        "export interface Options {\n  readonly kind: Kind extends Readonly<Record<string, unknown>> ? keyof Kind : never\n}",
      ),
    ).toBe(
      [
        "export interface Options {",
        "  readonly kind: Kind extends Readonly<Record<string, unknown>>",
        "    ? keyof Kind",
        "    : never",
        "}",
      ].join("\n"),
    );
  });

  test("a conditional type in a true branch breaks with the chain, two spaces further in, without its parentheses", () => {
    expect(
      at(60)(
        "export type Flatten<A, B> = A extends ReadonlyArray<infer C> ? (C extends ReadonlyArray<infer D> ? D : C) : B",
      ),
    ).toBe(
      [
        "export type Flatten<A, B> = A extends ReadonlyArray<infer C>",
        "  ? C extends ReadonlyArray<infer D>",
        "    ? D",
        "    : C",
        "  : B",
      ].join("\n"),
    );
  });

  test("a union in a branch that does not fit puts each member on a line of its own", () => {
    expect(
      at(60)(
        "export type Value<A> = A extends Base ? string | number | boolean | bigint | ReadonlyArray<A> | undefined : never",
      ),
    ).toBe(
      [
        "export type Value<A> = A extends Base",
        "  ?",
        "      | string",
        "      | number",
        "      | boolean",
        "      | bigint",
        "      | ReadonlyArray<A>",
        "      | undefined",
        "  : never",
      ].join("\n"),
    );
  });

  test("parentheses around a conditional type in the test of another break apart from it", () => {
    expect(
      at(60)(
        "export type Inner<A, B, C> = (A extends B ? Option<A> : Either<B, C>) extends Option<infer D> ? D : never",
      ),
    ).toBe(
      [
        "export type Inner<A, B, C> = (",
        "  A extends B ? Option<A> : Either<B, C>",
        ") extends Option<infer D>",
        "  ? D",
        "  : never",
      ].join("\n"),
    );
  });

  test("a union that starts the test of a conditional type in a true branch puts each member on a line of its own", () => {
    expect(
      at(60)(
        "export type Pick<A> = A extends Base ? FirstAlternative | SecondAlternative | ThirdAlternative extends A ? A : never : never",
      ),
    ).toBe(
      [
        "export type Pick<A> = A extends Base",
        "  ?",
        "      | FirstAlternative",
        "      | SecondAlternative",
        "      | ThirdAlternative extends A",
        "    ? A",
        "    : never",
        "  : never",
      ].join("\n"),
    );
  });

  test("a union after `extends` that does not fit puts each member on a line of its own", () => {
    expect(
      at(60)(
        "export type IsPrimitive<A> = A extends string | number | boolean | bigint | symbol | null | undefined ? true : false",
      ),
    ).toBe(
      [
        "export type IsPrimitive<A> = A extends",
        "  | string",
        "  | number",
        "  | boolean",
        "  | bigint",
        "  | symbol",
        "  | null",
        "  | undefined",
        "  ? true",
        "  : false",
      ].join("\n"),
    );
  });

  test("a conditional type in parentheses after `keyof` keeps its `(` on the line of its test", () => {
    expect(
      at(60)(
        "export declare const keys: keyof (A extends Array<infer B> ? Record<string, B> : Record<string, A>)",
      ),
    ).toBe(
      [
        "export declare const keys: keyof (A extends Array<infer B>",
        "  ? Record<string, B>",
        "  : Record<string, A>)",
      ].join("\n"),
    );
  });

  test("a conditional type after the `=>` of a function type breaks at its `?` and `:`, and the parameters of a declaration break first", () => {
    expect(
      at(70)(
        "export declare const match: <A>() => A extends Array<infer B> ? Option<B> : Either<string, A>",
      ),
    ).toBe(
      [
        "export declare const match: <A>() => A extends Array<infer B>",
        "  ? Option<B>",
        "  : Either<string, A>",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export declare function match<A>(value: A): A extends ReadonlyArray<infer B> ? Option<B> : Either<string, A>",
      ),
    ).toBe(
      [
        "export declare function match<A>(",
        "  value: A",
        "): A extends ReadonlyArray<infer B>",
        "  ? Option<B>",
        "  : Either<string, A>",
      ].join("\n"),
    );
  });

  test("a lone parameter of a function type after `extends` stays on its line before an object return type", () => {
    expect(
      at(60)(
        "export type Returns<A> = A extends (value: unknown) => { readonly result: infer B; readonly error: infer C } ? B : C",
      ),
    ).toBe(
      [
        "export type Returns<A> = A extends (value: unknown) => {",
        "  readonly result: infer B",
        "  readonly error: infer C",
        "}",
        "  ? B",
        "  : C",
      ].join("\n"),
    );
  });

  test("an intersection that does not fit puts each member on a line of its own, with `&` at the line end", () => {
    expect(
      at(60)(
        "export declare const make: ReadonlyRecord<string, unknown> & Partial<Options> & Required<Defaults>",
      ),
    ).toBe(
      [
        "export declare const make: ReadonlyRecord<string, unknown> &",
        "  Partial<Options> &",
        "  Required<Defaults>",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export interface Props {\n  readonly style: ReadonlyRecord<string, unknown> & Partial<Options> & Required<Defaults>\n}",
      ),
    ).toBe(
      [
        "export interface Props {",
        "  readonly style: ReadonlyRecord<string, unknown> &",
        "    Partial<Options> &",
        "    Required<Defaults>",
        "}",
      ].join("\n"),
    );
  });

  test("an object type in an intersection joins its neighbors with ` & `", () => {
    expect(
      at(60)(
        "export type Model = Base & { readonly id: string; readonly name: string; readonly createdAt: Date } & Timestamps",
      ),
    ).toBe(
      [
        "export type Model = Base & {",
        "  readonly id: string",
        "  readonly name: string",
        "  readonly createdAt: Date",
        "} & Timestamps",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export type Model = { readonly id: string; readonly name: string } & Base & { readonly createdAt: Date }",
      ),
    ).toBe(
      [
        "export type Model = {",
        "  readonly id: string",
        "  readonly name: string",
        "} & Base & { readonly createdAt: Date }",
      ].join("\n"),
    );
  });

  test("an intersection in the check type of a conditional type breaks before its members", () => {
    expect(
      at(60)(
        "export type Check<A, B> = ReadonlyRecord<string, A> & Partial<B> & Required<A> extends Base ? A : B",
      ),
    ).toBe(
      [
        "export type Check<A, B> = ReadonlyRecord<string, A> &",
        "  Partial<B> &",
        "  Required<A> extends Base",
        "  ? A",
        "  : B",
      ].join("\n"),
    );
  });

  test("a type alias keeps its type parameters on the first line, and moves a right side that does not fit after its `=` to the next line", () => {
    expect(
      at(60)(
        "export type ReadonlyRecordOfOptions<K extends string> = keyof ReadonlyRecord<K, ReadonlyArray<Option<string>>>",
      ),
    ).toBe(
      [
        "export type ReadonlyRecordOfOptions<K extends string> =",
        "  keyof ReadonlyRecord<K, ReadonlyArray<Option<string>>>",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export type Indexed<A> = ReadonlyArray<A>[number]['value']['nested']['deeply']['very']['deeply']",
      ),
    ).toBe(
      [
        "export type Indexed<A> =",
        "  ReadonlyArray<A>[number]['value']['nested']['deeply']['very']['deeply']",
      ].join("\n"),
    );
  });

  test("a type alias breaks its type parameters only when `type A<B> =` does not fit, and a union that fits stays after `>`", () => {
    expect(
      at(60)(
        "export type AVeryLongTypeAliasName<FirstParameter, SecondParameter> = FirstParameter | SecondParameter",
      ),
    ).toBe(
      [
        "export type AVeryLongTypeAliasName<",
        "  FirstParameter,",
        "  SecondParameter",
        "> = FirstParameter | SecondParameter",
      ].join("\n"),
    );
  });

  test("a type alias with several type parameters, one with a constraint, keeps its right side after `=`", () => {
    expect(
      at(60)(
        "export type Kleisli<F extends URIS, A, B> = (a: A) => Kind<F, B> & Readonly<Record<string, unknown>>",
      ),
    ).toBe(
      [
        "export type Kleisli<F extends URIS, A, B> = (",
        "  a: A",
        ") => Kind<F, B> & Readonly<Record<string, unknown>>",
      ].join("\n"),
    );
  });

  test("an interface whose heritage does not fit puts `extends` on a line of its own, and each further type below it", () => {
    expect(
      at(60)(
        "export interface Monad<F> extends Applicative<F>, Chain<F>, Pointed<F>, Functor<F> {\n  readonly URI: F\n}",
      ),
    ).toBe(
      [
        "export interface Monad<F>",
        "  extends Applicative<F>,",
        "    Chain<F>,",
        "    Pointed<F>,",
        "    Functor<F> {",
        "  readonly URI: F",
        "}",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export interface MonadThrow extends Monad<URI>, MonadThrowable<URI>, Bifunctor<URI> {}",
      ),
    ).toBe(
      [
        "export interface MonadThrow",
        "  extends Monad<URI>,",
        "    MonadThrowable<URI>,",
        "    Bifunctor<URI> {}",
      ].join("\n"),
    );
  });

  test("an interface whose type parameters do not fit puts `extends` after its `>`", () => {
    expect(
      at(60)(
        "export interface Semigroupoid<FirstTypeParameter, SecondTypeParameter, ThirdTypeParameter> extends Category<FirstTypeParameter>, Pointed<SecondTypeParameter> {\n  readonly URI: F\n}",
      ),
    ).toBe(
      [
        "export interface Semigroupoid<",
        "  FirstTypeParameter,",
        "  SecondTypeParameter,",
        "  ThirdTypeParameter",
        "> extends Category<FirstTypeParameter>,",
        "    Pointed<SecondTypeParameter> {",
        "  readonly URI: F",
        "}",
      ].join("\n"),
    );
  });

  test("a class whose `implements` clause does not fit puts each clause on a line of its own, and a body with members starts on a line of its own", () => {
    expect(
      at(60)(
        "export declare class Store<A> implements Readable<ReadonlyArray<A>>, Writable<ReadonlyArray<A>> {\n  readonly state: A\n}",
      ),
    ).toBe(
      [
        "export declare class Store<A>",
        "  implements",
        "    Readable<ReadonlyArray<A>>,",
        "    Writable<ReadonlyArray<A>>",
        "{",
        "  readonly state: A",
        "}",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export declare class Store extends BaseStore<State> implements Readable<State>, Writable<State> {\n  readonly state: A\n}",
      ),
    ).toBe(
      [
        "export declare class Store",
        "  extends BaseStore<State>",
        "  implements Readable<State>, Writable<State>",
        "{",
        "  readonly state: A",
        "}",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export declare class Store implements Readable<State>, Writable<State>, Subscribable<State>, Disposable {\n  readonly state: A\n}",
      ),
    ).toBe(
      [
        "export declare class Store",
        "  implements",
        "    Readable<State>,",
        "    Writable<State>,",
        "    Subscribable<State>,",
        "    Disposable",
        "{",
        "  readonly state: A",
        "}",
      ].join("\n"),
    );
    expect(
      at(60)(
        "export declare class Store<A> implements Readable<ReadonlyArray<A>>, Writable<ReadonlyArray<A>> {}",
      ),
    ).toBe(
      [
        "export declare class Store<A>",
        "  implements",
        "    Readable<ReadonlyArray<A>>,",
        "    Writable<ReadonlyArray<A>> {}",
      ].join("\n"),
    );
  });

  test("a class whose type parameters do not fit indents them two spaces more, and puts each clause on a line of its own", () => {
    expect(
      at(60)(
        "export declare class Store<FirstTypeParameter, SecondTypeParameter> extends Base<FirstTypeParameter> implements Readable<SecondTypeParameter> {\n  readonly state: A\n}",
      ),
    ).toBe(
      [
        "export declare class Store<",
        "    FirstTypeParameter,",
        "    SecondTypeParameter",
        "  >",
        "  extends Base<FirstTypeParameter>",
        "  implements Readable<SecondTypeParameter>",
        "{",
        "  readonly state: A",
        "}",
      ].join("\n"),
    );
  });

  test("a class that only extends breaks the first type parameter or argument list that does not fit", () => {
    expect(
      at(60)(
        "export declare class Store<A> extends BaseStore<ReadonlyRecord<string, A>, ReadonlyArray<Option<A>>> {\n  readonly state: A\n}",
      ),
    ).toBe(
      [
        "export declare class Store<A> extends BaseStore<",
        "  ReadonlyRecord<string, A>,",
        "  ReadonlyArray<Option<A>>",
        "> {",
        "  readonly state: A",
        "}",
      ].join("\n"),
    );
  });
});

describe("requote", () => {
  test("prefers the configured quote unless it means more escapes", () => {
    expect(requote('"a"', true)).toBe("'a'");
    expect(requote("'a'", false)).toBe('"a"');
    expect(requote(`"it's"`, true)).toBe(`"it's"`);
    expect(requote(`'say \\"hi\\"'`, false)).toBe(`'say "hi"'`);
  });
});
