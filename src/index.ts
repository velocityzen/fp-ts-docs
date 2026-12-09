/**
 * fp-ts-docs as a library: run the whole generator with `Docs.generate`, or
 * use the stages, the model and the renderers on their own.
 *
 * @since 0.1.0
 */

/**
 * @since 0.1.0
 */
export * as Checks from "./checks.ts";
/**
 * @since 0.1.0
 */
export * as Comment from "./comment.ts";
/**
 * @since 0.1.0
 */
export * as Config from "./config.ts";
/**
 * @since 0.1.0
 */
export * as Docs from "./docs.ts";
/**
 * @since 0.1.0
 */
export * as Examples from "./examples.ts";
/**
 * @since 0.1.0
 */
export * as FileSystem from "./file-system.ts";
/**
 * @since 0.1.0
 */
export * as Html from "./html.ts";
/**
 * @since 0.1.0
 */
export * as Json from "./json.ts";
/**
 * @since 0.1.0
 */
export * as Logger from "./logger.ts";
/**
 * @since 0.1.0
 */
export * as Markdown from "./markdown.ts";
/**
 * @since 0.1.0
 */
export * as Model from "./model.ts";
/**
 * @since 0.1.0
 */
export * as Parser from "./parser.ts";
/**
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
