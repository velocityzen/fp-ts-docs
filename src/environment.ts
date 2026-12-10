/**
 * What the pipeline runs with: injected capabilities plus the resolved
 * configuration, and the shape every output renderer has.
 *
 * @since 0.1.0
 */
import type * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import type { Config } from "./config.ts";
import type { File, FileSystem } from "./file-system.ts";
import type { Logger } from "./logger.ts";
import type { Module } from "./model.ts";
import type { SourceFiles } from "./typescript.ts";

/**
 * What a run needs from the outside world: the project directory, a file
 * system and a logger. Swap them to run the generator in memory.
 *
 * @category model
 * @since 0.1.0
 */
export interface Capabilities {
  readonly cwd: string;
  readonly fileSystem: FileSystem;
  readonly logger: Logger;
}

/**
 * `Capabilities` plus the resolved configuration: what every stage after
 * `readConfig`, and every renderer, runs with.
 *
 * @category model
 * @since 0.1.0
 */
export interface Environment extends Capabilities {
  readonly config: Config;
  /**
   * Declaration files parsed so far in this run, for the examples' program to
   * reuse. `generate` provides it; without it, each program parses its own.
   */
  readonly sourceFiles?: SourceFiles;
}

/**
 * Files a renderer writes, and globs (relative to `cwd`) of stale output to
 * delete first.
 *
 * @category model
 * @since 0.1.0
 */
export interface Rendered {
  readonly files: ReadonlyArray<File>;
  readonly clean: ReadonlyArray<string>;
}

/**
 * An output format. Renderers only read the modules, so adding one does not
 * touch parsing or checking.
 *
 * @category model
 * @since 0.1.0
 */
export interface Renderer {
  readonly name: string;
  readonly render: (
    modules: ReadonlyArray<Module>,
  ) => RTE.ReaderTaskEither<Environment, string, Rendered>;
}
