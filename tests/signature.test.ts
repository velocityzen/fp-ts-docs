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

  test("respects the print width", () => {
    const narrow = formatSignature({ printWidth: 40, singleQuote: true });
    for (const line of narrow(
      "export declare const map: <A, B>(f: (a: A) => B) => (fa: Option<A>) => Option<B>",
    ).split("\n")) {
      expect(line.length).toBeLessThanOrEqual(40);
    }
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
        "): {",
        "  [K in A as A]: A",
        "} extends A ? infer A : 'say \"hi\"'",
      ].join("\n"),
    );
    expect(narrow(once)).toBe(once);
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
