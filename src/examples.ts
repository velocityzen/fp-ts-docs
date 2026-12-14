/**
 * fp-ts-docs type-checks and runs the `@example` blocks, as docs-ts did with
 * ts-node, but without ts-node. It works in three steps:
 *
 * 1. Each example becomes a virtual TypeScript file next to the project.
 *    Imports of the package point to `srcDir`, and the file imports `assert`
 *    when the example uses it.
 * 2. The TypeScript 6 compiler type-checks the examples with the sources of
 *    the project. It emits ES modules into a temporary directory, so examples can
 *    use top-level `await`.
 * 3. Each example runs on its own, several at a time. When the process runs
 *    in the project directory, an example runs in a worker thread. Otherwise,
 *    it runs in a new Node process. So the report names a failing or hanging
 *    example, and that example cannot stop the others.
 *
 * fp-ts-docs runs the examples of every documented declaration. This includes
 * class members and re-exports.
 *
 * @since 0.1.0
 */
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as NodePath from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { Worker } from "node:worker_threads";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import type * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import * as T from "fp-ts/lib/Task.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { identity, pipe } from "fp-ts/lib/function.js";
import { AsyncIterable as AI } from "fp-ts-iterators";
import type { Config } from "./config.ts";
import type { Environment } from "./environment.ts";
import { File, writeAll } from "./file-system.ts";
import type * as M from "./model.ts";
import { printables } from "./model.ts";
import * as Outline from "./outline.ts";
import {
  compilerOptions,
  emitProgram,
  type Problem,
  type SourceFiles,
  ts,
} from "./typescript.ts";

// -------------------------------------------------------------------------------------
// model
// -------------------------------------------------------------------------------------

/**
 * One `@example` block and where it was written.
 *
 * @category model
 * @since 0.1.0
 */
export interface Example {
  /** The module's file, relative to `cwd`. */
  readonly file: string;
  /** The documented declaration, or `None` for the examples of the module itself. */
  readonly owner: O.Option<string>;
  /**
   * Position among the examples of the owner's name, from 0. Declarations
   * with the same name, such as a value and a type, share one count.
   */
  readonly index: number;
  readonly code: string;
}

/**
 * The name of an example in messages: `lib/Iterable.ts#map example 2`.
 *
 * @category utils
 * @since 0.1.0
 */
export const label = (example: Example): string =>
  `${example.file}${pipe(
    example.owner,
    O.match(
      () => "",
      (name) => `#${name}`,
    ),
  )} example ${example.index + 1}`;

const fromDocumentable =
  (file: string, owner: O.Option<string>) =>
  (d: M.Documentable): ReadonlyArray<Omit<Example, "index">> =>
    d.examples.map((code) => ({ file, owner, code }));

/** Numbers the examples of each name in a file, so that no two labels are the same. */
const numbered = (
  all: ReadonlyArray<Omit<Example, "index">>,
): ReadonlyArray<Example> => {
  const counts = new Map<string, number>();
  return all.map((example) => {
    const key = JSON.stringify([example.file, O.toNullable(example.owner)]);
    const index = counts.get(key) ?? 0;
    counts.set(key, index + 1);
    return { ...example, index };
  });
};

/**
 * Every example of the modules: the module's own, then each declaration's.
 * The examples of a class's members follow those of the class. No two
 * examples have the same label.
 *
 * @category utils
 * @since 0.1.0
 */
export const examples = (
  modules: ReadonlyArray<M.Module>,
): ReadonlyArray<Example> =>
  pipe(
    modules,
    RA.flatMap((module) => [
      ...fromDocumentable(module.file, O.none)(module),
      ...pipe(
        printables(module),
        RA.flatMap((p) => [
          ...fromDocumentable(module.file, O.some(p.name))(p),
          ...(p._tag === "Class"
            ? Outline.classMembers(p).flatMap(({ member }) =>
                fromDocumentable(
                  module.file,
                  O.some(`${p.name}.${member.name}`),
                )(member),
              )
            : []),
        ]),
      ),
    ]),
    numbered,
  );

// -------------------------------------------------------------------------------------
// source rewriting
// -------------------------------------------------------------------------------------

const escapeRegExp = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The syntax tree of an example. The TypeScript parser runs out of stack on
 * code that nests about a thousand brackets deep: then there is no tree.
 */
const parseExample = (code: string): O.Option<ts.SourceFile> =>
  O.tryCatch(() =>
    ts.createSourceFile(
      "example.ts",
      code,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    ),
  );

/**
 * Visits every node under `root`, parents before children. `visit` gives the
 * state that the children of a node see. A loop with its own stack, not
 * recursion, walks the tree, so a deep tree does not run out of stack.
 */
const walk = <S>(
  root: ts.Node,
  state: S,
  visit: (node: ts.Node, state: S) => S,
): void => {
  const stack: Array<readonly [ts.Node, S]> = [];
  ts.forEachChild(root, (child) => {
    stack.push([child, state]);
  });
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    const [node, outer] = top;
    const inner = visit(node, outer);
    ts.forEachChild(node, (child) => {
      stack.push([child, inner]);
    });
  }
};

/** The string literals that name a module: in imports, exports, `import()`, `import("…").T` and `require()`. */
const moduleSpecifiers = (
  source: ts.SourceFile,
): ReadonlyArray<ts.StringLiteralLike> => {
  const found: Array<ts.StringLiteralLike> = [];
  const add = (node: ts.Node | undefined): void => {
    if (node !== undefined && ts.isStringLiteralLike(node)) found.push(node);
  };
  walk(source, undefined, (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      add(node.moduleSpecifier);
    else if (ts.isExternalModuleReference(node)) add(node.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      add(node.argument.literal);
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require"))
    )
      add(node.arguments[0]);
  });
  return found;
};

/** Writes text inside a string literal with the given quote. */
const escapeIn = (quote: string, text: string): string =>
  text
    .replace(/\\/g, "\\\\")
    .replace(quote === "`" ? /`|\$\{/g : new RegExp(quote, "g"), "\\$&");

/**
 * Points imports of the package itself at `target`, the source directory, so
 * examples run against the sources. It rewrites `name`, `name/Module`, and the
 * `name/lib/Module`, `es6`, `dist`, `build` and `src` forms. Only module names
 * change: in imports, exports, `import()`, import types and `require()`. Text
 * in comments and in other strings stays as written. Code that nests too deep
 * for the TypeScript parser stays as written.
 *
 * @category utils
 * @since 0.1.0
 */
export const rewriteImports = (
  projectName: string,
  target: string,
): ((code: string) => string) => {
  const own = new RegExp(
    `^${escapeRegExp(projectName)}(?:/(?:lib|es6|dist|build|src)(?=/|$))?(/.*)?$`,
    "s",
  );
  return (code) => {
    if (projectName === "") return code;
    const parsed = parseExample(code);
    if (O.isNone(parsed)) return code;
    const source = parsed.value;
    return [...moduleSpecifiers(source)]
      .sort((a, b) => b.end - a.end)
      .reduce((text, literal) => {
        const start = literal.getStart(source);
        const quote = text.charAt(start);
        const match = own.exec(literal.text);
        // An unterminated literal stays as written.
        if (
          match === null ||
          literal.end - start < 2 ||
          text.charAt(literal.end - 1) !== quote
        )
          return text;
        return `${text.slice(0, start)}${quote}${escapeIn(quote, `${target}${match[1] ?? ""}`)}${quote}${text.slice(literal.end)}`;
      }, code);
  };
};

const ASSERT = "assert";

/** Whether a name or a destructuring pattern declares `assert`, at any depth. */
const declaresAssert = (name: ts.BindingName | undefined): boolean => {
  const names: Array<ts.BindingName> = name === undefined ? [] : [name];
  for (let next = names.pop(); next !== undefined; next = names.pop()) {
    if (ts.isIdentifier(next)) {
      if (next.text === ASSERT) return true;
    } else
      for (const element of next.elements)
        if (!ts.isOmittedExpression(element)) names.push(element.name);
  }
  return false;
};

/** Whether a statement declares `assert` in the scope that holds it. */
const statementDeclaresAssert = (statement: ts.Statement): boolean => {
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    return (
      clause?.name?.text === ASSERT ||
      (bindings !== undefined &&
        (ts.isNamespaceImport(bindings)
          ? bindings.name.text === ASSERT
          : bindings.elements.some((e) => e.name.text === ASSERT)))
    );
  }
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.some((d) =>
      declaresAssert(d.name),
    );
  if (
    ts.isImportEqualsDeclaration(statement) ||
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isEnumDeclaration(statement) ||
    ts.isModuleDeclaration(statement)
  )
    return (
      statement.name !== undefined &&
      ts.isIdentifier(statement.name) &&
      statement.name.text === ASSERT
    );
  return false;
};

/**
 * The functions, and the source file, in which a `var` declares `assert`. A
 * `var` belongs to the whole function or module that holds it, not to its
 * block.
 */
const varScopesOfAssert = (source: ts.SourceFile): ReadonlySet<ts.Node> => {
  const scopes = new Set<ts.Node>();
  walk<ts.Node>(source, source, (node, scope) => {
    if (
      ts.isVariableDeclarationList(node) &&
      (node.flags & ts.NodeFlags.BlockScoped) === 0 &&
      node.declarations.some((d) => declaresAssert(d.name))
    )
      scopes.add(scope);
    return ts.isFunctionLike(node) ? node : scope;
  });
  return scopes;
};

/** Whether a node opens a scope that declares its own `assert`. */
const hidesAssert = (node: ts.Node, varScopes: ReadonlySet<ts.Node>): boolean =>
  varScopes.has(node) ||
  (ts.isFunctionLike(node) &&
    (node.parameters.some((p) => declaresAssert(p.name)) ||
      (ts.isFunctionExpression(node) && node.name?.text === ASSERT))) ||
  ((ts.isBlock(node) ||
    ts.isModuleBlock(node) ||
    ts.isCaseClause(node) ||
    ts.isDefaultClause(node)) &&
    node.statements.some(statementDeclaresAssert)) ||
  ((ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node)) &&
    node.initializer !== undefined &&
    ts.isVariableDeclarationList(node.initializer) &&
    node.initializer.declarations.some((d) => declaresAssert(d.name))) ||
  (ts.isCatchClause(node) && declaresAssert(node.variableDeclaration?.name));

/** Whether an identifier reads a variable, rather than naming a declaration, a property or a label. */
const readsVariable = (id: ts.Identifier): boolean => {
  const parent = id.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === id;
  if (ts.isQualifiedName(parent)) return parent.left === id;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (ts.isExportSpecifier(parent))
    return (parent.propertyName ?? parent.name) === id;
  if (ts.isBindingElement(parent)) return parent.initializer === id;
  if (
    ts.isImportSpecifier(parent) ||
    ts.isLabeledStatement(parent) ||
    ts.isBreakOrContinueStatement(parent)
  )
    return false;
  return !("name" in parent && parent.name === id);
};

/** Whether the code reads an `assert` that no scope around the read declares. */
const readsAssert = (source: ts.SourceFile): boolean => {
  const varScopes = varScopesOfAssert(source);
  let reads = false;
  walk(
    source,
    source.statements.some(statementDeclaresAssert) || varScopes.has(source),
    (node, hidden) => {
      const inner = hidden || hidesAssert(node, varScopes);
      if (!inner && ts.isIdentifier(node) && node.text === ASSERT)
        reads ||= readsVariable(node);
      return inner;
    },
  );
  return reads;
};

/**
 * Imports `node:assert` when the example reads the variable `assert` and does
 * not declare it. Text in comments, in strings and in property names does not
 * count. The import goes at the end, because JavaScript hoists imports. So the
 * line numbers in messages match the example as written. Code that nests too
 * deep for the TypeScript parser stays as written.
 *
 * @category utils
 * @since 0.1.0
 */
export const addAssertImport = (code: string): string =>
  pipe(parseExample(code), O.exists(readsAssert))
    ? `${code}\nimport assert from "node:assert";`
    : code;

// -------------------------------------------------------------------------------------
// compiling
// -------------------------------------------------------------------------------------

/** Where the virtual example files live: never written, but imports resolve from here. */
const VIRTUAL_DIRECTORY = ".fp-ts-docs-examples";

const toPosix = (path: string): string => path.replace(/\\/g, "/");

const relativeSpecifier = (from: string, to: string): string => {
  const relative = toPosix(NodePath.relative(from, to));
  return relative.startsWith(".")
    ? relative
    : relative === ""
      ? "."
      : `./${relative}`;
};

const stem = (example: Example): string =>
  [
    NodePath.posix.basename(example.file).replace(/\.[cm]?tsx?$/, ""),
    O.getOrElse(() => "module")(example.owner),
    String(example.index),
  ]
    .join("-")
    .replace(/[^\w.-]/g, "_");

/**
 * An example as a virtual source file.
 *
 * @category model
 * @since 0.1.0
 */
export interface Prepared {
  readonly example: Example;
  readonly fileName: string;
  readonly text: string;
}

/**
 * Turns examples into virtual source files next to the project. Imports of the
 * package itself point to `srcDir`. When an example reads `assert` but does
 * not declare it, the file imports it.
 *
 * @category utils
 * @since 0.1.0
 */
export const prepare =
  (cwd: string, config: Pick<Config, "projectName" | "srcDir">) =>
  (all: ReadonlyArray<Example>): ReadonlyArray<Prepared> => {
    const directory = NodePath.join(cwd, VIRTUAL_DIRECTORY);
    const rewrite = rewriteImports(
      config.projectName,
      relativeSpecifier(directory, NodePath.resolve(cwd, config.srcDir)),
    );
    return all.map((example, n) => ({
      example,
      fileName: toPosix(
        NodePath.join(
          directory,
          `${String(n).padStart(4, "0")}-${stem(example)}.ts`,
        ),
      ),
      text: `${addAssertImport(rewrite(example.code))}\n`,
    }));
  };

const hasNodeTypes = (cwd: string): boolean => {
  try {
    createRequire(NodePath.join(cwd, "package.json")).resolve(
      "@types/node/package.json",
    );
    return true;
  } catch {
    return false;
  }
};

/**
 * The compiler options for examples. They start from the project's tsconfig,
 * with unused names allowed. Then `examplesCompilerOptions` apply, then the
 * compiler options that running the examples needs. These emit ES modules to
 * `outDir` and make every example a module, so that it can use top-level
 * `await`. When Node's types are installed, the compiler options include them
 * too, so that `assert` type-checks.
 *
 * @category utils
 * @since 0.1.0
 */
export const examplesCompilerOptions = (
  cwd: string,
  config: Pick<Config, "tsconfig" | "examplesCompilerOptions">,
  outDir: string,
): E.Either<string, ts.CompilerOptions> =>
  pipe(
    compilerOptions(
      cwd,
      config.tsconfig,
      { strict: true },
      {
        noUnusedLocals: false,
        noUnusedParameters: false,
        ...config.examplesCompilerOptions,
        noEmit: false,
        noEmitOnError: false,
        outDir,
        rootDir: cwd,
        moduleDetection: "force",
        declaration: false,
        declarationMap: false,
        emitDeclarationOnly: false,
        isolatedDeclarations: false,
        composite: false,
        incremental: false,
        sourceMap: true,
        module: "esnext",
        moduleResolution: "bundler",
        allowSyntheticDefaultImports: true,
        rewriteRelativeImportExtensions: true,
      },
    ),
    E.map((options) => ({
      ...options,
      target:
        options.target === undefined || options.target < ts.ScriptTarget.ES2017
          ? ts.ScriptTarget.ES2022
          : options.target,
      // TypeScript 6 includes no `@types` package unless `types` lists it
      types:
        options.types?.includes("node") === true || !hasNodeTypes(cwd)
          ? options.types
          : [...(options.types ?? []), "node"],
    })),
  );

/**
 * A compiled example, ready to run.
 *
 * @category model
 * @since 0.1.0
 */
export interface Entry {
  readonly prepared: Prepared;
  /** The emitted JavaScript module. */
  readonly path: string;
}

/**
 * What `compile` produces: the emitted files, and an entry for each example.
 *
 * @category model
 * @since 0.1.0
 */
export interface Compiled {
  readonly files: ReadonlyArray<File>;
  readonly entries: ReadonlyArray<Entry>;
}

const problemMessage =
  (byFile: ReadonlyMap<string, Prepared>) =>
  (problem: Problem): ReadonlyArray<string> =>
    pipe(
      problem.file,
      O.match(
        () => [problem.message],
        (file) =>
          pipe(
            O.fromNullable(byFile.get(file)),
            O.match(
              () => [],
              (p) => [
                `${label(p.example)}, line ${problem.line + 1}: ${problem.message}`,
              ],
            ),
          ),
      ),
    );

/**
 * Type-checks and emits the examples with the sources that they import. It
 * does not report errors in the files of the project itself, and leaves them
 * to the build of the project.
 *
 * @category utils
 * @since 0.1.0
 */
export const compile = (
  options: ts.CompilerOptions,
  prepared: ReadonlyArray<Prepared>,
  shared?: SourceFiles,
): E.Either<ReadonlyArray<string>, Compiled> => {
  const { problems, outputs } = emitProgram(
    options,
    new Map(prepared.map((p) => [p.fileName, p.text])),
    shared,
  );
  const byFile = new Map(prepared.map((p) => [p.fileName, p]));
  const errors = problems.flatMap(problemMessage(byFile));
  if (errors.length > 0) return E.left(errors);
  const entries = prepared.flatMap((p) => {
    const output = outputs.find(
      (o) => o.fileName.endsWith(".js") && o.sources.includes(p.fileName),
    );
    return output === undefined ? [] : [{ prepared: p, path: output.fileName }];
  });
  return E.right({
    files: outputs.map((o) => File(o.fileName, o.text, true)),
    entries,
  });
};

// -------------------------------------------------------------------------------------
// running
// -------------------------------------------------------------------------------------

const extension = NodePath.extname(fileURLToPath(import.meta.url));
const hooks = new URL(`./example-hooks${extension}`, import.meta.url).href;
const workerEntry = new URL(`./example-worker${extension}`, import.meta.url);

const MAX_ERROR_LINES = 20;
const MAX_OUTPUT = 16 * 1024 * 1024;

/** A stack frame of the tool's own, not of the example. */
const isOwnFrame = (line: string): boolean =>
  line.includes("node:internal/") ||
  line.includes(workerEntry.href) ||
  line.includes(fileURLToPath(workerEntry));

/**
 * The interesting part of a crashed process's output: Node's own source
 * excerpt and internal stack frames go, and the example's path reads
 * `example`.
 */
const describeFailure = (stderr: string, fileName: string): string => {
  const lines = stderr.split(fileName).join("example").split("\n");
  // An excerpt of Node's internals: location, code line, caret.
  const caret =
    lines[0]?.startsWith("node:internal/") === true
      ? lines.findIndex((l) => /^\s*\^\s*$/.test(l))
      : -1;
  const body = lines
    .slice(caret + 1)
    .filter((line) => !/^Node\.js v\d/.test(line));
  // The error's own properties follow its stack, after a ` {`.
  const lastFrame = body.findLastIndex((line) => /^\s+at /.test(line));
  const kept = (lastFrame < 0 ? body : body.slice(0, lastFrame + 1))
    .filter((line) => !isOwnFrame(line))
    .map((line) => line.replace(/ \{$/, ""))
    .join("\n")
    .trim();
  if (kept.length === 0) return "";
  const keptLines = kept.split("\n");
  return (
    keptLines.length > MAX_ERROR_LINES
      ? [...keptLines.slice(0, MAX_ERROR_LINES), "..."]
      : keptLines
  )
    .map((line) => `  ${line}`)
    .join("\n");
};

/**
 * Runs one compiled example in a new Node process. When the example fails, the
 * result is `Some` with a description of the failure.
 *
 * @category utils
 * @since 0.1.0
 */
export const run =
  (cwd: string, timeout: number) =>
  (entry: Entry): T.Task<O.Option<string>> =>
  () =>
    new Promise((resolve) => {
      execFile(
        process.execPath,
        [
          "--enable-source-maps",
          "--disable-warning=ExperimentalWarning",
          "--import",
          hooks,
          entry.path,
        ],
        {
          cwd,
          timeout,
          maxBuffer: MAX_OUTPUT,
          env: { ...process.env, FP_TS_DOCS_ROOT: cwd },
        },
        (error, _stdout, stderr) => {
          if (error === null) {
            resolve(O.none);
            return;
          }
          const reason = error.killed
            ? `  did not finish in ${timeout} ms`
            : describeFailure(stderr, entry.prepared.fileName) ||
              exited(error.code ?? error.signal);
          resolve(
            O.some(`${label(entry.prepared.example)} failed:\n${reason}`),
          );
        },
      );
    });

/** The reason for a failure that printed nothing. */
const exited = (code: number | string | null | undefined): string =>
  `  exited with code ${String(code)}`;

/** What a worker threw: an error's stack, or what Node prints for any other value. */
const describeError = (error: unknown, fileName: string): string =>
  describeFailure(
    error instanceof Error
      ? (error.stack ?? String(error))
      : `Uncaught ${inspect(error)}`,
    fileName,
  );

/**
 * Runs one compiled example in a new worker thread. A worker thread starts
 * much faster than a process and has its own modules and globals. But it uses
 * the working directory of the process. When the example fails, the result is
 * `Some` with a description of the failure.
 *
 * @category utils
 * @since 0.1.0
 */
export const runInWorker =
  (cwd: string, timeout: number) =>
  (entry: Entry): T.Task<O.Option<string>> =>
  () =>
    new Promise((resolve) => {
      const worker = new Worker(workerEntry, {
        workerData: pathToFileURL(entry.path).href,
        env: { ...process.env, FP_TS_DOCS_ROOT: cwd },
        execArgv: [],
        stdout: true,
        stderr: true,
      });
      worker.stdout.resume();
      const stderr: Array<string> = [];
      let stderrLength = 0;
      worker.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        if (stderrLength < MAX_OUTPUT) stderr.push(chunk);
        stderrLength += chunk.length;
      });
      let thrown: O.Option<string> = O.none;
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        void worker.terminate();
      }, timeout);
      worker.on("error", (error) => {
        thrown = O.some(describeError(error, entry.prepared.fileName));
      });
      // The exit code is known before the last of stderr arrives: both are awaited.
      let exitCode: number | undefined;
      let stderrEnded = false;
      const settle = () => {
        if (exitCode === undefined || !stderrEnded) return;
        clearTimeout(timer);
        const reason: O.Option<string> = timedOut
          ? O.some(`  did not finish in ${timeout} ms`)
          : O.isSome(thrown)
            ? thrown
            : exitCode !== 0
              ? O.some(
                  describeFailure(stderr.join(""), entry.prepared.fileName) ||
                    exited(exitCode),
                )
              : O.none;
        resolve(
          pipe(
            reason,
            O.map((r) => `${label(entry.prepared.example)} failed:\n${r}`),
          ),
        );
      };
      worker.stderr.on("end", () => {
        stderrEnded = true;
        settle();
      });
      worker.on("exit", (code) => {
        exitCode = code;
        settle();
      });
    });

/**
 * How many examples run at once.
 *
 * @category utils
 * @since 0.1.0
 */
export const concurrency = (): number =>
  Math.max(1, Math.min(8, os.availableParallelism()));

/**
 * Runs the examples, `concurrency()` at a time, and returns the failures in the
 * order of the examples. When the working directory of the process is the
 * project directory, as with the command line, the examples run in worker
 * threads. Otherwise, each example runs in a new process that starts in the
 * project directory. So an example always sees the project as its working
 * directory.
 *
 * @category utils
 * @since 0.1.0
 */
export const runAll =
  (cwd: string, timeout: number) =>
  (entries: ReadonlyArray<Entry>): T.Task<ReadonlyArray<string>> =>
    pipe(
      AI.fromIterable(entries),
      AI.flatMapTask(runner(cwd, timeout)),
      // Examples finish in any order; `keepOrder` reports them in theirs.
      AI.toArrayPar(concurrency(), { keepOrder: true }),
      T.map(RA.filterMap(identity)),
    );

const runner = (
  cwd: string,
  timeout: number,
): ((entry: Entry) => T.Task<O.Option<string>>) =>
  NodePath.resolve(process.cwd()) === NodePath.resolve(cwd)
    ? runInWorker(cwd, timeout)
    : run(cwd, timeout);

// -------------------------------------------------------------------------------------
// stage
// -------------------------------------------------------------------------------------

/**
 * Type-checks and runs every example when `runExamples` is on. It reports all
 * failures together.
 *
 * @category stages
 * @since 0.1.0
 */
export const checkExamples =
  (
    modules: ReadonlyArray<M.Module>,
  ): RTE.ReaderTaskEither<Environment, string, void> =>
  ({ config, cwd, fileSystem, logger, sourceFiles: shared }) => {
    const all = examples(modules);
    if (!config.runExamples || all.length === 0) return TE.right(undefined);
    return TE.bracket(
      fileSystem.makeTemporaryDirectory("fp-ts-docs-examples-"),
      (directory) =>
        pipe(
          TE.fromIO(
            logger.info(
              `Type-checking ${all.length} example${all.length === 1 ? "" : "s"}`,
            ),
          ),
          TE.chainEitherK(() =>
            pipe(
              examplesCompilerOptions(cwd, config, directory),
              E.chain((options) =>
                pipe(
                  compile(options, prepare(cwd, config)(all), shared),
                  E.mapLeft(
                    (errors) =>
                      `Examples do not type-check:\n${errors.join("\n")}`,
                  ),
                ),
              ),
            ),
          ),
          TE.chainFirst((compiled) =>
            writeAll(
              fileSystem,
              concurrency(),
            )([
              ...compiled.files,
              File(
                NodePath.join(directory, "package.json"),
                '{ "type": "module" }\n',
                true,
              ),
            ]),
          ),
          TE.chainFirstIOK(() =>
            logger.info(
              `Running ${all.length} example${all.length === 1 ? "" : "s"}`,
            ),
          ),
          TE.chain((compiled) =>
            TE.fromTask(runAll(cwd, config.exampleTimeout)(compiled.entries)),
          ),
          TE.chain((failures) =>
            failures.length === 0
              ? TE.right(undefined)
              : TE.left(failures.join("\n\n")),
          ),
        ),
      (directory) => fileSystem.removeDirectory(directory),
    );
  };
