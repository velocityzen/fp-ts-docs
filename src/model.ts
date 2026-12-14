/**
 * The documentation model. The parser produces it, and every renderer and
 * check uses it. The model is plain data, so a new renderer or check only has
 * to read it.
 *
 * @since 0.1.0
 */
import * as O from "fp-ts/lib/Option.js";
import * as Ord from "fp-ts/lib/Ord.js";
import { pipe } from "fp-ts/lib/function.js";
import * as S from "fp-ts/lib/string.js";
import type { Comment } from "./comment.ts";

/**
 * Where a declaration is written: a path relative to the project root, with
 * `/` separators, and a line number that starts at 1.
 *
 * @category model
 * @since 0.1.0
 */
export interface Location {
  readonly file: string;
  readonly line: number;
}

/**
 * The code of an `@example` block.
 *
 * @category model
 * @since 0.1.0
 */
export type Example = string;

/**
 * What every documented item has: its name, what its doc comment says, and
 * where it is written.
 *
 * @category model
 * @since 0.1.0
 */
export interface Documentable {
  readonly name: string;
  readonly description: O.Option<string>;
  readonly since: O.Option<string>;
  readonly deprecated: boolean;
  /**
   * What the `@deprecated` tag says, as Markdown, for example what to use
   * instead. It is `None` when the tag has no text, or when there is no tag.
   */
  readonly deprecation: O.Option<string>;
  readonly examples: ReadonlyArray<Example>;
  readonly category: O.Option<string>;
  /** The parsed doc comment, `None` when the declaration has none. */
  readonly comment: O.Option<Comment>;
  readonly location: O.Option<Location>;
}

/**
 * A documented source file and its exported declarations.
 *
 * @category model
 * @since 0.1.0
 */
export interface Module extends Documentable {
  /**
   * The path segments relative to `srcDir`, for example
   * `["data", "Option.ts"]`.
   */
  readonly path: ReadonlyArray<string>;
  /** The path relative to the project root, with `/` separators. */
  readonly file: string;
  readonly classes: ReadonlyArray<Class>;
  readonly interfaces: ReadonlyArray<Interface>;
  readonly functions: ReadonlyArray<Function>;
  readonly typeAliases: ReadonlyArray<TypeAlias>;
  readonly constants: ReadonlyArray<Constant>;
  readonly exports: ReadonlyArray<Export>;
  /**
   * The names that this module imports other source modules under, so that
   * `M.Module` in a signature can link to the right `Module`.
   */
  readonly namespaces: ReadonlyArray<Namespace>;
}

/**
 * A name that a module imports another source module under: `M` in
 * `import * as M from "./model.ts"`, or a namespace that a module re-exports
 * with `export * as`. `target` is that module, relative to `srcDir`.
 *
 * @category model
 * @since 0.1.1
 */
export interface Namespace {
  readonly name: string;
  readonly target: ReadonlyArray<string>;
}

/**
 * An exported class: its declaration with the constructor, and its methods,
 * static methods and properties.
 *
 * @category model
 * @since 0.1.0
 */
export interface Class extends Documentable {
  readonly _tag: "Class";
  readonly signature: string;
  readonly methods: ReadonlyArray<Method>;
  readonly staticMethods: ReadonlyArray<Method>;
  readonly properties: ReadonlyArray<Property>;
}

/**
 * A class method, with a signature for each overload.
 *
 * @category model
 * @since 0.1.0
 */
export interface Method extends Documentable {
  readonly signatures: ReadonlyArray<string>;
}

/**
 * A class property.
 *
 * @category model
 * @since 0.1.0
 */
export interface Property extends Documentable {
  readonly signature: string;
}

/**
 * An exported interface, with its body as written.
 *
 * @category model
 * @since 0.1.0
 */
export interface Interface extends Documentable {
  readonly _tag: "Interface";
  readonly signature: string;
}

/**
 * An exported function, or a `const` that is initialized with one, with a
 * signature for each overload.
 *
 * @category model
 * @since 0.1.0
 */
export interface Function extends Documentable {
  readonly _tag: "Function";
  readonly signatures: ReadonlyArray<string>;
}

/**
 * An exported type alias, as written.
 *
 * @category model
 * @since 0.1.0
 */
export interface TypeAlias extends Documentable {
  readonly _tag: "TypeAlias";
  readonly signature: string;
}

/**
 * An exported `const` that is not a function, with its type.
 *
 * @category model
 * @since 0.1.0
 */
export interface Constant extends Documentable {
  readonly _tag: "Constant";
  readonly signature: string;
}

/**
 * A re-export: `export { a } from "./a"` or, when it has a doc comment,
 * `export * as A from "./A"`. When the re-exported module is one of the
 * documented modules, `target` is that module, relative to `srcDir`.
 *
 * @category model
 * @since 0.1.0
 */
export interface Export extends Documentable {
  readonly _tag: "Export";
  readonly signature: string;
  readonly target: O.Option<ReadonlyArray<string>>;
}

/**
 * Everything that a module page lists, as docs-ts groups it.
 *
 * @category model
 * @since 0.1.0
 */
export type Printable =
  Class | Constant | Export | Function | Interface | TypeAlias;

/**
 * Constructs a `Documentable`. By default, `comment`, `location` and
 * `deprecation` are `None`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Documentable = (
  name: string,
  description: O.Option<string>,
  since: O.Option<string>,
  deprecated: boolean,
  examples: ReadonlyArray<Example>,
  category: O.Option<string>,
  comment: O.Option<Comment> = O.none,
  location: O.Option<Location> = O.none,
  deprecation: O.Option<string> = O.none,
): Documentable => ({
  name,
  description,
  since,
  deprecated,
  deprecation,
  examples,
  category,
  comment,
  location,
});

/**
 * Constructs a `Module`. By default, `namespaces` is empty.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Module = (
  documentable: Documentable,
  path: ReadonlyArray<string>,
  file: string,
  classes: ReadonlyArray<Class>,
  interfaces: ReadonlyArray<Interface>,
  functions: ReadonlyArray<Function>,
  typeAliases: ReadonlyArray<TypeAlias>,
  constants: ReadonlyArray<Constant>,
  exports: ReadonlyArray<Export>,
  namespaces: ReadonlyArray<Namespace> = [],
): Module => ({
  ...documentable,
  path,
  file,
  classes,
  interfaces,
  functions,
  typeAliases,
  constants,
  exports,
  namespaces,
});

/**
 * Constructs a `Namespace`.
 *
 * @category constructors
 * @since 0.1.1
 */
export const Namespace = (
  name: string,
  target: ReadonlyArray<string>,
): Namespace => ({ name, target });

/**
 * Constructs a `Class`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Class = (
  documentable: Documentable,
  signature: string,
  methods: ReadonlyArray<Method>,
  staticMethods: ReadonlyArray<Method>,
  properties: ReadonlyArray<Property>,
): Class => ({
  _tag: "Class",
  ...documentable,
  signature,
  methods,
  staticMethods,
  properties,
});

/**
 * Constructs a `Constant`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Constant = (
  documentable: Documentable,
  signature: string,
): Constant => ({
  _tag: "Constant",
  ...documentable,
  signature,
});

/**
 * Constructs a `Method`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Method = (
  documentable: Documentable,
  signatures: ReadonlyArray<string>,
): Method => ({
  ...documentable,
  signatures,
});

/**
 * Constructs a `Property`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Property = (
  documentable: Documentable,
  signature: string,
): Property => ({
  ...documentable,
  signature,
});

/**
 * Constructs an `Interface`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Interface = (
  documentable: Documentable,
  signature: string,
): Interface => ({
  _tag: "Interface",
  ...documentable,
  signature,
});

/**
 * Constructs a `Function`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Function = (
  documentable: Documentable,
  signatures: ReadonlyArray<string>,
): Function => ({
  _tag: "Function",
  ...documentable,
  signatures,
});

/**
 * Constructs a `TypeAlias`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const TypeAlias = (
  documentable: Documentable,
  signature: string,
): TypeAlias => ({
  _tag: "TypeAlias",
  ...documentable,
  signature,
});

/**
 * Constructs an `Export`.
 *
 * @category constructors
 * @since 0.1.0
 */
export const Export = (
  documentable: Documentable,
  signature: string,
  target: O.Option<ReadonlyArray<string>> = O.none,
): Export => ({ _tag: "Export", ...documentable, signature, target });

/**
 * Orders modules as docs-ts does: by path, compared in lowercase. Two paths
 * that differ only in case, such as `Foo.ts` and `foo.ts`, compare as written.
 * So the order does not depend on the order of the input.
 *
 * @category instances
 * @since 0.1.0
 */
export const ordModule: Ord.Ord<Module> = Ord.getSemigroup<Module>().concat(
  pipe(
    S.Ord,
    Ord.contramap((module: Module) => module.path.join("/").toLowerCase()),
  ),
  pipe(
    S.Ord,
    Ord.contramap((module: Module) => module.path.join("/")),
  ),
);

/**
 * Orders any value that has a name, by that name.
 *
 * @category instances
 * @since 0.1.0
 */
export const ordByName: Ord.Ord<{ readonly name: string }> = pipe(
  S.Ord,
  Ord.contramap(({ name }: { readonly name: string }) => name),
);

/** The extension of a TypeScript file: `.ts`, `.tsx`, `.mts`, `.cts`, or a declaration file's `.d.ts`, `.d.mts`, `.d.cts`. */
const TYPESCRIPT_EXTENSION = /\.d\.[cm]?ts$|\.[cm]?tsx?$/;

/**
 * The module's name: its file name without the extension.
 *
 * @category utils
 * @since 0.1.0
 */
export const moduleName = (module: Pick<Module, "path">): string => {
  const last = module.path[module.path.length - 1] ?? "";
  return last.replace(TYPESCRIPT_EXTENSION, "");
};

/**
 * The module's title, as docs-ts prints it: its path under `srcDir`.
 *
 * @category utils
 * @since 0.1.0
 */
export const moduleTitle = (module: Pick<Module, "path">): string =>
  module.path.join("/");

/**
 * Every printable declaration of a module, in docs-ts order.
 *
 * @category utils
 * @since 0.1.0
 */
export const printables = (module: Module): ReadonlyArray<Printable> => [
  ...module.classes,
  ...module.constants,
  ...module.exports,
  ...module.functions,
  ...module.interfaces,
  ...module.typeAliases,
];
