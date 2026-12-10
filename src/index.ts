/**
 * fp-ts-docs as a library: run the whole generator with `Docs.generate`, or
 * use the stages, the model and the renderers on their own.
 *
 * @since 0.1.0
 */

/**
 * The documentation rules, and `check` to apply them.
 *
 * @since 0.1.0
 */
export * as Checks from "./checks.ts";
/**
 * Parsing and printing doc comments.
 *
 * @since 0.1.0
 */
export * as Comment from "./comment.ts";
/**
 * The settings, their defaults, and the decoders for the configuration file and
 * `package.json`.
 *
 * @since 0.1.0
 */
export * as Config from "./config.ts";
/**
 * The generator, whole with `generate` or stage by stage.
 *
 * @since 0.1.0
 */
export * as Docs from "./docs.ts";
/**
 * Type-checking and running `@example` blocks.
 *
 * @since 0.1.0
 */
export * as Examples from "./examples.ts";
/**
 * The file system capability, and the machine's.
 *
 * @since 0.1.0
 */
export * as FileSystem from "./file-system.ts";
/**
 * The HTML site.
 *
 * @since 0.1.0
 */
export * as Html from "./html.ts";
/**
 * The documentation model as `api.json`.
 *
 * @since 0.1.0
 */
export * as Json from "./json.ts";
/**
 * The logger capability: the console, or memory for tests.
 *
 * @since 0.1.0
 */
export * as Logger from "./logger.ts";
/**
 * docs-ts's Jekyll Markdown site.
 *
 * @since 0.1.0
 */
export * as Markdown from "./markdown.ts";
/**
 * The documentation model the parser produces and the renderers read.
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
   * What the generator needs from the outside world: a directory, a file system and a logger.
   *
   * @since 0.1.0
   */
  Capabilities,
  /**
   * `Capabilities` plus the resolved configuration, available to every stage and renderer.
   *
   * @since 0.1.0
   */
  Environment,
  /**
   * The files a renderer produces, and the globs of stale files to remove first.
   *
   * @since 0.1.0
   */
  Rendered,
  /**
   * An output format: turns the parsed modules into files.
   *
   * @since 0.1.0
   */
  Renderer,
} from "./environment.ts";
