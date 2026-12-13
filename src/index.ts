/**
 * This module exports fp-ts-docs as a library. You can run the whole generator
 * with `Docs.generate`, or use the stages, the model and the renderers on
 * their own.
 *
 * @since 0.1.0
 */

/**
 * The documentation rules, and the `check` function that applies them.
 *
 * @since 0.1.0
 */
export * as Checks from "./checks.ts";
/**
 * Parses and prints doc comments.
 *
 * @since 0.1.0
 */
export * as Comment from "./comment.ts";
/**
 * The configuration keys, their defaults, and the decoders for the
 * configuration file and `package.json`.
 *
 * @since 0.1.0
 */
export * as Config from "./config.ts";
/**
 * The generator. It runs whole with `generate`, or one stage at a time.
 *
 * @since 0.1.0
 */
export * as Docs from "./docs.ts";
/**
 * Type-checks and runs `@example` blocks.
 *
 * @since 0.1.0
 */
export * as Examples from "./examples.ts";
/**
 * The file system capability, and the implementation that uses the file
 * system of the machine.
 *
 * @since 0.1.0
 */
export * as FileSystem from "./file-system.ts";
/**
 * The renderer for the static HTML site.
 *
 * @since 0.1.0
 */
export * as Html from "./html.ts";
/**
 * The renderer that writes the documentation model as `api.json`.
 *
 * @since 0.1.0
 */
export * as Json from "./json.ts";
/**
 * The logger capability. It writes to the console, or to memory for tests.
 *
 * @since 0.1.0
 */
export * as Logger from "./logger.ts";
/**
 * The renderer for the Jekyll Markdown site in the docs-ts format.
 *
 * @since 0.1.0
 */
export * as Markdown from "./markdown.ts";
/**
 * The documentation model that the parser produces and that the renderers
 * read.
 *
 * @since 0.1.0
 */
export * as Model from "./model.ts";
/**
 * Reads source files into the documentation model.
 *
 * @since 0.1.0
 */
export * as Parser from "./parser.ts";
/**
 * Lays out declaration signatures for display.
 *
 * @since 0.1.0
 */
export * as Signature from "./signature.ts";
export type {
  /**
   * What the generator needs from the outside world: a directory, a file
   * system and a logger.
   *
   * @since 0.1.0
   */
  Capabilities,
  /**
   * `Capabilities` plus the resolved configuration. Every stage and every
   * renderer can use it.
   *
   * @since 0.1.0
   */
  Environment,
  /**
   * The files that a renderer produces, and the globs of stale files to remove
   * first.
   *
   * @since 0.1.0
   */
  Rendered,
  /**
   * An output format. A renderer turns the parsed modules into files.
   *
   * @since 0.1.0
   */
  Renderer,
} from "./environment.ts";
