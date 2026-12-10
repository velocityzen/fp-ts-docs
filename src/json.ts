/**
 * The documentation model as JSON, for other tools: `outDir/api.json`.
 * `Option` fields become the value or `null`; everything else is the model
 * as parsed, with signatures unformatted.
 *
 * @since 0.1.0
 */
import * as NodePath from "node:path";
import * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import type { Config } from "./config.ts";
import type { Environment, Renderer } from "./environment.ts";
import { File } from "./file-system.ts";
import type * as M from "./model.ts";
import * as Outline from "./outline.ts";

/**
 * Bumped when the shape changes incompatibly.
 *
 * @category model
 * @since 0.1.0
 */
export const SCHEMA_VERSION = 1;

const isOption = (
  value: unknown,
): value is
  | { readonly _tag: "None" }
  | { readonly _tag: "Some"; readonly value: unknown } =>
  typeof value === "object" &&
  value !== null &&
  "_tag" in value &&
  (value._tag === "None" || (value._tag === "Some" && "value" in value));

const replacer = (_key: string, value: unknown): unknown =>
  isOption(value) ? (value._tag === "Some" ? value.value : null) : value;

/**
 * The documentation model as JSON text: the schema version, the project, and
 * every module, with `None` written as `null`.
 *
 * @category printers
 * @since 0.1.0
 */
export const printJson = (
  config: Config,
  modules: ReadonlyArray<M.Module>,
): string =>
  `${JSON.stringify(
    {
      schemaVersion: SCHEMA_VERSION,
      project: {
        name: config.projectName,
        homepage: config.projectHomepage,
        sourceUrl: config.sourceUrl,
      },
      modules: Outline.navigation(modules).map(({ module }) => module),
    },
    replacer,
    2,
  )}\n`;

/**
 * Writes `outDir/api.json`.
 *
 * @category renderers
 * @since 0.1.0
 */
export const renderer: Renderer = {
  name: "json",
  render: (modules) =>
    RTE.asks(({ config, cwd }: Environment) => ({
      clean: [],
      files: [
        File(
          NodePath.resolve(cwd, config.outDir, "api.json"),
          printJson(config, modules),
          true,
        ),
      ],
    })),
};
