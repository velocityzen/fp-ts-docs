/**
 * Everything that touches the TypeScript compiler API lives here, so moving
 * to another compiler version changes one module.
 *
 * @since 0.1.0
 */
import * as NodePath from "node:path";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import { pipe } from "fp-ts/lib/function.js";
import ts from "typescript";

export {
  /**
   * The TypeScript compiler API this package uses, so callers work with the same version.
   *
   * @since 0.1.0
   */
  ts,
};

/**
 * @category model
 * @since 0.1.0
 */
export interface Project {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
}

const host: ts.FormatDiagnosticsHost = {
  getCanonicalFileName: (f) => f,
  getCurrentDirectory: () => process.cwd(),
  getNewLine: () => "\n",
};

/**
 * @category utils
 * @since 0.1.0
 */
export const formatDiagnostics = (
  diagnostics: ReadonlyArray<ts.Diagnostic>,
): string => ts.formatDiagnostics(diagnostics, host).trimEnd();

// Settings that make sense for a build but not for reading or checking docs.
const buildOnlyOptions = [
  "outDir",
  "outFile",
  "rootDir",
  "declarationDir",
  "declaration",
  "declarationMap",
  "emitDeclarationOnly",
  "composite",
  "incremental",
  "tsBuildInfoFile",
  "sourceMap",
  "inlineSourceMap",
  "noEmit",
  "plugins",
] as const;

/**
 * Compiler options: the project's tsconfig when it exists (minus its output
 * settings), then `overrides` in tsconfig JSON form.
 *
 * @category constructors
 * @since 0.1.0
 */
export const compilerOptions = (
  cwd: string,
  tsconfig: string,
  fallback: Readonly<Record<string, unknown>>,
  overrides: Readonly<Record<string, unknown>>,
): E.Either<string, ts.CompilerOptions> => {
  const path = NodePath.resolve(cwd, tsconfig);
  const base: E.Either<string, ts.CompilerOptions> = ts.sys.fileExists(path)
    ? pipe(
        ts.readConfigFile(path, (file) => ts.sys.readFile(file)),
        ({ config, error }) =>
          error !== undefined
            ? E.left(formatDiagnostics([error]))
            : E.right(config),
        E.chain((config) => {
          const parsed = ts.parseJsonConfigFileContent(
            config,
            ts.sys,
            NodePath.dirname(path),
            undefined,
            path,
          );
          const errors = parsed.errors.filter((d) => d.code !== 18003); // "No inputs were found" is fine here
          return errors.length > 0
            ? E.left(formatDiagnostics(errors))
            : E.right(parsed.options);
        }),
        E.map((options) => {
          const copy: ts.CompilerOptions = { ...options };
          for (const key of buildOnlyOptions) Reflect.deleteProperty(copy, key);
          return copy;
        }),
      )
    : convert(cwd, fallback);
  return pipe(
    base,
    E.chain((options) =>
      pipe(
        convert(cwd, overrides),
        E.map((extra) => ({ ...options, ...extra })),
      ),
    ),
  );
};

const convert = (
  cwd: string,
  json: Readonly<Record<string, unknown>>,
): E.Either<string, ts.CompilerOptions> => {
  const { options, errors } = ts.convertCompilerOptionsFromJson(json, cwd);
  return errors.length > 0
    ? E.left(formatDiagnostics(errors))
    : E.right(options);
};

/**
 * Declaration files one program parsed, for the next programs of a run to
 * reuse: the type libraries are most of what a program parses, and they do
 * not change while the documentation is generated.
 *
 * @category model
 * @since 0.1.0
 */
export interface SourceFiles {
  readonly byKey: Map<string, ts.SourceFile>;
}

/**
 * @category constructors
 * @since 0.1.0
 */
export const sourceFiles = (): SourceFiles => ({ byKey: new Map() });

/**
 * A file is shared only between programs that would parse and bind it the
 * same: the same language version, module format and JSDoc parsing, and the
 * same treatment of const enums, the one binder setting a declaration file
 * depends on.
 */
const sharingKey = (
  fileName: string,
  settings: ts.ScriptTarget | ts.CreateSourceFileOptions,
  options: ts.CompilerOptions,
): string => {
  const { languageVersion, impliedNodeFormat, jsDocParsingMode } =
    typeof settings === "object"
      ? settings
      : {
          languageVersion: settings,
          impliedNodeFormat: undefined,
          jsDocParsingMode: undefined,
        };
  return [
    fileName,
    languageVersion,
    impliedNodeFormat,
    jsDocParsingMode,
    options.preserveConstEnums,
    options.isolatedModules,
    options.verbatimModuleSyntax,
  ].join("\0");
};

/** A host that takes declaration files from `shared`, and adds the ones it parses. */
const sharing = (
  host: ts.CompilerHost,
  options: ts.CompilerOptions,
  shared: SourceFiles | undefined,
): ts.CompilerHost =>
  shared === undefined
    ? host
    : {
        ...host,
        getSourceFile: (
          fileName,
          settings,
          onError,
          shouldCreateNewSourceFile,
        ) => {
          const key = sharingKey(fileName, settings, options);
          const existing =
            shouldCreateNewSourceFile === true
              ? undefined
              : shared.byKey.get(key);
          if (existing !== undefined) return existing;
          const sourceFile = host.getSourceFile(
            fileName,
            settings,
            onError,
            shouldCreateNewSourceFile,
          );
          if (sourceFile?.isDeclarationFile === true)
            shared.byKey.set(key, sourceFile);
          return sourceFile;
        },
      };

/**
 * @category constructors
 * @since 0.1.0
 */
export const createProject = (
  rootNames: ReadonlyArray<string>,
  options: ts.CompilerOptions,
  compilerHost?: ts.CompilerHost,
  shared?: SourceFiles,
): Project => {
  const programOptions = { ...options, noEmit: true };
  const host = sharing(
    compilerHost ?? ts.createCompilerHost(programOptions),
    programOptions,
    shared,
  );
  const program = ts.createProgram({
    rootNames,
    options: programOptions,
    host,
  });
  return { program, checker: program.getTypeChecker() };
};

/**
 * A compiler message, positioned in a file when it has one (0-based line and
 * column).
 *
 * @category model
 * @since 0.1.0
 */
export interface Problem {
  readonly file: O.Option<string>;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/**
 * One emitted file and the source files it came from.
 *
 * @category model
 * @since 0.1.0
 */
export interface Output {
  readonly fileName: string;
  readonly text: string;
  readonly sources: ReadonlyArray<string>;
}

const toPosix = (path: string): string => path.replace(/\\/g, "/");

const problem = (diagnostic: ts.Diagnostic): Problem => {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  if (diagnostic.file === undefined || diagnostic.start === undefined) {
    return { file: O.none, line: 0, column: 0, message };
  }
  const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(
    diagnostic.start,
  );
  return {
    file: O.some(toPosix(diagnostic.file.fileName)),
    line,
    column: character,
    message,
  };
};

/**
 * Type-checks and emits a program in memory. `virtual` adds source files
 * that exist only here, keyed by absolute path. Nothing is written: the
 * outputs come back with the files they were emitted from. Declaration files
 * come from `shared` when an earlier program parsed them.
 *
 * @category constructors
 * @since 0.1.0
 */
export const emitProgram = (
  options: ts.CompilerOptions,
  virtual: ReadonlyMap<string, string>,
  shared?: SourceFiles,
): {
  readonly problems: ReadonlyArray<Problem>;
  readonly outputs: ReadonlyArray<Output>;
} => {
  const files = new Map(
    [...virtual].map(([path, text]) => [toPosix(path), text] as const),
  );
  const base = sharing(ts.createCompilerHost(options), options, shared);
  const host: ts.CompilerHost = {
    ...base,
    getSourceFile: (fileName, languageVersion, ...rest) => {
      const text = files.get(toPosix(fileName));
      return text === undefined
        ? base.getSourceFile(fileName, languageVersion, ...rest)
        : ts.createSourceFile(fileName, text, languageVersion, true);
    },
    fileExists: (fileName) =>
      files.has(toPosix(fileName)) || base.fileExists(fileName),
    readFile: (fileName) =>
      files.get(toPosix(fileName)) ?? base.readFile(fileName),
  };
  const program = ts.createProgram({
    rootNames: [...files.keys()],
    options,
    host,
  });
  const outputs: Array<Output> = [];
  const emitted = program.emit(
    undefined,
    (fileName, text, _bom, _onError, sources) => {
      outputs.push({
        fileName,
        text,
        sources: (sources ?? []).map((source) => toPosix(source.fileName)),
      });
    },
  );
  const problems = [
    ...ts.getPreEmitDiagnostics(program),
    ...emitted.diagnostics,
  ]
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
    .map(problem);
  return { problems, outputs };
};

// -------------------------------------------------------------------------------------
// source text
// -------------------------------------------------------------------------------------

/**
 * The text of a node without its leading trivia. Lines after the first lose
 * the indentation of the node's first line, so a class member reads as if it
 * were written at the top level.
 *
 * @category utils
 * @since 0.1.0
 */
export const nodeText = (node: ts.Node, end?: number): string => {
  const sourceFile = node.getSourceFile();
  const start = node.getStart(sourceFile);
  const text = sourceFile.text.slice(start, end ?? node.getEnd());
  const column = sourceFile.getLineAndCharacterOfPosition(start).character;
  if (column === 0) return text;
  const indent = new RegExp(`^[ \\t]{0,${column}}`);
  return text
    .split("\n")
    .map((line, i) => (i === 0 ? line : line.replace(indent, "")))
    .join("\n");
};

/**
 * @category utils
 * @since 0.1.0
 */
export const location = (
  node: ts.Node,
  cwd: string,
): { readonly file: string; readonly line: number } => {
  const sourceFile = node.getSourceFile();
  const { line } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return {
    file: NodePath.relative(cwd, sourceFile.fileName)
      .split(NodePath.sep)
      .join("/"),
    line: line + 1,
  };
};

/**
 * The comments written before a node, in order.
 *
 * @category utils
 * @since 0.1.0
 */
export const leadingComments = (node: ts.Node): ReadonlyArray<string> => {
  const text = node.getSourceFile().text;
  return pipe(
    ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [],
    RA.map((range) => text.slice(range.pos, range.end)),
  );
};

const isDocComment = (comment: string): boolean =>
  comment.startsWith("/**") && comment !== "/**/";

/**
 * The doc comment of a declaration: the last `/** *\/` before it, as ts-morph's
 * `getJsDocs()` gave docs-ts.
 *
 * @category utils
 * @since 0.1.0
 */
export const docComment = (node: ts.Node): O.Option<string> =>
  pipe(leadingComments(node), RA.filter(isDocComment), RA.last);

/**
 * The first doc comment before a node: the module documentation when the node
 * is the file's first statement.
 *
 * @category utils
 * @since 0.1.0
 */
export const firstDocComment = (node: ts.Node): O.Option<string> =>
  pipe(leadingComments(node), RA.findFirst(isDocComment));

// -------------------------------------------------------------------------------------
// types
// -------------------------------------------------------------------------------------

/** ts-morph's default flags, which docs-ts printed types with. */
const typeFormatFlags: ts.TypeFormatFlags =
  ts.TypeFormatFlags.UseTypeOfFunction |
  ts.TypeFormatFlags.NoTruncation |
  ts.TypeFormatFlags.UseFullyQualifiedType |
  ts.TypeFormatFlags.WriteTypeArgumentsOfSignature;

/**
 * Removes `import("...").` qualifiers from printed types.
 *
 * @category utils
 * @since 0.1.0
 */
export const stripImportTypes = (s: string): string =>
  s.replace(/import\("((?!").)*"\)./g, "");

/**
 * A type as printed from `node`, or TypeScript's message when it throws while
 * working it out or printing it. Its printer asserts on some trees it
 * recovered from errors, such as an index signature without a type
 * (`{ [k: string] }`), which isn't a syntax error.
 */
const printType = (
  checker: ts.TypeChecker,
  node: ts.Node,
  type: () => ts.Type,
): E.Either<string, string> =>
  E.tryCatch(
    () => stripImportTypes(checker.typeToString(type(), node, typeFormatFlags)),
    (error) => (error instanceof Error ? error.message : String(error)),
  );

/**
 * The printed type of a node, as seen from the node. `Left` holds
 * TypeScript's message when it fails to print it.
 *
 * @category utils
 * @since 0.1.0
 */
export const typeText = (
  checker: ts.TypeChecker,
  node: ts.Node,
): E.Either<string, string> =>
  printType(checker, node, () => checker.getTypeAtLocation(node));

/**
 * The inferred return type of a function or method written without one.
 * `None` when the declaration has a return type annotation, or is a
 * constructor. `Left` holds TypeScript's message when it fails to print it.
 *
 * @category utils
 * @since 0.1.0
 */
export const inferredReturnType = (
  checker: ts.TypeChecker,
  node: ts.SignatureDeclaration,
): E.Either<string, O.Option<string>> =>
  node.type !== undefined || ts.isConstructorDeclaration(node)
    ? E.right(O.none)
    : pipe(
        O.fromNullable(checker.getSignatureFromDeclaration(node)),
        O.traverse(E.Applicative)((signature) =>
          printType(checker, node, () =>
            checker.getReturnTypeOfSignature(signature),
          ),
        ),
      );

/**
 * @category utils
 * @since 0.1.0
 */
export const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);

/**
 * @category utils
 * @since 0.1.0
 */
export const isExported = (node: ts.Node): boolean =>
  hasModifier(node, ts.SyntaxKind.ExportKeyword);

/**
 * The source file a module specifier points to, when the program has it.
 *
 * @category utils
 * @since 0.1.0
 */
export const resolvedModule = (
  checker: ts.TypeChecker,
  specifier: ts.Expression,
): O.Option<ts.SourceFile> =>
  pipe(
    O.fromNullable(checker.getSymbolAtLocation(specifier)),
    O.chain((symbol) =>
      O.fromNullable(symbol.valueDeclaration ?? symbol.declarations?.[0]),
    ),
    O.filter(ts.isSourceFile),
  );
