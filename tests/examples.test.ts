import * as fs from "node:fs";
import * as os from "node:os";
import * as NodePath from "node:path";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import { describe, expect, onTestFinished, test } from "vitest";
import * as Docs from "../src/docs.ts";
import * as Examples from "../src/examples.ts";
import * as M from "../src/model.ts";
import { sourceFiles } from "../src/typescript.ts";
import { environment, left, parseFixture, right } from "./support.ts";

describe("rewriteImports", () => {
  const rewrite = Examples.rewriteImports("my-lib", "../src");

  test("points the package and its modules at the sources", () => {
    expect(
      rewrite(
        [
          "import { a } from 'my-lib'",
          'import * as B from "my-lib/lib/B"',
          "import { c } from 'my-lib/es6/C.js'",
          "import { d } from 'my-lib/D'",
          "const e = await import('my-lib/E')",
          "import 'my-lib/side'",
        ].join("\n"),
      ),
    ).toBe(
      [
        "import { a } from '../src'",
        'import * as B from "../src/B"',
        "import { c } from '../src/C.js'",
        "import { d } from '../src/D'",
        "const e = await import('../src/E')",
        "import '../src/side'",
      ].join("\n"),
    );
  });

  test("leaves other packages alone", () => {
    const code =
      "import { a } from 'my-lib-extra'\nimport { b } from 'other/my-lib'";
    expect(rewrite(code)).toBe(code);
  });
});

describe("rewriteImports, in code only", () => {
  const rewrite = Examples.rewriteImports("my-lib", "../src");

  test("leaves comments and other strings alone", () => {
    const code = [
      "// import { a } from 'my-lib'",
      "const s = \"import 'my-lib/Option'\"",
      "const t = `from 'my-lib'`",
    ].join("\n");
    expect(rewrite(code)).toBe(code);
  });

  test("rewrites template literals in import() and require()", () => {
    expect(
      rewrite(
        "const m = await import(`my-lib/E`)\nconst r = require(`my-lib`)",
      ),
    ).toBe("const m = await import(`../src/E`)\nconst r = require(`../src`)");
  });
});

describe("addAssertImport", () => {
  test("imports assert, last, when it is used", () => {
    expect(Examples.addAssertImport("assert.ok(1)")).toBe(
      'assert.ok(1)\nimport assert from "node:assert";',
    );
    expect(Examples.addAssertImport("assert(true)")).toContain("node:assert");
  });

  test("not when the example binds it or does not use it", () => {
    for (const code of [
      "import * as assert from 'assert'\nassert.ok(1)",
      "import { strict as assert } from 'node:assert'\nassert.ok(1)",
      "const assert = (b: boolean) => b\nassert(true)",
      "const asserted = 1",
      "function assert(c: unknown): asserts c {}\nassert(true)",
      "class assert { static ok(c: unknown) {} }\nassert.ok(1)",
      "const { assert } = await import('chai')\nassert(true)",
      "x.assert(1)\n// assert(x)\nconst s = 'assert(x)'",
      "function f(assert: (c: boolean) => void) { assert(true) }",
    ]) {
      expect(Examples.addAssertImport(code)).toBe(code);
    }
  });

  test("when the example reads assert without a call", () => {
    for (const code of ["[true].forEach(assert)", "const o = { assert }"]) {
      expect(Examples.addAssertImport(code)).toBe(
        `${code}\nimport assert from "node:assert";`,
      );
    }
  });
});

test("a value and a type of the same name share one count, so labels stay unique", () => {
  const declaration = (examples: ReadonlyArray<string>) =>
    M.Documentable("URI", O.none, O.none, false, examples, O.none);
  const module = M.Module(
    M.Documentable("Option.ts", O.none, O.none, false, [], O.none),
    ["Option.ts"],
    "src/Option.ts",
    [],
    [],
    [],
    [M.TypeAlias(declaration(["type example"]), "export type URI = 'Option'")],
    [
      M.Constant(
        declaration(["value example"]),
        "export declare const URI = 'Option'",
      ),
    ],
    [],
  );
  expect(Examples.examples([module]).map(Examples.label)).toEqual([
    "src/Option.ts#URI example 1",
    "src/Option.ts#URI example 2",
  ]);
});

test("a var in a block declares assert for the whole example", () => {
  const code =
    "if (true) { var assert = require('node:assert') }\nassert.ok(1)";
  expect(Examples.addAssertImport(code)).toBe(code);
});

test("examples come from modules, declarations and class members", () => {
  const labels = Examples.examples(
    parseFixture("sample", ["src/internal.ts"]),
  ).map(Examples.label);
  expect(labels).toEqual([
    "src/math.ts#add example 1",
    "src/Maybe.ts example 1",
    "src/Maybe.ts#Box example 1",
    "src/Maybe.ts#Box.of example 1",
    "src/Maybe.ts#Box.isSome example 1",
    "src/Maybe.ts#doubled example 1",
    "src/Maybe.ts#some example 1",
    "src/Maybe.ts#map example 1",
  ]);
});

/**
 * A fixture's examples, compiled and written to a temporary directory, ready to
 * run. The directory goes when the test finishes.
 */
const compiledFixture = (name: string) => {
  const { env } = environment(name);
  // As the file system does: the real path, so source maps resolve on macOS too.
  const directory = fs.realpathSync(
    fs.mkdtempSync(NodePath.join(os.tmpdir(), "fp-ts-docs-examples-test-")),
  );
  const options = right(
    Examples.examplesCompilerOptions(env.cwd, env.config, directory),
  );
  const all = Examples.examples(parseFixture(name));
  const compiled = right(
    Examples.compile(options, Examples.prepare(env.cwd, env.config)(all)),
  );
  for (const file of compiled.files) {
    fs.mkdirSync(NodePath.dirname(file.path), { recursive: true });
    fs.writeFileSync(file.path, file.content);
  }
  fs.writeFileSync(
    NodePath.join(directory, "package.json"),
    '{ "type": "module" }\n',
  );
  onTestFinished(() => {
    fs.rmSync(directory, { recursive: true });
  });
  return { cwd: env.cwd, entries: compiled.entries };
};

describe("runInWorker", () => {
  test("reports failures, timeouts and late rejections as a process does", async () => {
    const { cwd, entries } = compiledFixture("failing-examples");
    const inProcesses = await Promise.all(
      entries.map((entry) => Examples.run(cwd, 2000)(entry)()),
    );
    const inWorkers = await Promise.all(
      entries.map((entry) => Examples.runInWorker(cwd, 2000)(entry)()),
    );
    expect(inWorkers.filter(O.isSome)).toHaveLength(3);
    expect(inWorkers).toEqual(inProcesses);
  });

  test("runs passing examples", async () => {
    const fixture = compiledFixture("sample");
    const results = await Promise.all(
      fixture.entries.map((entry) =>
        Examples.runInWorker(fixture.cwd, 10_000)(entry)(),
      ),
    );
    expect(results).toEqual(fixture.entries.map(() => O.none));
  });

  test("reports exit codes, thrown values and late throws, and drains output", async () => {
    const fixture = compiledFixture("odd-examples");
    const results = await Promise.all(
      fixture.entries.map((entry) =>
        Examples.runInWorker(fixture.cwd, 10_000)(entry)(),
      ),
    );
    expect(
      results.map(O.map((failure) => failure.split("\n").slice(1).join("\n"))),
    ).toEqual([
      O.some("  exited with code 3"),
      O.some("  exited with code 2"),
      O.some("  Uncaught 42"),
      O.some("  RangeError: late\n      at Timeout._onTimeout (example:2:9)"),
      O.none,
    ]);
  });
});

describe("checkExamples", () => {
  test("type-checks and runs every example", async () => {
    const { env, logger } = environment("sample");
    right(
      await Examples.checkExamples(parseFixture("sample", ["src/internal.ts"]))(
        env,
      )(),
    );
    expect(logger.messages).toContainEqual(["info", "Running 8 examples"]);
  });

  test("reports type errors by example and line", async () => {
    const { env } = environment("ill-typed-examples");
    const error = left(
      await Examples.checkExamples(parseFixture("ill-typed-examples"))(env)(),
    );
    expect(error).toBe(
      "Examples do not type-check:\nsrc/index.ts#inc example 1, line 3: Type 'number' is not assignable to type 'string'.",
    );
  });

  test("reports failures, timeouts and late rejections, each by name", async () => {
    const { env } = environment("failing-examples", { exampleTimeout: 2000 });
    const error = left(
      await Examples.checkExamples(parseFixture("failing-examples"))(env)(),
    );
    const failures = error.split("\n\n");
    expect(failures.map((f) => f.split("\n")[0])).toEqual([
      "src/index.ts#slow example 1 failed:",
      "src/index.ts#slow example 2 failed:",
      "src/index.ts#inc example 1 failed:",
    ]);
    expect(failures[0]).toContain("did not finish in 2000 ms");
    expect(failures[1]).toContain("2 !== 5");
    expect(failures[2]).toContain("2 !== 3");
    expect(failures[2]).toContain("(example:3:8)");
  });

  test("reuse the declaration files the docs program parsed, and check the same", async () => {
    const shared = sourceFiles();
    const { env: base } = environment("ill-typed-examples");
    const env = { ...base, sourceFiles: shared };
    const modules = right(
      await Docs.parse(right(await Docs.discover(env)()))(env)(),
    );
    const files = [...shared.byKey.values()];
    expect(files.length).toBeGreaterThan(0);
    expect(files.every((f) => f.isDeclarationFile)).toBe(true);
    const error = left(await Examples.checkExamples(modules)(env)());
    expect(error).toBe(
      left(
        await Examples.checkExamples(parseFixture("ill-typed-examples"))(
          base,
        )(),
      ),
    );
    // The examples' program took the libraries the docs program had parsed, rather than parse its own.
    const all = [...shared.byKey.values()];
    expect(all.length).toBeGreaterThan(files.length);
    expect(new Set(all.map((f) => f.fileName)).size).toBe(all.length);
  });

  test("does nothing when turned off", async () => {
    const { env } = environment("failing-examples", { runExamples: false });
    expect(
      await Examples.checkExamples(parseFixture("failing-examples"))(env)(),
    ).toEqual(E.right(undefined));
  });
});

test("labels name the module's own examples without an owner", () => {
  expect(
    Examples.label({ file: "src/A.ts", owner: O.none, index: 1, code: "" }),
  ).toBe("src/A.ts example 2");
});
