/**
 * What the pipeline runs with: the injected capabilities and the resolved
 * configuration. The module also defines the shape that every renderer has.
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
 * system and a logger. To run the generator in memory, replace them.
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
   * The declaration files that this run already parsed, so that the program of
   * the examples can reuse them. `generate` provides it. Without it, each
   * program parses its own.
   */
  readonly sourceFiles?: SourceFiles;
}

/**
 * The files that a renderer writes, and the globs (relative to `cwd`) of stale
 * output that the write stage deletes first.
 *
 * @category model
 * @since 0.1.0
 */
export interface Rendered {
  readonly files: ReadonlyArray<File>;
  readonly clean: ReadonlyArray<string>;
}

/**
 * An output format. A renderer only reads the modules, so a new renderer does
 * not change parsing or checking.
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
