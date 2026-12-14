/**
 * The stages of the whole run. In order, they read `package.json` and the
 * configuration, find the modules, parse them, check them, run their examples,
 * render each selected output and write it. Each stage is a `ReaderTaskEither`
 * over the injected capabilities, so each stage can run on its own, for
 * example in a test.
 *
 * @since 0.1.0
 */
import * as NodePath from "node:path";
import * as E from "fp-ts/lib/Either.js";
import * as IO from "fp-ts/lib/IO.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { pipe } from "fp-ts/lib/function.js";
import * as Checks from "./checks.ts";
import * as Config from "./config.ts";
import type {
  Capabilities,
  Environment,
  Rendered,
  Renderer,
} from "./environment.ts";
import { checkExamples, concurrency } from "./examples.ts";
import { type File, writeAll } from "./file-system.ts";
import * as Html from "./html.ts";
import * as Json from "./json.ts";
import * as Markdown from "./markdown.ts";
import type * as M from "./model.ts";
import { parseFiles } from "./parser.ts";
import { compilerOptions, createProject, sourceFiles } from "./typescript.ts";

/**
 * A stage that runs before the configuration is known.
 *
 * @category model
 * @since 0.1.0
 */
export interface Program<A> extends RTE.ReaderTaskEither<
  Capabilities,
  string,
  A
> {}

/**
 * A stage that needs the configuration.
 *
 * @category model
 * @since 0.1.0
 */
export interface Stage<A> extends RTE.ReaderTaskEither<
  Environment,
  string,
  A
> {}

/**
 * How `readConfig` and `generate` find the configuration file, and the keys
 * that win over the keys of that file.
 *
 * @category model
 * @since 0.1.0
 */
export interface Options {
  /** The path of the configuration file, absolute or relative to `cwd`. The default is `fp-ts-docs.json`, or `docs-ts.json` when `fp-ts-docs.json` does not exist. */
  readonly config?: string;
  /** Keys that win over the keys of the configuration file. A key set to `undefined` keeps the value of the file. The command line puts its command-line options here. */
  readonly overrides?: Config.ConfigFile;
}

/**
 * The renderer of each output.
 *
 * @category model
 * @since 0.1.0
 */
export const renderers: Readonly<Record<Config.Output, Renderer>> = {
  html: Html.renderer,
  markdown: Markdown.renderer,
  json: Json.renderer,
};

/**
 * What a run did.
 *
 * @category model
 * @since 0.1.0
 */
export interface Summary {
  readonly config: Config.Config;
  readonly modules: ReadonlyArray<M.Module>;
  readonly written: ReadonlyArray<string>;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// -------------------------------------------------------------------------------------
// configuration
// -------------------------------------------------------------------------------------

const readJson =
  (path: string): Program<unknown> =>
  ({ fileSystem }) =>
    pipe(
      fileSystem.readFile(path),
      TE.chainEitherK((text) =>
        E.tryCatch(
          (): unknown => JSON.parse(text),
          (error) => `Unable to parse ${path}: ${errorMessage(error)}`,
        ),
      ),
    );

/**
 * Reads and decodes the project's `package.json`.
 *
 * @category stages
 * @since 0.1.0
 */
export const readPackageJson: Program<Config.PackageJson> = (capabilities) =>
  pipe(
    readJson(NodePath.join(capabilities.cwd, "package.json"))(capabilities),
    TE.chainEitherK(Config.decodePackageJson),
  );

const CONFIG_FILES = ["fp-ts-docs.json", "docs-ts.json"] as const;

const findConfigFile =
  (explicit: string | undefined): Program<string | undefined> =>
  ({ cwd, fileSystem }) => {
    if (explicit !== undefined) return TE.right(explicit);
    return pipe(
      CONFIG_FILES,
      RA.reduce(
        TE.right<string, string | undefined>(undefined),
        (found, name) =>
          pipe(
            found,
            TE.chain((path) =>
              path !== undefined
                ? TE.right(path)
                : pipe(
                    fileSystem.exists(NodePath.join(cwd, name)),
                    TE.map((exists) => (exists ? name : undefined)),
                  ),
            ),
          ),
      ),
    );
  };

const readConfigFile =
  (name: string | undefined): Program<Config.ConfigFile> =>
  (capabilities) => {
    const { cwd, logger } = capabilities;
    if (name === undefined) {
      return pipe(
        TE.fromIO(
          logger.info("No configuration file found, using the defaults"),
        ),
        TE.map(() => ({})),
      );
    }
    return pipe(
      TE.fromIO(logger.info(`Reading ${name}`)),
      TE.chain(() => readJson(NodePath.resolve(cwd, name))(capabilities)),
      TE.chainFirstIOK((json) => {
        const unknown = Config.unknownKeys(json);
        return unknown.length === 0
          ? IO.of(undefined)
          : logger.warn(
              `Unknown keys in ${name}, ignored: ${unknown.join(", ")}`,
            );
      }),
      TE.chainEitherK((json) =>
        pipe(
          Config.decode(json),
          E.mapLeft((error) => `Invalid ${name}:\n${error}`),
        ),
      ),
    );
  };

/**
 * Reads the configuration: the defaults from `package.json`, then the
 * configuration file, then `overrides`.
 *
 * @category stages
 * @since 0.1.0
 */
export const readConfig = (options: Options = {}): Program<Config.Config> =>
  pipe(
    RTE.Do,
    RTE.apS("pkg", readPackageJson),
    RTE.apS(
      "file",
      pipe(findConfigFile(options.config), RTE.chain(readConfigFile)),
    ),
    // The overrides go over the resolved file, so that an override set to
    // `undefined` keeps the value of the file.
    RTE.map(({ pkg, file }) =>
      pipe(
        Config.getDefaultConfig(pkg),
        (defaults) => Config.resolve(defaults, file),
        (config) => Config.resolve(config, options.overrides ?? {}),
      ),
    ),
  );

// -------------------------------------------------------------------------------------
// modules
// -------------------------------------------------------------------------------------

/**
 * Finds the modules to document: the files that match `srcDir/**\/*.ts` and do
 * not match `exclude`. It returns their absolute paths.
 *
 * @category stages
 * @since 0.1.0
 */
export const discover: Stage<ReadonlyArray<string>> = ({
  config,
  cwd,
  fileSystem,
}) =>
  pipe(
    fileSystem.search(
      cwd,
      NodePath.posix.join(config.srcDir, "**", "*.ts"),
      config.exclude,
    ),
    TE.filterOrElse(
      (files) => files.length > 0,
      () => `No TypeScript files found in ${config.srcDir}`,
    ),
    TE.map(RA.map((file) => NodePath.join(cwd, file))),
  );

/**
 * Parses the source files, given as absolute paths, into modules. It uses the
 * compiler options of the project's tsconfig, with `parseCompilerOptions` on
 * top. It reports all parse errors together.
 *
 * @category stages
 * @since 0.1.0
 */
export const parse =
  (files: ReadonlyArray<string>): Stage<ReadonlyArray<M.Module>> =>
  ({ config, cwd, logger, sourceFiles: shared }) =>
    pipe(
      TE.fromIO(
        logger.info(
          `Parsing ${files.length} file${files.length === 1 ? "" : "s"}`,
        ),
      ),
      TE.chainEitherK(() =>
        compilerOptions(
          cwd,
          config.tsconfig,
          { strict: true },
          config.parseCompilerOptions,
        ),
      ),
      TE.chainEitherK((options) =>
        pipe(
          parseFiles(
            createProject(files, options, undefined, shared),
            cwd,
            config.srcDir,
            files,
          ),
          E.mapLeft((errors) => errors.join("\n")),
        ),
      ),
    );

/**
 * Applies the documentation rules and reports all problems together.
 *
 * @category stages
 * @since 0.1.0
 */
export const check =
  (modules: ReadonlyArray<M.Module>): Stage<ReadonlyArray<M.Module>> =>
  ({ config }) =>
    pipe(
      Checks.check(config)(modules),
      E.mapLeft((errors) => errors.join("\n")),
      TE.fromEither,
    );

// -------------------------------------------------------------------------------------
// timing
// -------------------------------------------------------------------------------------

const now: IO.IO<number> = () => performance.now();

/**
 * Runs a stage and logs how long it took at the debug level. The command line
 * prints that level when you give the `--verbose` command-line option.
 *
 * @category combinators
 * @since 0.1.0
 */
export const timed =
  <R extends Capabilities, A>(
    label: string,
    stage: RTE.ReaderTaskEither<R, string, A>,
  ): RTE.ReaderTaskEither<R, string, A> =>
  (r) =>
    pipe(
      TE.fromIO(now),
      TE.chain((start) =>
        pipe(
          stage(r),
          TE.chainFirstIOK(() =>
            pipe(
              now,
              IO.chain((end) =>
                r.logger.debug(`${label}: ${Math.round(end - start)} ms`),
              ),
            ),
          ),
        ),
      ),
    );

// -------------------------------------------------------------------------------------
// output
// -------------------------------------------------------------------------------------

/**
 * Renders the configured outputs.
 *
 * @category stages
 * @since 0.1.0
 */
export const render =
  (
    modules: ReadonlyArray<M.Module>,
    registry: Readonly<Record<Config.Output, Renderer>> = renderers,
  ) =>
  (env: Environment): TE.TaskEither<string, ReadonlyArray<Rendered>> =>
    pipe(
      env.config.outputs,
      RA.map((output) => registry[output]),
      RTE.traverseSeqArray((renderer) =>
        pipe(
          RTE.fromIO(env.logger.info(`Rendering ${renderer.name}`)),
          RTE.chain(() =>
            timed(`render ${renderer.name}`, renderer.render(modules)),
          ),
        ),
      ),
    )(env);

/**
 * Deletes the old output, then writes the files. The stage writes a file that
 * must not be overwritten only when that file does not exist. It returns the
 * paths that it wrote.
 *
 * @category stages
 * @since 0.1.0
 */
export const write =
  (rendered: ReadonlyArray<Rendered>): Stage<ReadonlyArray<string>> =>
  ({ cwd, fileSystem, logger }) => {
    const keep = (file: File): TE.TaskEither<string, boolean> =>
      file.overwrite
        ? TE.right(true)
        : pipe(
            fileSystem.exists(file.path),
            TE.map((exists) => !exists),
          );
    return pipe(
      rendered,
      RA.flatMap((r) => r.clean),
      TE.traverseSeqArray((glob) => fileSystem.remove(cwd, glob)),
      TE.chain(() =>
        pipe(
          rendered,
          RA.flatMap((r) => r.files),
          TE.traverseArray((file) =>
            pipe(
              keep(file),
              TE.map((write) => (write ? [file] : [])),
            ),
          ),
          TE.map(RA.flatten),
        ),
      ),
      TE.chainFirst(writeAll(fileSystem, concurrency() * 4)),
      TE.chainFirstIOK((files) =>
        logger.info(
          `Wrote ${files.length} file${files.length === 1 ? "" : "s"}`,
        ),
      ),
      TE.map(RA.map((file) => NodePath.relative(cwd, file.path))),
    );
  };

// -------------------------------------------------------------------------------------
// run
// -------------------------------------------------------------------------------------

/**
 * Generates the documentation.
 *
 * @category stages
 * @since 0.1.0
 */
export const generate =
  (
    options: Options = {},
    registry: Readonly<Record<Config.Output, Renderer>> = renderers,
  ): Program<Summary> =>
  (given) => {
    const capabilities: Capabilities = {
      ...given,
      cwd: NodePath.resolve(given.cwd),
    };
    const run: Program<Summary> = pipe(
      timed("read the configuration", readConfig(options)),
      RTE.chain((config) =>
        RTE.local((c: Capabilities): Environment => ({
          ...c,
          config,
          sourceFiles: sourceFiles(),
        }))(
          pipe(
            timed("find the modules", discover),
            RTE.chain((files) => timed("parse", parse(files))),
            RTE.chain((modules) => timed("check", check(modules))),
            RTE.chainFirst((modules) =>
              timed("examples", checkExamples(modules)),
            ),
            RTE.chain((modules) =>
              pipe(
                render(modules, registry),
                RTE.chain((rendered) => timed("write", write(rendered))),
                RTE.map((written) => ({ config, modules, written })),
              ),
            ),
          ),
        ),
      ),
    );
    return timed("generate", run)(capabilities);
  };
