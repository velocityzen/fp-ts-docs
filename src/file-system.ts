/**
 * The file system that the generator uses. It is a capability, so that tests
 * can use a file system in memory instead.
 *
 * @since 0.1.0
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as NodePath from "node:path";
import * as E from "fp-ts/lib/Either.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { pipe } from "fp-ts/lib/function.js";
import { AsyncIterableEither as AIE } from "fp-ts-iterators";

/**
 * A file to write. `overwrite: false` keeps a file that already exists, as
 * docs-ts does for `index.md`.
 *
 * @category model
 * @since 0.1.0
 */
export interface File {
  readonly path: string;
  readonly content: string;
  readonly overwrite: boolean;
}

/**
 * A file to write. `overwrite: false` keeps a file that already exists.
 *
 * @category constructors
 * @since 0.1.0
 */
export const File = (
  path: string,
  content: string,
  overwrite: boolean,
): File => ({ path, content, overwrite });

/**
 * All the file operations of the generator. Each operation is a `TaskEither`
 * whose error is a message, so that a test can supply its own file system.
 *
 * @category model
 * @since 0.1.0
 */
export interface FileSystem {
  readonly readFile: (path: string) => TE.TaskEither<string, string>;
  readonly writeFile: (
    path: string,
    content: string,
  ) => TE.TaskEither<string, void>;
  readonly exists: (path: string) => TE.TaskEither<string, boolean>;
  /** Deletes the files that match a glob, relative to `cwd`. */
  readonly remove: (
    cwd: string,
    pattern: string,
  ) => TE.TaskEither<string, void>;
  /** Deletes a directory and its contents. */
  readonly removeDirectory: (path: string) => TE.TaskEither<string, void>;
  /**
   * Creates a new directory in the temporary directory of the system, and returns
   * its real path.
   */
  readonly makeTemporaryDirectory: (
    prefix: string,
  ) => TE.TaskEither<string, string>;
  /**
   * Returns the files that match a glob relative to `cwd`, except the files
   * that match the `exclude` globs. The paths are relative and use `/`.
   */
  readonly search: (
    cwd: string,
    pattern: string,
    exclude: ReadonlyArray<string>,
  ) => TE.TaskEither<string, ReadonlyArray<string>>;
}

const message = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

/** One promise-returning call, as a `TaskEither` with the error's message. */
const attempt = <A>(f: () => Promise<A>): TE.TaskEither<string, A> =>
  TE.tryCatch(f, message);

/**
 * Tells whether a relative path matches any of the globs. It ignores leading
 * `./` segments on the path and on each glob, as glob tools do.
 *
 * @category utils
 * @since 0.1.0
 */
export const isExcluded =
  (exclude: ReadonlyArray<string>) =>
  (path: string): boolean => {
    const normalized = toPosix(path).replace(/^(?:\.\/)+/, "");
    return exclude.some((pattern) =>
      NodePath.posix.matchesGlob(
        normalized,
        toPosix(pattern).replace(/^(?:\.\/)+/, ""),
      ),
    );
  };

/**
 * Replaces the path separators of the platform with `/`.
 *
 * @category utils
 * @since 0.1.0
 */
export const toPosix = (path: string): string =>
  path.split(NodePath.sep).join("/");

/**
 * The file system of the machine.
 *
 * @category instances
 * @since 0.1.0
 */
export const nodeFileSystem: FileSystem = {
  readFile: (path) => attempt(() => fs.promises.readFile(path, "utf8")),
  writeFile: (path, content) =>
    pipe(
      attempt(() =>
        fs.promises.mkdir(NodePath.dirname(path), { recursive: true }),
      ),
      TE.chain(() =>
        attempt(() => fs.promises.writeFile(path, content, "utf8")),
      ),
    ),
  exists: (path) =>
    TE.fromEither(E.tryCatch(() => fs.existsSync(path), message)),
  remove: (cwd, pattern) =>
    pipe(
      TE.fromEither(
        E.tryCatch(() => fs.globSync(toPosix(pattern), { cwd }), message),
      ),
      TE.chain(
        TE.traverseSeqArray((file) =>
          attempt(() =>
            fs.promises.rm(NodePath.resolve(cwd, file), { force: true }),
          ),
        ),
      ),
      TE.asUnit,
    ),
  removeDirectory: (path) =>
    attempt(() => fs.promises.rm(path, { recursive: true, force: true })),
  makeTemporaryDirectory: (prefix) =>
    pipe(
      attempt(() => fs.promises.mkdtemp(NodePath.join(os.tmpdir(), prefix))),
      TE.chain((directory) => attempt(() => fs.promises.realpath(directory))),
    ),
  search: (cwd, pattern, exclude) =>
    pipe(
      E.tryCatch(() => fs.globSync(toPosix(pattern), { cwd }), message),
      E.map((files) =>
        pipe(
          files,
          RA.map(toPosix),
          RA.filter((file) => !isExcluded(exclude)(file)),
          RA.sort({
            compare: (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0),
            equals: (a, b) => a === b,
          }),
        ),
      ),
      TE.fromEither,
    ),
};

/** A parallel fold's limit, which must be a whole number of at least 1. */
const parallelLimit = (n: number): number =>
  n >= 1 ? Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER) : 1;

/**
 * Writes the files, `concurrency` at a time, and stops at the first failure.
 * The function rounds `concurrency` down, and the limit is at least 1.
 *
 * @category utils
 * @since 0.1.0
 */
export const writeAll =
  (fileSystem: FileSystem, concurrency: number) =>
  (files: ReadonlyArray<File>): TE.TaskEither<string, void> =>
    pipe(
      AIE.fromIterable<File, string>(files),
      AIE.flatMapTaskEither((file) =>
        fileSystem.writeFile(file.path, file.content),
      ),
      AIE.toArrayPar(parallelLimit(concurrency)),
      TE.map(() => undefined),
    );
