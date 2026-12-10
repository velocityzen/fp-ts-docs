# fp-ts-docs

[![NPM Version](https://img.shields.io/npm/v/fp-ts-docs.svg?style=flat-square)](https://www.npmjs.com/package/fp-ts-docs)
[![NPM Downloads](https://img.shields.io/npm/dt/fp-ts-docs.svg?style=flat-square)](https://www.npmjs.com/package/fp-ts-docs)

Documentation generator for TypeScript libraries, and a maintained successor to [docs-ts](https://github.com/gcanti/docs-ts).

It reads the JSDoc of your exports and writes up to three outputs:

- a static HTML site with search, dark mode and links between types;
- docs-ts's Markdown pages for Jekyll;
- a JSON dump of the documentation model.

Along the way it checks that every export is documented, and it type-checks and runs every `@example`.

fp-ts-docs documents itself: its [API reference](https://velocityzen.github.io/fp-ts-docs/) is its own HTML output.

docs-ts 0.8.0 is no longer maintained and needs TypeScript 5 and Prettier 2. fp-ts-docs reads the same `docs-ts.json`, understands the same tags and writes Markdown at the same URLs. Switching is a change to one `devDependency`.

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Usage](#usage)
- [Migrating from docs-ts](#migrating-from-docs-ts)
- [Configuration](#configuration)
- [Writing documentation](#writing-documentation)
- [Examples](#examples)
- [Outputs](#outputs)
- [As a library](#as-a-library)
- [Development](#development)

## Requirements

- Node.js 22.18 or later.
- TypeScript 6. It is a dependency of fp-ts-docs and is used to read your sources and compile your examples, whatever version your project builds with.

## Install

```bash
npm install --save-dev fp-ts-docs
```

Then add a script to your library's `package.json`:

```json
{
  "scripts": {
    "docs": "fp-ts-docs"
  }
}
```

## Usage

```
fp-ts-docs [options]

  -c, --config <file>    configuration file (default: fp-ts-docs.json, else docs-ts.json)
  -o, --output <format>  html, markdown or json; repeat for several (default: from the configuration, else html)
      --src-dir <dir>    directory of the sources (default: src)
      --out-dir <dir>    directory of the documentation (default: docs)
      --no-examples      do not type-check and run @example blocks
      --cwd <dir>        project directory (default: the current directory)
  -v, --verbose          print more
  -h, --help             print this help
      --version          print the version
```

Command-line options win over the configuration file. The exit code is:

- `0` when the documentation was written;
- `1` when the configuration is invalid, a check fails or an example fails;
- `2` for an unknown option.

Nothing is written unless every check and example passes. With `--verbose`, each stage reports how long it took (`parse: 270 ms`).

## Migrating from docs-ts

1. Replace `docs-ts` with `fp-ts-docs` in `devDependencies` and in your `docs` script. Keep `docs-ts.json`: it is read as it is. If you only used `prettier` and `ts-node` for docs-ts, you can remove them too.
2. Pick your outputs. fp-ts-docs writes the HTML site by default. To keep publishing your Jekyll site, add `"outputs": ["markdown"]`, or `["markdown", "html"]` for both.
3. Run it. Your Markdown keeps docs-ts's file names, front matter and anchors, so existing links still work. Expect these changes in the pages:
   - Links to a repeated heading go to the right one: the second `Apply` is `#apply-1`, as on GitHub. docs-ts linked both to `#apply`.
   - Functions without a written return type show the inferred one. docs-ts printed nothing after the parameters.
   - Long overloads break their parameters rather than their return types, as Prettier does.
   - TypeScript 6 prints types as they are written in your source (`Either<E, A>` rather than `E.Either<E, A>`), and it orders some union members differently.
   - The text of a `@deprecated` tag is printed under **Deprecated**, between the description and the signature. docs-ts left it out.
4. Examples now run as ES modules, so top-level `await` works. `assert` is imported for you when an example uses it. Imports of your package are pointed at your sources, whatever the subpath: `my-lib`, `my-lib/lib/X`, `my-lib/es6/X` and `my-lib/X` all work.

## Configuration

Settings come from `fp-ts-docs.json`, or else `docs-ts.json`, in the project directory. Every key is optional. Unknown keys are reported as warnings, and invalid values stop the run with an explanation.

| Key                       | Default                                                            |                                                                        |
| ------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `projectName`             | `name` in `package.json`                                           | Shown in the site's header. Examples import the package by this name.  |
| `projectHomepage`         | `homepage` in `package.json`, else its repository URL              | Linked from the header.                                                |
| `srcDir`                  | `"src"`                                                            | Where the sources are.                                                 |
| `outDir`                  | `"docs"`                                                           | Where the documentation goes.                                          |
| `exclude`                 | `[]`                                                               | Globs of source files to skip, such as `"src/internal/**"`.            |
| `enforceVersion`          | `true`                                                             | Require `@since` on every documented export.                           |
| `enforceDescriptions`     | `false`                                                            | Require a description on every export and module.                      |
| `enforceExamples`         | `false`                                                            | Require an `@example` on every export.                                 |
| `enableSearch`            | `true`                                                             | Search in the HTML site and in the Jekyll theme.                       |
| `theme`                   | `"pmarsceill/just-the-docs"`                                       | Jekyll `remote_theme` for the Markdown output.                         |
| `parseCompilerOptions`    | `{}`                                                               | Compiler options over your tsconfig's, for reading the sources.        |
| `examplesCompilerOptions` | `{}`                                                               | Compiler options over your tsconfig's, for the examples.               |
| `outputs`                 | `["html"]`                                                         | New. Any of `"html"`, `"markdown"` and `"json"`.                       |
| `runExamples`             | `true`                                                             | New. Set to `false` to skip type-checking and running the examples.    |
| `exampleTimeout`          | `30000`                                                            | New. Milliseconds an example may run.                                  |
| `tsconfig`                | `"tsconfig.json"`                                                  | New. The tsconfig to start from.                                       |
| `sourceUrl`               | the GitHub or GitLab repository in `package.json`, at `blob/HEAD/` | New. Base URL of the "source" links. Set to `false` to leave them out. |
| `printWidth`              | `120`                                                              | New. Width at which signatures break; at least 40.                     |
| `singleQuote`             | `true`                                                             | New. Quote style for string literals in signatures.                    |

For example:

```json
{
  "srcDir": "lib",
  "exclude": ["lib/internal*.ts"],
  "outputs": ["html", "markdown"]
}
```

## Writing documentation

The first JSDoc comment in a file documents the module. Each exported function, constant, type alias, interface and class is documented by the comment above it:

```ts
/**
 * Transforms the value inside a `Some`.
 *
 * @example
 * import { map, some } from 'my-lib/Option'
 *
 * assert.deepStrictEqual(map((n: number) => n * 2)(some(1)), some(2))
 *
 * @category mapping
 * @since 1.0.0
 */
export const map = <A, B>(f: (a: A) => B) => (fa: Option<A>): Option<B> => ...
```

| Tag                    | Meaning                                                                       |
| ---------------------- | ----------------------------------------------------------------------------- |
| `@since`               | The version that added it.                                                    |
| `@category`            | Groups declarations on the page. Without one, they go under `utils`.          |
| `@example`             | Code shown on the page, type-checked and run. Repeat it for several examples. |
| `@deprecated`          | Strikes the name through, adds a badge and shows the tag's text.              |
| `@internal`, `@ignore` | Leaves the declaration out.                                                   |

Class pages also list static methods, methods and public instance properties, each with its own comment.

A re-export is documented by a comment on each name, as in docs-ts. The comment above `export {` only covers the first name:

```ts
export {
  /**
   * @since 1.0.0
   */
  map,
  /**
   * @since 1.0.0
   */
  flatMap,
} from "./internal.ts";
```

The checks report every problem at once:

- a module without a comment, when `enforceVersion` or `enforceDescriptions` is on;
- a re-exported name without a comment;
- a missing `@since`, when `enforceVersion` is on;
- an empty `@category`;
- a missing description, when `enforceDescriptions` is on;
- a missing `@example`, when `enforceExamples` is on.

## Examples

Every `@example` is compiled as an ES module of its own. It uses your tsconfig plus `examplesCompilerOptions`, with `noUnusedLocals` and `noUnusedParameters` off; without a tsconfig, it uses strict mode. Each example then runs on its own, up to eight at a time. When fp-ts-docs runs in your project's folder, as the command line does, each example gets a fresh worker thread: its own modules and globals, but the process's working directory, so `process.chdir()` is not available. Otherwise each example gets a Node process started in your project's folder.

- An example passes when it finishes without throwing. Use `assert` to check results.
- Packages resolve from your project, so examples can import anything your library depends on.
- Each example has `exampleTimeout` milliseconds to finish. A failure or a timeout names the file, the declaration and the example, with line numbers inside the example:

```
src/index.ts#inc example 1 failed:
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

  2 !== 3

      at <anonymous> (example:3:8)
```

Turn examples off with `--no-examples` or `"runExamples": false`.

## Outputs

### `html`

A static site in `outDir`. It needs no Jekyll and works from `file://` as well as from GitHub Pages.

- `index.html`: your `docs/index.md` with its front matter removed, or else your README.
- `modules/index.html`: every module.
- `modules/<Module>.ts.html`: one page per module, at docs-ts's URLs and anchors.
- `assets/`: the style, the script and the search index.
- `.nojekyll`, unless the Markdown output is also on.

Pages have a module sidebar and an outline of the current page. They also have:

- light and dark mode;
- search over every module and export (`/` or `Ctrl`/`⌘` `K`);
- highlighted signatures in which type names link to their documentation, also when written through a namespace import of another module (`M.Module`);
- copy buttons on code blocks;
- `since` and `deprecated` badges, and a note with what `@deprecated` says;
- links to the source.

The HTML theme is built in. `theme` only applies to the Markdown output.

### `markdown`

docs-ts's Jekyll site:

- `modules/<Module>.ts.md`, with docs-ts's front matter, table of contents and layout;
- `index.md` and `modules/index.md`, only when they don't exist yet;
- `_config.yml`, created, or updated in place for `remote_theme`, `search_enabled` and the header link.

### `json`

`api.json`: `{ schemaVersion, project, modules }`, with every parsed module, declaration, signature, example and source location, the text of each `@deprecated` tag (`deprecation`), and the names each module imports other modules under. Missing values are `null`. `schemaVersion` changes when a change to the format could break a reader; a new field does not change it.

Every output first removes its own stale pages, so a deleted module's page goes away.

## As a library

```ts
import * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { flow, pipe } from "fp-ts/lib/function.js";
import { Docs, FileSystem, Logger } from "fp-ts-docs";

const capabilities = {
  cwd: process.cwd(),
  fileSystem: FileSystem.nodeFileSystem,
  logger: Logger.consoleLogger(false),
};

// The whole run, JSON only and without running the examples, summed up.
const documentJson = flow(
  Docs.generate({ overrides: { outputs: ["json"], runExamples: false } }),
  TE.match(
    (error) => `Failed: ${error}`,
    ({ modules, written }) =>
      `Documented ${modules.length} modules in ${written.length} files`,
  ),
);

console.log(await documentJson(capabilities)());

// Some of the stages: read the configuration, then find, parse and check the modules.
const checkModules = pipe(
  Docs.discover,
  RTE.chain(Docs.parse),
  RTE.chain(Docs.check),
);

const modules = await pipe(
  Docs.readConfig(),
  RTE.chainTaskEitherK((config) => checkModules({ ...capabilities, config })),
)(capabilities)();
// Either<string, ReadonlyArray<Module>>
```

`generate` reads the configuration, finds and parses the sources, runs the checks and the examples, renders, and writes. Each stage is exported on its own (`Docs.readConfig`, `Docs.discover`, `Docs.parse`, `Docs.check`, `Examples.checkExamples`, `Docs.render`, `Docs.write`) as a `ReaderTaskEither`, so stages compose with `pipe` and `RTE.chain`. The renderers are exported too (`Html.renderer`, `Markdown.renderer`, `Json.renderer`). To replace one, pass your own `Renderer` in `generate`'s second argument.

`FileSystem` and `Logger` are interfaces, so tests can run the whole generator without touching the disk.

The [API reference](https://velocityzen.github.io/fp-ts-docs/) describes every module and export.

## Development

```bash
npm install
```

| Script                  |                                                                                                                                                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run compile`       | Type-check everything, tests included.                                                                                                                                                                                                                                                  |
| `npm run lint`          | ESLint, with typescript-eslint's strict and stylistic type-checked rules.                                                                                                                                                                                                               |
| `npm run format`        | Check the formatting with Prettier.                                                                                                                                                                                                                                                     |
| `npm run build`         | Compile `src` to `dist`.                                                                                                                                                                                                                                                                |
| `npm run check:package` | Check the built package with publint and Are the Types Wrong, then load it through its exports map and run the command line.                                                                                                                                                            |
| `npm test`              | Unit tests and properties.                                                                                                                                                                                                                                                              |
| `npm run test:unit`     | Vitest unit tests.                                                                                                                                                                                                                                                                      |
| `npm run test:props`    | [Hegel](https://github.com/hegeldev/hegel) properties, 100 cases each.                                                                                                                                                                                                                  |
| `npm run test:nightly`  | The properties with 2000 cases each.                                                                                                                                                                                                                                                    |
| `npm run test:fuzz`     | Fuzz every parser and renderer: generated and broken modules, hostile text with a time budget, any JSON as configuration. 300 cases each; `FUZZ_CASES=20000` for a long run.                                                                                                            |
| `npm run bench`         | Benchmark each stage and the text processors on synthetic libraries, a small one and one the size of fp-ts.                                                                                                                                                                             |
| `npm run profile`       | Profile whole runs on a synthetic library and print where the time goes, by area and by function. Options: `--modules`, `--declarations`, `--examples` (the share of declarations with one), `--runs`, `--top`.                                                                         |
| `npm run docs`          | Document fp-ts-docs with itself, into `docs`, which GitHub Pages serves as the [API reference](https://velocityzen.github.io/fp-ts-docs/). Commit the result with the change: CI fails when `docs` is out of date.                                                                      |
| `npm run release`       | Test, lint and build, then release with [release-it](https://github.com/release-it/release-it): bump the version, publish to npm, tag, push, and create a GitHub release with `RELEASE.md` as its notes. It stops before publishing when `RELEASE.md` does not mention the new version. |

The code is written with [fp-ts](https://github.com/gcanti/fp-ts), [io-ts](https://github.com/gcanti/io-ts) and [fp-ts-iterators](https://github.com/velocityzen/fp-ts-iterators). Each stage is a `ReaderTaskEither` over the environment, and all compiler access goes through `src/typescript.ts`. Tests run against the libraries in `tests/fixtures`. Markdown pages are compared with the snapshots in `tests/__snapshots__`. The properties and fuzzers draw from wide inputs on purpose (any Unicode, lone surrogates, control characters, CRLF, every corner of TypeScript's type syntax), and Hegel keeps the failing cases it finds in `.hegel/`. Benchmarks and the profiler build their libraries with `bench/library.ts`.

## License

MIT
