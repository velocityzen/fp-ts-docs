/**
 * Loaded with `--import` into every process that runs an example. Compiled
 * examples and sources are ES modules that may import the way bundlers
 * allow: extensionless relative paths, directories, and package folders
 * without an `exports` map (`fp-ts/function`). When Node's own resolution
 * fails, this retries with CommonJS resolution, first from the importing
 * file, then from the project root, so packages are found from the project
 * even though the compiled files live in a temporary folder.
 *
 * Uses Node built-ins only: it runs before anything else is loaded.
 *
 * @since 0.1.0
 */
import { createRequire, registerHooks } from "node:module";
import * as NodePath from "node:path";
import { pathToFileURL } from "node:url";

// examples.ts sets it; importing a constant from there would load the whole tool here.
const root = process.env.FP_TS_DOCS_ROOT ?? process.cwd();
const fromRoot = createRequire(NodePath.join(root, "package.json"));

const resolveWith = (
  require: NodeJS.Require,
  specifier: string,
): string | undefined => {
  try {
    return pathToFileURL(require.resolve(specifier)).href;
  } catch {
    return undefined;
  }
};

const fallback = (
  specifier: string,
  parentURL: string | undefined,
): string | undefined => {
  const parent = parentURL?.startsWith("file:")
    ? createRequire(parentURL)
    : undefined;
  return (
    (parent === undefined ? undefined : resolveWith(parent, specifier)) ??
    resolveWith(fromRoot, specifier)
  );
};

// `require.resolve` runs these hooks too: the fallback must not fall back again.
let fallingBack = false;

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (fallingBack) throw error;
      fallingBack = true;
      try {
        const url = fallback(specifier, context.parentURL);
        if (url === undefined) throw error;
        return { url, shortCircuit: true };
      } finally {
        fallingBack = false;
      }
    }
  },
});
