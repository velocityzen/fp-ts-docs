import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import {
  addAssertImport,
  examples,
  label,
  rewriteImports,
} from "../../src/examples.ts";
import * as M from "../../src/model.ts";
import { modules } from "./modules.ts";
import { count, pick, soup } from "./support.ts";

// -------------------------------------------------------------------------------------
// addAssertImport
// -------------------------------------------------------------------------------------

/** One statement of an example, and what it does with the name `assert`. */
interface Statement {
  readonly code: string;
  /** Declares `assert` at the top level of the example. */
  readonly binds: boolean;
  /** Reads the top-level `assert`, which the example does not declare itself. */
  readonly uses: boolean;
}

const binding = (code: string): Statement => ({
  code,
  binds: true,
  uses: false,
});
const use = (code: string): Statement => ({ code, binds: false, uses: true });
const other = (code: string): Statement => ({
  code,
  binds: false,
  uses: false,
});

const STATEMENTS: ReadonlyArray<Statement> = [
  binding('import assert from "node:assert"'),
  binding("import * as assert from 'node:assert'"),
  binding("import { strict as assert } from 'node:assert'"),
  binding("import assert, { equal } from 'node:assert'"),
  binding("import { assert } from 'chai'"),
  binding("import { expect, assert } from 'chai'"),
  binding("import assert = require('node:assert')"),
  binding("const assert = require('node:assert')"),
  binding("let assert = (c: boolean) => c"),
  binding("declare const assert: (c: unknown) => void"),
  binding("export const assert = (c: boolean) => c"),
  binding("const n = 1, assert = (c: boolean) => c"),
  binding("const { assert } = await import('chai')"),
  binding("const { ok: assert } = await import('node:assert')"),
  binding("const [assert] = [(c: boolean) => c]"),
  binding("function assert(c: unknown): asserts c {}"),
  binding("async function assert(c: unknown) {}"),
  binding("class assert { static ok(c: unknown) {} }"),
  binding("if (true) { var assert = require('node:assert') }"),
  binding("for (var assert of [(c: boolean) => c]) {}"),
  use("assert(1 === 1)"),
  use("assert.ok(true)"),
  use("assert.deepStrictEqual([1], [1])"),
  use("assert .equal(1, 1)"),
  use("assert\n  .equal(1, 1)"),
  use("if (true) assert(true)"),
  use("await Promise.resolve().then(() => assert(true))"),
  use("const check = assert"),
  use("[true].forEach(assert)"),
  use("const o = { assert }"),
  use("const { check = assert } = {}"),
  use("export { assert }"),
  other("const asserted = 1"),
  other("assertNever(x)"),
  other("myassert(1)"),
  other("x.assert(1)"),
  other("// assert(x)"),
  other("/* assert.ok(x) */"),
  other("const s = 'assert(x)'"),
  other("const o = { assert: 1 }"),
  other("const p = { assert(c: boolean) { return c } }"),
  other("class Checker { assert(c: boolean) {} }"),
  other("function f(assert: (c: boolean) => void) { assert(true) }"),
  other("const g = (assert: (c: boolean) => void) => assert(true)"),
  other("{ const assert = (c: boolean) => c; assert(true) }"),
  other("const { assert: check } = { assert: 1 }"),
  other("try { f() } catch (assert) { console.log(assert) }"),
  other("for (const assert of [1]) console.log(assert)"),
  other(
    "function h() { if (true) { var assert = (c: boolean) => c } assert(true) }",
  ),
  other("const k = function assert(c: boolean): void { if (!c) assert(true) }"),
  other("const n = 1"),
  other("import { pipe } from 'fp-ts/lib/function.js'"),
];

test("the import of assert is added exactly when the example reads assert without declaring it", () => {
  // Each statement alone first, as an explicit example, then random mixes of them.
  STATEMENTS.reduce(
    (property, statement) => property.example([statement]),
    new hegel.Hegel((tc) => {
      const statements = tc.draw(
        gs.arrays(gs.sampledFrom([...STATEMENTS]), { minSize: 1, maxSize: 6 }),
      );
      // A `;` starts each line, so that no statement continues the one before
      // it, as `[true]` after `assert(true)` would without semicolons.
      const code = statements.map((s) => s.code).join("\n;");
      const binds = statements.some((s) => s.binds);
      const uses = statements.some((s) => s.uses);
      expect(addAssertImport(code)).toBe(
        uses && !binds ? `${code}\nimport assert from "node:assert";` : code,
      );
    }),
  ).runSync();
});

test("adding the import of assert twice adds it once", () => {
  hegel.test((tc) => {
    const code = tc
      .draw(
        gs.arrays(gs.sampledFrom([...STATEMENTS]), { minSize: 1, maxSize: 6 }),
      )
      .map((s) => s.code)
      .join("\n;");
    const once = addAssertImport(code);
    expect(addAssertImport(once)).toBe(once);
  });
});

// -------------------------------------------------------------------------------------
// rewriteImports
// -------------------------------------------------------------------------------------

const PROJECT_NAMES = [
  "fp-ts",
  "my-lib",
  "@scope/pkg",
  "lodash.get",
  "a",
  "c++",
  "a(b)|c",
];

const TARGETS = [
  "../src",
  "./src",
  "/abs/project/src",
  "C:/work/src",
  "../src/",
  "../$&/$1/src",
];

/**
 * Any text that a string literal, a template literal and a comment can hold on
 * one line without escapes: no quotes, backslashes, line ends, `${` or `*\/`.
 */
const specifierText = (tc: hegel.TestCase): string =>
  soup(tc, 6)
    .replace(/['"`\\\n\r\u2028\u2029]/g, "")
    .replace(/\$(?=\{)|\*(?=\/)/g, "");

/** Specifiers of the package itself, of packages with similar names, and of other modules. */
const specifier = (tc: hegel.TestCase, name: string): string =>
  pick(tc, [
    `${name}/${specifierText(tc)}`,
    `${name}${specifierText(tc)}`,
    specifierText(tc),
    name,
    `${name}/Option`,
    `${name}/lib/Option.js`,
    `${name}/lib`,
    `${name}/lib/`,
    `${name}/es6/Option`,
    `${name}/dist/a/b.js`,
    `${name}/build`,
    `${name}/src/index.ts`,
    `${name}/libx/Option`,
    `${name}/lib-utils`,
    `${name}/lib/lib/x`,
    `${name}-extra`,
    `${name}.js`,
    `${name}x`,
    `other/${name}`,
    `@x/${name}`,
    `./${name}`,
    `../${name}/lib`,
    "node:fs",
  ]);

/** Where an import of the package must point after the rewrite. */
const expected = (name: string, target: string, spec: string): string =>
  spec === name || spec.startsWith(`${name}/`)
    ? target +
      spec
        .slice(name.length)
        .replace(/^\/(?:lib|es6|dist|build|src)(?=\/|$)/, "")
    : spec;

/**
 * Statements that load a module, and statements that only hold its name in a
 * string or a comment. Some forms need their own quote.
 */
const FORMS: ReadonlyArray<{
  readonly write: (s: string) => string;
  readonly imports: boolean;
  readonly quote?: string;
}> = [
  { write: (s) => `import x from ${s}`, imports: true },
  { write: (s) => `import type { A } from ${s}`, imports: true },
  { write: (s) => `import * as M from ${s}`, imports: true },
  { write: (s) => `import ${s}`, imports: true },
  { write: (s) => `export * from ${s}`, imports: true },
  { write: (s) => `export { a } from ${s}`, imports: true },
  { write: (s) => `export type { A } from ${s}`, imports: true },
  { write: (s) => `const m = await import(${s})`, imports: true },
  { write: (s) => `const m = await import ( ${s} )`, imports: true },
  { write: (s) => `type T = typeof import(${s})`, imports: true },
  { write: (s) => `const m = require(${s})`, imports: true },
  { write: (s) => `import x = require(${s})`, imports: true },
  { write: (s) => `import {\n  a,\n  b\n} from\n  ${s}`, imports: true },
  { write: (s) => `import{a}from${s}`, imports: true },
  { write: (s) => `const m = await import(${s})`, imports: true, quote: "`" },
  { write: (s) => `const r = require(${s})`, imports: true, quote: "`" },
  { write: (s) => `import x from ${s} with { type: 'json' }`, imports: true },
  { write: (s) => `const s = ${s}`, imports: false },
  { write: (s) => `console.log(${s})`, imports: false },
  { write: (s) => `const fromX = ${s}`, imports: false },
  { write: (s) => `// import x from ${s}`, imports: false },
  { write: (s) => `/* export * from ${s} */`, imports: false },
  { write: (s) => `const t = \`import x from ${s}\``, imports: false },
  { write: (s) => `const u = "require(" + ${s} + ")"`, imports: false },
];

test("imports of the package point at the target, and nothing else changes", () => {
  hegel.test((tc) => {
    const name = pick(tc, PROJECT_NAMES);
    const target = pick(tc, TARGETS);
    const statements = Array.from({ length: count(tc, 1, 5) }, () => {
      const form = pick(tc, FORMS);
      const spec = specifier(tc, name);
      const quote = form.quote ?? pick(tc, ["'", '"']);
      return {
        before: form.write(`${quote}${spec}${quote}`),
        after: form.write(
          `${quote}${form.imports ? expected(name, target, spec) : spec}${quote}`,
        ),
      };
    });
    // A `;` starts each line, so that no statement continues the one before it.
    const code = statements.map((s) => s.before).join("\n;");
    tc.note(code);
    expect(rewriteImports(name, target)(code)).toBe(
      statements.map((s) => s.after).join("\n;"),
    );
  });
});

// -------------------------------------------------------------------------------------
// examples and labels
// -------------------------------------------------------------------------------------

test("no two examples of a run have the same label", () => {
  hegel.test((tc) => {
    const labels = examples(modules(tc)).map(label);
    tc.note(labels.join("\n"));
    expect(new Set(labels).size).toBe(labels.length);
  });
});

test("every example of every module, declaration and class member runs once", () => {
  hegel.test((tc) => {
    const all = modules(tc);
    const written = all.flatMap((module) => [
      ...module.examples,
      ...M.printables(module).flatMap((p) => [
        ...p.examples,
        ...(p._tag === "Class"
          ? [...p.methods, ...p.staticMethods, ...p.properties].flatMap(
              (member) => member.examples,
            )
          : []),
      ]),
    ]);
    expect(
      examples(all)
        .map((e) => e.code)
        .sort(),
    ).toEqual([...written].sort());
  });
});
