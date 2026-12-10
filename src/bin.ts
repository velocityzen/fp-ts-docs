#!/usr/bin/env node
/**
 * The command line: `fp-ts-docs [options]`.
 *
 * @since 0.1.0
 */
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import * as E from "fp-ts/lib/Either.js";
import * as IO from "fp-ts/lib/IO.js";
import * as T from "fp-ts/lib/Task.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { pipe } from "fp-ts/lib/function.js";
import * as Config from "./config.ts";
import { generate } from "./docs.ts";
import { nodeFileSystem } from "./file-system.ts";
import { consoleLogger } from "./logger.ts";

const usage = `Usage: fp-ts-docs [options]

Generates documentation for the TypeScript library in the current directory.

Options:
  -c, --config <file>    configuration file (default: fp-ts-docs.json, else docs-ts.json)
  -o, --output <format>  html, markdown or json; repeat for several (default: from the configuration, else html)
      --src-dir <dir>    directory of the sources (default: src)
      --out-dir <dir>    directory of the documentation (default: docs)
      --no-examples      do not type-check and run @example blocks
      --cwd <dir>        project directory (default: the current directory)
  -v, --verbose          print more
  -h, --help             print this help
      --version          print the version
`;

const version: IO.IO<string> = () =>
  (
    createRequire(import.meta.url)("../package.json") as {
      readonly version: string;
    }
  ).version;

const print =
  (stream: NodeJS.WritableStream) =>
  (text: string): IO.IO<void> =>
  () => {
    stream.write(text);
  };

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What the arguments ask for. */
type Command =
  | { readonly _tag: "Help" }
  | { readonly _tag: "Version" }
  | {
      readonly _tag: "Generate";
      readonly cwd: string;
      readonly config: string | undefined;
      /** The configuration the options set, still to decode. */
      readonly overrides: Readonly<Record<string, unknown>>;
      readonly verbose: boolean;
    };

const definedOnly = (
  record: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  );

const parseCommand = (args: ReadonlyArray<string>): E.Either<string, Command> =>
  pipe(
    E.tryCatch(
      () =>
        parseArgs({
          args: [...args],
          options: {
            config: { type: "string", short: "c" },
            output: { type: "string", short: "o", multiple: true },
            "src-dir": { type: "string" },
            "out-dir": { type: "string" },
            examples: { type: "boolean" },
            cwd: { type: "string" },
            verbose: { type: "boolean", short: "v", default: false },
            help: { type: "boolean", short: "h", default: false },
            version: { type: "boolean", default: false },
          },
          allowNegative: true,
          strict: true,
        }).values,
      errorMessage,
    ),
    E.map((values): Command =>
      values.help
        ? { _tag: "Help" }
        : values.version
          ? { _tag: "Version" }
          : {
              _tag: "Generate",
              cwd: values.cwd ?? ".",
              config: values.config,
              overrides: definedOnly({
                outputs: values.output,
                srcDir: values["src-dir"],
                outDir: values["out-dir"],
                runExamples: values.examples,
              }),
              verbose: values.verbose,
            },
    ),
  );

const exitWith =
  (code: number) =>
  (io: IO.IO<void>): T.Task<number> =>
    T.fromIO(pipe(io, IO.as(code)));

const runGenerate = (
  command: Extract<Command, { readonly _tag: "Generate" }>,
): T.Task<number> => {
  const logger = consoleLogger(command.verbose);
  return pipe(
    TE.fromEither(Config.decode(command.overrides)),
    TE.chain((overrides) =>
      generate({ config: command.config, overrides })({
        cwd: command.cwd,
        fileSystem: nodeFileSystem,
        logger,
      }),
    ),
    TE.matchE(
      (error) => exitWith(1)(logger.error(error)),
      (summary) =>
        exitWith(0)(
          logger.info(
            `Documented ${summary.modules.length} modules in ${summary.config.outDir}`,
          ),
        ),
    ),
  );
};

const run = (command: Command): T.Task<number> => {
  switch (command._tag) {
    case "Help":
      return exitWith(0)(print(process.stdout)(usage));
    case "Version":
      return exitWith(0)(
        pipe(
          version,
          IO.chain((v) => print(process.stdout)(`${v}\n`)),
        ),
      );
    case "Generate":
      return runGenerate(command);
  }
};

/** The exit code: 0 when the documentation was written, 1 when it was not, 2 for bad arguments. */
const main = (args: ReadonlyArray<string>): T.Task<number> =>
  pipe(
    parseCommand(args),
    E.match(
      (error) => exitWith(2)(print(process.stderr)(`${error}\n\n${usage}`)),
      run,
    ),
  );

process.exitCode = await main(process.argv.slice(2))();
