/**
 * Reads the documented API of each module into the doc model. The parser only
 * records what the source contains. The rules about what must be documented
 * are in `Checks`.
 *
 * @since 0.1.0
 */
import * as NodePath from "node:path";
import { Iterable as I } from "fp-ts-iterators";
import * as Ap from "fp-ts/lib/Apply.js";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import * as RE from "fp-ts/lib/ReaderEither.js";
import * as RNEA from "fp-ts/lib/ReadonlyNonEmptyArray.js";
import { flow, pipe } from "fp-ts/lib/function.js";
import {
  type Comment,
  getTag,
  getTagValues,
  hasTag,
  parseComment,
} from "./comment.ts";
import * as M from "./model.ts";
import {
  type Project,
  docComment,
  firstDocComment,
  hasModifier,
  inferredReturnType,
  isExported,
  location,
  nodeText,
  resolvedModule,
  ts,
  typeText,
} from "./typescript.ts";

/**
 * What a parser reads: the project directory, the source directory, the file
 * that it parses, and the type checker.
 *
 * @category model
 * @since 0.1.0
 */
export interface ParserEnv {
  readonly cwd: string;
  /** Absolute path of the source directory. */
  readonly srcDir: string;
  readonly sourceFile: ts.SourceFile;
  readonly checker: ts.TypeChecker;
}

/**
 * The problems that a parser found, at least one.
 *
 * @category model
 * @since 0.1.0
 */
export type Errors = RNEA.ReadonlyNonEmptyArray<string>;

/**
 * Reads part of a source file. Parsers collect every error instead of
 * stopping at the first.
 *
 * @category model
 * @since 0.1.0
 */
export interface Parser<A> extends RE.ReaderEither<ParserEnv, Errors, A> {}

const Applicative = RE.getApplicativeReaderValidation(
  RNEA.getSemigroup<string>(),
);
const traverse = RA.traverse(Applicative);
const sequenceS = Ap.sequenceS(Applicative);

const fail = <A = never>(message: string): Parser<A> =>
  RE.left(RNEA.of(message));

/** The source file's path, relative to the project root. */
const filePath = (env: ParserEnv): string =>
  NodePath.relative(env.cwd, env.sourceFile.fileName)
    .split(NodePath.sep)
    .join("/");

// -------------------------------------------------------------------------------------
// comments
// -------------------------------------------------------------------------------------

const emptyComment: Comment = { description: O.none, tags: [] };

/**
 * A tag's `@` and title are never split by unwrapping, so a comment whose text
 * has neither `@internal` nor `@ignore` needs no parse: documented
 * declarations are parsed once, in `documentable`.
 */
const mayHideTag = (text: string): boolean =>
  text.includes("@internal") || text.includes("@ignore");

const shouldIgnore = (comment: O.Option<string>): boolean =>
  pipe(
    comment,
    O.filter(mayHideTag),
    O.map(parseComment),
    O.exists((c) => hasTag("internal")(c) || hasTag("ignore")(c)),
  );

const isDocumented = (node: ts.Node): boolean =>
  !shouldIgnore(docComment(node));

/**
 * The documentable parts of a declaration, from its doc comment.
 *
 * @category parsers
 * @since 0.1.0
 */
export const documentable = (
  name: string,
  comment: O.Option<string>,
  where: O.Option<M.Location> = O.none,
): M.Documentable => {
  const parsed = pipe(comment, O.map(parseComment));
  const c = pipe(
    parsed,
    O.getOrElse(() => emptyComment),
  );
  return M.Documentable(
    name,
    c.description,
    pipe(getTag("since")(c), O.flatten),
    hasTag("deprecated")(c),
    getTagValues("example")(c),
    pipe(getTag("category")(c), O.flatten),
    parsed,
    where,
    pipe(getTag("deprecated")(c), O.flatten),
  );
};

const documentableOf =
  (
    name: string,
    node: ts.Node,
    comment: O.Option<string> = docComment(node),
  ): Parser<M.Documentable> =>
  (env) =>
    E.right(documentable(name, comment, O.some(location(node, env.cwd))));

/**
 * A type TypeScript printed for the declaration `name`. When its printer
 * fails, the failure is reported against the declaration instead of thrown.
 */
const printed =
  <A>(
    name: string,
    node: ts.Node,
    print: (checker: ts.TypeChecker) => E.Either<string, A>,
  ): Parser<A> =>
  (env) =>
    pipe(
      print(env.checker),
      E.mapLeft((message) =>
        RNEA.of(
          `Unable to print the type of ${filePath(env)}#${name} (line ${location(node, env.cwd).line}): TypeScript failed with "${message}"`,
        ),
      ),
    );

// -------------------------------------------------------------------------------------
// statements
// -------------------------------------------------------------------------------------

const statements = (
  refinement: (node: ts.Node) => boolean,
): Parser<ReadonlyArray<ts.Statement>> =>
  RE.asks((env) =>
    pipe(
      env.sourceFile.statements,
      I.filter((s: ts.Statement) => refinement(s) && isExported(s)),
      I.toArray,
    ),
  );

const sortByName = <A extends { readonly name: string }>(
  as: ReadonlyArray<A>,
): ReadonlyArray<A> => pipe(as, RA.sort(M.ordByName));

// -------------------------------------------------------------------------------------
// interfaces
// -------------------------------------------------------------------------------------

const parseInterface = (node: ts.InterfaceDeclaration): Parser<M.Interface> =>
  pipe(
    documentableOf(node.name.text, node),
    RE.map((doc) => M.Interface(doc, nodeText(node))),
  );

/**
 * Parses the exported interfaces and sorts them by name. It leaves out the
 * interfaces that have an `@internal` or `@ignore` tag.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseInterfaces: Parser<ReadonlyArray<M.Interface>> = pipe(
  statements(ts.isInterfaceDeclaration),
  RE.map(RA.filter(isDocumented)),
  RE.chain(traverse((s) => parseInterface(s as ts.InterfaceDeclaration))),
  RE.map(sortByName),
);

// -------------------------------------------------------------------------------------
// type aliases
// -------------------------------------------------------------------------------------

/**
 * Parses the exported type aliases and sorts them by name. It leaves out the
 * type aliases that have an `@internal` or `@ignore` tag.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseTypeAliases: Parser<ReadonlyArray<M.TypeAlias>> = pipe(
  statements(ts.isTypeAliasDeclaration),
  RE.map(RA.filter(isDocumented)),
  RE.chain(
    traverse((s) => {
      const node = s as ts.TypeAliasDeclaration;
      return pipe(
        documentableOf(node.name.text, node),
        RE.map((doc) => M.TypeAlias(doc, nodeText(node))),
      );
    }),
  ),
  RE.map(sortByName),
);

// -------------------------------------------------------------------------------------
// functions
// -------------------------------------------------------------------------------------

/** Declarations of one name: the overloads, then the implementation if any. */
interface Overloads<A extends ts.FunctionLikeDeclaration> {
  readonly name: string;
  readonly declarations: RNEA.ReadonlyNonEmptyArray<A>;
}

/** Groups declarations by name, keeping the order of first appearance. */
const groupOverloads = <A extends ts.FunctionLikeDeclaration>(
  declarations: ReadonlyArray<A>,
  nameOf: (a: A) => O.Option<string>,
): ReadonlyArray<Overloads<A>> => {
  const groups = new Map<string, Array<A>>();
  for (const declaration of declarations) {
    const name = pipe(
      nameOf(declaration),
      O.getOrElse(() => ""),
    );
    groups.set(name, [...(groups.get(name) ?? []), declaration]);
  }
  return pipe(
    [...groups.entries()],
    RA.filterMap(([name, ds]) =>
      pipe(
        RNEA.fromReadonlyArray(ds),
        O.map((declarations) => ({ name, declarations })),
      ),
    ),
  );
};

/** Signatures of a group: every overload, or the implementation when there is none. */
const overloadSignatures = <A extends ts.FunctionLikeDeclaration>(
  group: Overloads<A>,
  print: (a: A) => Parser<string>,
): Parser<ReadonlyArray<string>> => {
  const overloads = group.declarations.filter((d) => d.body === undefined);
  return traverse(print)(
    overloads.length > 0 ? overloads : [RNEA.last(group.declarations)],
  );
};

/** The doc comment of a group: the first overload's, else the implementation's. */
const overloadComment = <A extends ts.FunctionLikeDeclaration>(
  group: Overloads<A>,
): O.Option<string> => docComment(RNEA.head(group.declarations));

/** A declaration's text up to its body. */
const headText = (node: ts.FunctionLikeDeclaration): string =>
  node.body === undefined
    ? nodeText(node)
    : nodeText(node, node.body.getStart()).trimEnd();

/**
 * A declaration's text up to its body, with the inferred return type when
 * none is written: docs-ts printed those signatures without one.
 */
const signatureText =
  (name: string) =>
  (node: ts.FunctionLikeDeclaration): Parser<string> =>
    pipe(
      printed(name, node, (checker) => inferredReturnType(checker, node)),
      RE.map(
        O.match(
          () => headText(node),
          (type) => `${headText(node).replace(/;$/, "")}: ${type}`,
        ),
      ),
    );

const functionSignature =
  (name: string) =>
  (node: ts.FunctionDeclaration): Parser<string> =>
    pipe(
      signatureText(name)(node),
      RE.map((text) =>
        text.replace(/^export function /, "export declare function "),
      ),
    );

const parseFunctionDeclarations: Parser<ReadonlyArray<M.Function>> = pipe(
  statements(ts.isFunctionDeclaration),
  RE.map((ss) =>
    groupOverloads(ss as ReadonlyArray<ts.FunctionDeclaration>, (fd) =>
      pipe(
        O.fromNullable(fd.name),
        O.map((n) => n.text),
      ),
    ),
  ),
  RE.map(RA.filter((group) => !shouldIgnore(overloadComment(group)))),
  RE.chain(
    traverse((group) =>
      group.name.length === 0
        ? (env: ParserEnv) =>
            fail<M.Function>(
              `Missing function name in module ${filePath(env)}`,
            )(env)
        : pipe(
            sequenceS({
              doc: documentableOf(
                group.name,
                RNEA.head(group.declarations),
                overloadComment(group),
              ),
              signatures: overloadSignatures(
                group,
                functionSignature(group.name),
              ),
            }),
            RE.map(({ doc, signatures }) => M.Function(doc, signatures)),
          ),
    ),
  ),
);

/** Top-level `export const` declarations, with their statement. */
const variableDeclarations: Parser<
  ReadonlyArray<{
    readonly statement: ts.VariableStatement;
    readonly declaration: ts.VariableDeclaration;
  }>
> = pipe(
  statements(ts.isVariableStatement),
  RE.map(
    flow(
      I.flatMap((s) =>
        pipe(
          (s as ts.VariableStatement).declarationList.declarations,
          I.map((declaration) => ({
            statement: s as ts.VariableStatement,
            declaration,
          })),
        ),
      ),
      I.filter(
        ({ statement, declaration }) =>
          ts.isIdentifier(declaration.name) &&
          declaration.initializer !== undefined &&
          isDocumented(statement),
      ),
      I.toArray,
    ),
  ),
);

const isFunctionInitializer = (declaration: ts.VariableDeclaration): boolean =>
  declaration.initializer !== undefined &&
  (ts.isArrowFunction(declaration.initializer) ||
    ts.isFunctionExpression(declaration.initializer));

const constSignature = (
  declaration: ts.VariableDeclaration,
): Parser<string> => {
  const name = declaration.name.getText();
  return pipe(
    printed(name, declaration, (checker) => typeText(checker, declaration)),
    RE.map((type) => `export declare const ${name}: ${type}`),
  );
};

/**
 * Parses the function declarations, with their overloads, and the `const`s
 * initialized with a function.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseFunctions: Parser<ReadonlyArray<M.Function>> = pipe(
  sequenceS({
    declarations: parseFunctionDeclarations,
    arrows: pipe(
      variableDeclarations,
      RE.map(
        RA.filter(({ declaration }) => isFunctionInitializer(declaration)),
      ),
      RE.chain(
        traverse(({ statement, declaration }) =>
          pipe(
            sequenceS({
              doc: documentableOf(
                declaration.name.getText(),
                declaration,
                docComment(statement),
              ),
              signature: constSignature(declaration),
            }),
            RE.map(({ doc, signature }) => M.Function(doc, [signature])),
          ),
        ),
      ),
    ),
  }),
  RE.map(({ declarations, arrows }) => [...declarations, ...arrows]),
);

/**
 * Parses the `const`s initialized with any value that is not a function.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseConstants: Parser<ReadonlyArray<M.Constant>> = pipe(
  variableDeclarations,
  RE.map(RA.filter(({ declaration }) => !isFunctionInitializer(declaration))),
  RE.chain(
    traverse(({ statement, declaration }) =>
      pipe(
        sequenceS({
          doc: documentableOf(
            declaration.name.getText(),
            declaration,
            docComment(statement),
          ),
          signature: constSignature(declaration),
        }),
        RE.map(({ doc, signature }) => M.Constant(doc, signature)),
      ),
    ),
  ),
);

// -------------------------------------------------------------------------------------
// classes
// -------------------------------------------------------------------------------------

const isPrivate = (member: ts.ClassElement): boolean =>
  hasModifier(member, ts.SyntaxKind.PrivateKeyword) ||
  (member.name !== undefined && ts.isPrivateIdentifier(member.name));

const isStatic = (member: ts.ClassElement): boolean =>
  hasModifier(member, ts.SyntaxKind.StaticKeyword);

const parseMethods = (
  className: string,
  members: ReadonlyArray<ts.MethodDeclaration>,
): Parser<ReadonlyArray<M.Method>> =>
  pipe(
    groupOverloads(members, (m) => O.some(m.name.getText())),
    RA.filter((group) => !shouldIgnore(overloadComment(group))),
    traverse((group) =>
      pipe(
        sequenceS({
          doc: documentableOf(
            group.name,
            RNEA.head(group.declarations),
            overloadComment(group),
          ),
          signatures: overloadSignatures(group, signatureText(group.name)),
        }),
        RE.map(({ doc, signatures }) =>
          M.Method({ ...doc, name: group.name }, signatures),
        ),
      ),
    ),
    RE.mapLeft(RNEA.map((e) => `${e} (class ${className})`)),
  );

const parseProperty = (node: ts.PropertyDeclaration): Parser<M.Property> => {
  const name = node.name.getText();
  const readonly = hasModifier(node, ts.SyntaxKind.ReadonlyKeyword)
    ? "readonly "
    : "";
  return pipe(
    sequenceS({
      doc: documentableOf(name, node),
      type: printed(name, node, (checker) => typeText(checker, node)),
    }),
    RE.map(({ doc, type }) => M.Property(doc, `${readonly}${name}: ${type}`)),
  );
};

const classSignature = (name: string, node: ts.ClassDeclaration): string => {
  const typeParameters =
    node.typeParameters === undefined || node.typeParameters.length === 0
      ? ""
      : `<${node.typeParameters.map((p) => p.name.text).join(", ")}>`;
  const constructors = node.members.filter(ts.isConstructorDeclaration);
  const overloads = constructors.filter((c) => c.body === undefined);
  return pipe(
    RA.head(overloads.length > 0 ? overloads : constructors),
    O.match(
      () => `export declare class ${name}${typeParameters}`,
      (c) => `export declare class ${name}${typeParameters} { ${headText(c)} }`,
    ),
  );
};

const parseClass =
  (node: ts.ClassDeclaration): Parser<M.Class> =>
  (env) => {
    if (node.name === undefined)
      return E.left(RNEA.of(`Missing class name in module ${filePath(env)}`));
    const name = node.name.text;
    const members = node.members.filter((m) => !isPrivate(m));
    const methods = members.filter(ts.isMethodDeclaration);
    return pipe(
      sequenceS({
        doc: documentableOf(name, node),
        methods: parseMethods(
          name,
          methods.filter((m) => !isStatic(m)),
        ),
        staticMethods: parseMethods(
          name,
          methods.filter((m) => isStatic(m)),
        ),
        properties: pipe(
          members
            .filter(ts.isPropertyDeclaration)
            .filter((p) => !isStatic(p) && isDocumented(p)),
          traverse(parseProperty),
          RE.mapLeft(RNEA.map((e) => `${e} (class ${name})`)),
        ),
      }),
      RE.map(({ doc, methods, staticMethods, properties }) =>
        M.Class(
          doc,
          classSignature(name, node),
          methods,
          staticMethods,
          properties,
        ),
      ),
    )(env);
  };

/**
 * Parses the exported classes, with their methods and properties, and sorts
 * them by name. It leaves out the classes that have an `@internal` or
 * `@ignore` tag.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseClasses: Parser<ReadonlyArray<M.Class>> = pipe(
  statements(ts.isClassDeclaration),
  RE.map(RA.filter(isDocumented)),
  RE.chain(traverse((s) => parseClass(s as ts.ClassDeclaration))),
  RE.map(sortByName),
);

// -------------------------------------------------------------------------------------
// exports
// -------------------------------------------------------------------------------------

const modulePath = (
  env: ParserEnv,
  file: ts.SourceFile,
): O.Option<ReadonlyArray<string>> => {
  const relative = NodePath.relative(env.srcDir, file.fileName);
  return relative.startsWith("..") || NodePath.isAbsolute(relative)
    ? O.none
    : O.some(relative.split(NodePath.sep));
};

const exportTarget = (
  env: ParserEnv,
  node: ts.ExportDeclaration,
): O.Option<ReadonlyArray<string>> =>
  pipe(
    O.fromNullable(node.moduleSpecifier),
    O.chain((specifier) => resolvedModule(env.checker, specifier)),
    O.chain((file) => modulePath(env, file)),
  );

const isValue = (
  checker: ts.TypeChecker,
  specifier: ts.ExportSpecifier,
): boolean =>
  pipe(
    O.fromNullable(checker.getSymbolAtLocation(specifier.name)),
    O.map((symbol) =>
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol,
    ),
    O.exists((symbol) => (symbol.flags & ts.SymbolFlags.Value) !== 0),
  );

const parseExportSpecifier =
  (
    declaration: ts.ExportDeclaration,
    specifier: ts.ExportSpecifier,
  ): Parser<O.Option<M.Export>> =>
  (env) => {
    const name = specifier.name.text;
    // docs-ts reads the comment before the specifier; a declaration with one
    // specifier may carry it before `export` instead.
    const single =
      declaration.exportClause !== undefined &&
      ts.isNamedExports(declaration.exportClause) &&
      declaration.exportClause.elements.length === 1;
    const comment = pipe(
      firstDocComment(specifier),
      O.alt(() => (single ? docComment(declaration) : O.none)),
    );
    if (shouldIgnore(comment)) return E.right(O.none);
    const signature: Parser<string> =
      declaration.isTypeOnly ||
      specifier.isTypeOnly ||
      !isValue(env.checker, specifier)
        ? RE.right(`export type { ${nodeText(specifier)} }`)
        : pipe(
            printed(name, specifier, (checker) => typeText(checker, specifier)),
            RE.map((type) => `export declare const ${name}: ${type}`),
          );
    return pipe(
      signature(env),
      E.map((text) =>
        O.some(
          M.Export(
            documentable(name, comment, O.some(location(specifier, env.cwd))),
            text,
            exportTarget(env, declaration),
          ),
        ),
      ),
    );
  };

const parseExportDeclaration =
  (node: ts.ExportDeclaration): Parser<ReadonlyArray<M.Export>> =>
  (env) => {
    const clause = node.exportClause;
    if (clause === undefined) return E.right([]);
    if (ts.isNamespaceExport(clause)) {
      // `export * as A from "./A"`: documented when it has a comment, which
      // docs-ts skipped.
      const comment = docComment(node);
      if (O.isNone(comment) || shouldIgnore(comment)) return E.right([]);
      return E.right([
        M.Export(
          documentable(
            clause.name.text,
            comment,
            O.some(location(node, env.cwd)),
          ),
          nodeText(node),
          exportTarget(env, node),
        ),
      ]);
    }
    return pipe(
      clause.elements,
      traverse((specifier) => parseExportSpecifier(node, specifier)),
      RE.map(RA.compact),
    )(env);
  };

/**
 * Parses the exports: `export { a } from "./a"`, `export { a }` and a
 * documented `export * as A`.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseExports: Parser<ReadonlyArray<M.Export>> = pipe(
  RE.asks((env: ParserEnv) =>
    env.sourceFile.statements.filter(ts.isExportDeclaration),
  ),
  RE.chain(traverse(parseExportDeclaration)),
  RE.map(RA.flatten),
);

// -------------------------------------------------------------------------------------
// namespaces
// -------------------------------------------------------------------------------------

const importedNames = (
  statement: ts.Statement,
): ReadonlyArray<ts.Identifier> => {
  if (!ts.isImportDeclaration(statement)) return [];
  const bindings = statement.importClause?.namedBindings;
  if (bindings === undefined) return [];
  return ts.isNamespaceImport(bindings)
    ? [bindings.name]
    : bindings.elements.map((element) => element.name);
};

/** The source file a name stands for, when it is an alias of a whole module. */
const aliasedModule = (
  checker: ts.TypeChecker,
  name: ts.Identifier,
): O.Option<ts.SourceFile> =>
  pipe(
    O.fromNullable(checker.getSymbolAtLocation(name)),
    O.filter((symbol) => (symbol.flags & ts.SymbolFlags.Alias) !== 0),
    O.map((symbol) => checker.getAliasedSymbol(symbol)),
    O.chain((symbol) =>
      O.fromNullable(symbol.valueDeclaration ?? symbol.declarations?.[0]),
    ),
    O.filter(ts.isSourceFile),
  );

/**
 * The names under which the module imports other source modules. This
 * includes `M` in `import * as M from "./model.ts"`, and namespaces imported
 * from a module that re-exports them with `export * as`. It leaves out the
 * modules outside `srcDir`, which includes packages.
 *
 * @category parsers
 * @since 0.1.1
 */
export const parseNamespaces: Parser<ReadonlyArray<M.Namespace>> = RE.asks(
  (env: ParserEnv) =>
    pipe(
      env.sourceFile.statements,
      RA.flatMap(importedNames),
      RA.filterMap((name) =>
        pipe(
          aliasedModule(env.checker, name),
          O.chain((file) => modulePath(env, file)),
          O.filter((target) => !target.includes("node_modules")),
          O.map((target) => M.Namespace(name.text, target)),
        ),
      ),
    ),
);

// -------------------------------------------------------------------------------------
// modules
// -------------------------------------------------------------------------------------

/**
 * The module's own documentation: the first doc comment of the file.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseModuleDocumentation: Parser<M.Documentable> = RE.asks(
  (env) => {
    const path = filePath(env);
    const name = M.moduleName({ path: [NodePath.posix.basename(path)] });
    return pipe(
      RA.head(env.sourceFile.statements),
      O.chain(firstDocComment),
      (comment) => documentable(name, comment, O.some({ file: path, line: 1 })),
    );
  },
);

/**
 * The whole module: its documentation and every documented export.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseModule: Parser<M.Module> = pipe(
  sequenceS({
    documentation: parseModuleDocumentation,
    interfaces: parseInterfaces,
    functions: parseFunctions,
    typeAliases: parseTypeAliases,
    classes: parseClasses,
    constants: parseConstants,
    exports: parseExports,
    namespaces: parseNamespaces,
  }),
  RE.chainW((parts) =>
    RE.asks((env: ParserEnv) => {
      const file = filePath(env);
      return M.Module(
        parts.documentation,
        NodePath.relative(env.srcDir, env.sourceFile.fileName).split(
          NodePath.sep,
        ),
        file,
        parts.classes,
        parts.interfaces,
        parts.functions,
        parts.typeAliases,
        parts.constants,
        parts.exports,
        parts.namespaces,
      );
    }),
  ),
);

/**
 * Parses the files of a project at the given absolute paths. It leaves out
 * deprecated modules, as docs-ts does.
 *
 * @category parsers
 * @since 0.1.0
 */
export const parseFiles = (
  project: Project,
  cwd: string,
  srcDir: string,
  files: ReadonlyArray<string>,
): E.Either<Errors, ReadonlyArray<M.Module>> =>
  pipe(
    files,
    RA.traverse(E.getApplicativeValidation(RNEA.getSemigroup<string>()))(
      (file) =>
        pipe(
          O.fromNullable(project.program.getSourceFile(file)),
          E.fromOption(() => RNEA.of(`Unable to locate file: ${file}`)),
          E.chain((sourceFile) =>
            parseModule({
              cwd,
              srcDir: NodePath.resolve(cwd, srcDir),
              sourceFile,
              checker: project.checker,
            }),
          ),
        ),
    ),
    E.map(
      flow(
        RA.filter((module) => !module.deprecated),
        RA.sort(M.ordModule),
      ),
    ),
  );
