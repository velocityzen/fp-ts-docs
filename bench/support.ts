/**
 * What the benchmarks share: a synthetic library, read, parsed and rendered
 * once, so each benchmark times one stage on the same input.
 */
import * as E from "fp-ts/lib/Either.js";
import { constVoid } from "fp-ts/lib/function.js";
import * as O from "fp-ts/lib/Option.js";
import * as Docs from "../src/docs.ts";
import type {
  Capabilities,
  Environment,
  Rendered,
} from "../src/environment.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import type { Logger } from "../src/logger.ts";
import type * as M from "../src/model.ts";
import { type LibraryOptions, writeLibrary } from "./library.ts";

/** Library sizes: about the size of a small package, and of fp-ts. */
export const SIZES = {
  small: { modules: 8, declarations: 14, examples: 0 },
  large: { modules: 60, declarations: 42, examples: 0 },
} as const satisfies Record<string, LibraryOptions>;

export const silent: Logger = {
  debug: () => constVoid,
  info: () => constVoid,
  warn: () => constVoid,
  error: () => constVoid,
};

/** The value of a `TaskEither`, or a thrown error. */
export const run = async <A>(
  task: () => Promise<E.Either<string, A>>,
): Promise<A> => {
  const result = await task();
  if (E.isLeft(result)) throw new Error(result.left);
  return result.right;
};

export interface Prepared {
  readonly root: string;
  readonly capabilities: Capabilities;
  readonly env: Environment;
  readonly files: ReadonlyArray<string>;
  readonly modules: ReadonlyArray<M.Module>;
  readonly rendered: ReadonlyArray<Rendered>;
}

/** Writes a library and runs every stage once, for the benchmarks' inputs. */
export const prepare = async (options: LibraryOptions): Promise<Prepared> => {
  const root = writeLibrary(options);
  const capabilities: Capabilities = {
    cwd: root,
    fileSystem: nodeFileSystem,
    logger: silent,
  };
  const config = await run(
    Docs.readConfig({ overrides: { outputs: ["html", "markdown", "json"] } })(
      capabilities,
    ),
  );
  const env: Environment = { ...capabilities, config };
  const files = await run(Docs.discover(env));
  const modules = await run(Docs.parse(files)(env));
  const rendered = await run(Docs.render(modules)(env));
  return { root, capabilities, env, files, modules, rendered };
};

/** Every signature of the modules, as the parser produced them. */
export const signatures = (
  modules: ReadonlyArray<M.Module>,
): ReadonlyArray<string> =>
  modules.flatMap((m) => [
    ...m.functions.flatMap((f) => f.signatures),
    ...m.constants.map((c) => c.signature),
    ...m.interfaces.map((i) => i.signature),
    ...m.typeAliases.map((t) => t.signature),
    ...m.exports.map((e) => e.signature),
    ...m.classes.flatMap((c) => [
      c.signature,
      ...[...c.staticMethods, ...c.methods].flatMap(
        (method) => method.signatures,
      ),
      ...c.properties.map((p) => p.signature),
    ]),
  ]);

/** Every description of the modules and their declarations. */
export const descriptions = (
  modules: ReadonlyArray<M.Module>,
): ReadonlyArray<string> =>
  modules.flatMap((m) =>
    [
      m,
      ...m.functions,
      ...m.constants,
      ...m.interfaces,
      ...m.typeAliases,
      ...m.exports,
      ...m.classes,
    ].flatMap((d) => (O.isSome(d.description) ? [d.description.value] : [])),
  );
