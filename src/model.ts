/**
 * The documentation model: what the parser produces and every renderer and
 * check consumes. It is plain data, so a new renderer or check only needs to
 * read it.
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
 * `/` separators, and a 1-based line.
 *
 * @category model
 * @since 0.1.0
 */
export interface Location {
  readonly file: string;
  readonly line: number;
}

/**
 * @category model
 * @since 0.1.0
 */
export type Example = string;

/**
 * @category model
 * @since 0.1.0
 */
export interface Documentable {
  readonly name: string;
  readonly description: O.Option<string>;
  readonly since: O.Option<string>;
  readonly deprecated: boolean;
  readonly examples: ReadonlyArray<Example>;
  readonly category: O.Option<string>;
  /** The parsed doc comment, `None` when the declaration has none. */
  readonly comment: O.Option<Comment>;
  readonly location: O.Option<Location>;
}

/**
 * @category model
 * @since 0.1.0
 */
export interface Module extends Documentable {
  /** Path segments relative to `srcDir`, e.g. `["data", "Option.ts"]`. */
  readonly path: ReadonlyArray<string>;
  /** Path relative to the project root, with `/` separators. */
  readonly file: string;
  readonly classes: ReadonlyArray<Class>;
  readonly interfaces: ReadonlyArray<Interface>;
  readonly functions: ReadonlyArray<Function>;
  readonly typeAliases: ReadonlyArray<TypeAlias>;
  readonly constants: ReadonlyArray<Constant>;
  readonly exports: ReadonlyArray<Export>;
}

/**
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
 * @category model
 * @since 0.1.0
 */
export interface Method extends Documentable {
  readonly signatures: ReadonlyArray<string>;
}

/**
 * @category model
 * @since 0.1.0
 */
export interface Property extends Documentable {
  readonly signature: string;
}

/**
 * @category model
 * @since 0.1.0
 */
export interface Interface extends Documentable {
  readonly _tag: "Interface";
  readonly signature: string;
}

/**
 * @category model
 * @since 0.1.0
 */
export interface Function extends Documentable {
  readonly _tag: "Function";
  readonly signatures: ReadonlyArray<string>;
}

/**
 * @category model
 * @since 0.1.0
 */
export interface TypeAlias extends Documentable {
  readonly _tag: "TypeAlias";
  readonly signature: string;
}

/**
 * @category model
 * @since 0.1.0
 */
export interface Constant extends Documentable {
  readonly _tag: "Constant";
  readonly signature: string;
}

/**
 * A re-export: `export { a } from "./a"` or, when it has a doc comment,
 * `export * as A from "./A"`. `target` is the re-exported module, relative to
 * `srcDir`, when it is one of the documented modules.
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
 * Everything a module page lists, as docs-ts groups it.
 *
 * @category model
 * @since 0.1.0
 */
export type Printable =
  Class | Constant | Export | Function | Interface | TypeAlias;

/**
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
): Documentable => ({
  name,
  description,
  since,
  deprecated,
  examples,
  category,
  comment,
  location,
});

/**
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
});

/**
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
 * @category constructors
 * @since 0.1.0
 */
export const Export = (
  documentable: Documentable,
  signature: string,
  target: O.Option<ReadonlyArray<string>> = O.none,
): Export => ({ _tag: "Export", ...documentable, signature, target });

/**
 * Modules in docs-ts order: by path, ignoring case.
 *
 * @category instances
 * @since 0.1.0
 */
export const ordModule: Ord.Ord<Module> = pipe(
  S.Ord,
  Ord.contramap((module: Module) => module.path.join("/").toLowerCase()),
);

/**
 * @category instances
 * @since 0.1.0
 */
export const ordByName: Ord.Ord<{ readonly name: string }> = pipe(
  S.Ord,
  Ord.contramap(({ name }: { readonly name: string }) => name),
);

/**
 * The module's name: its file name without the extension.
 *
 * @category utils
 * @since 0.1.0
 */
export const moduleName = (module: Pick<Module, "path">): string => {
  const last = module.path[module.path.length - 1] ?? "";
  return last.replace(/\.d\.ts$|\.[cm]?tsx?$/, "");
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
