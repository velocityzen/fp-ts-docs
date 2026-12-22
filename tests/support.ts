import * as fs from "node:fs";
import * as os from "node:os";
import * as NodePath from "node:path";
import * as E from "fp-ts/lib/Either.js";
import type * as TE from "fp-ts/lib/TaskEither.js";
import * as Config from "../src/config.ts";
import type { Environment } from "../src/environment.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import { memoryLogger } from "../src/logger.ts";
import type * as M from "../src/model.ts";
import { parseFiles } from "../src/parser.ts";
import { compilerOptions, createProject } from "../src/typescript.ts";

export const fixture = (name: string): string =>
  NodePath.join(import.meta.dirname, "fixtures", name);

export const right = <A>(either: E.Either<unknown, A>): A => {
  if (E.isLeft(either))
    throw new Error(`expected Right, got Left: ${String(either.left)}`);
  return either.right;
};

export const left = <E>(either: E.Either<E, unknown>): E => {
  if (E.isRight(either)) throw new Error("expected Left, got Right");
  return either.left;
};

export const run = <A>(
  task: TE.TaskEither<string, A>,
): Promise<E.Either<string, A>> => task();

export const temporaryDirectory = (): string =>
  fs.mkdtempSync(NodePath.join(os.tmpdir(), "fp-ts-docs-test-"));

/** The modules of a fixture's `src`, parsed with its tsconfig. */
export const parseFixture = (
  name: string,
  exclude: ReadonlyArray<string> = [],
): ReadonlyArray<M.Module> => {
  const cwd = fixture(name);
  const files = fs
    .globSync("src/**/*.ts", { cwd })
    .filter((file) => !exclude.includes(file))
    .map((file) => NodePath.join(cwd, file));
  const options = right(
    compilerOptions(cwd, "tsconfig.json", { strict: true }, {}),
  );
  return right(parseFiles(createProject(files, options), cwd, "src", files));
};

export const environment = (
  name: string,
  overrides: Config.ConfigFile = {},
) => {
  const cwd = fixture(name);
  const pkg = right(
    Config.decodePackageJson(
      JSON.parse(fs.readFileSync(NodePath.join(cwd, "package.json"), "utf8")),
    ),
  );
  const logger = memoryLogger();
  const env: Environment = {
    cwd,
    fileSystem: nodeFileSystem,
    logger,
    config: Config.resolve(Config.getDefaultConfig(pkg), overrides),
  };
  return { env, logger };
};

export const moduleNamed = (
  modules: ReadonlyArray<M.Module>,
  name: string,
): M.Module => {
  const module = modules.find((m) => m.name === name);
  if (module === undefined) throw new Error(`no module ${name}`);
  return module;
};

/**
 * The processor time that `f` takes, in milliseconds. Other programs on a busy
 * machine do not count, as they do on the clock.
 */
export const time = (f: () => unknown): number => {
  const start = process.cpuUsage();
  f();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
};
