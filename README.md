# fp-ts-docs

[![NPM Version](https://img.shields.io/npm/v/fp-ts-docs.svg?style=flat-square)](https://www.npmjs.com/package/fp-ts-docs)
[![NPM Downloads](https://img.shields.io/npm/dt/fp-ts-docs.svg?style=flat-square)](https://www.npmjs.com/package/fp-ts-docs)

fp-ts-docs is a documentation generator for TypeScript libraries. It replaces [docs-ts](https://github.com/gcanti/docs-ts), and it is maintained.

It reads the JSDoc comments on your exports and writes up to three outputs:

- A static HTML site with search, dark mode and links between types.
- The Markdown pages of docs-ts, for Jekyll.
- A JSON file that contains the documentation model.

It also checks that every export has documentation, and it type-checks and runs every `@example`.

fp-ts-docs documents itself. Its [API reference](https://velocityzen.github.io/fp-ts-docs/) is its own HTML output.

docs-ts 0.8.0 is no longer maintained, and it needs TypeScript 5 and Prettier 2. fp-ts-docs reads the same `docs-ts.json` and understands the same tags. It writes Markdown pages at the same URLs. To switch, you change one entry in `devDependencies`.

## Contents

- [Install](#install)
- [Usage](#usage)
- [Migrating from docs-ts](#migrating-from-docs-ts)
- [Configuration](#configuration)
- [Writing documentation](#writing-documentation)
- [Examples](#examples)
- [Outputs](#outputs)
- [As a library](#as-a-library)
- [Development](#development)

## Install

fp-ts-docs needs Node.js 22.18 or later. It brings its own TypeScript 6 as a dependency. It uses that TypeScript to read your sources and compile your examples, whatever TypeScript version your project builds with.

Install fp-ts-docs as a development dependency of your library:

```bash
npm install --save-dev fp-ts-docs
```

Then add a `docs` script to the `package.json` of your library:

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

Command-line options override the configuration file. The exit code is one of these:

- `0`: fp-ts-docs wrote the documentation.
- `1`: the configuration is invalid, a check failed or an example failed.
- `2`: a command-line option is unknown.

fp-ts-docs writes nothing unless every check and every example passes. With `--verbose`, each stage (one step of the run) reports how long it took, for example `parse: 270 ms`.

## Migrating from docs-ts

1. In `devDependencies` and in your `docs` script, replace `docs-ts` with `fp-ts-docs`. Keep `docs-ts.json`, because fp-ts-docs reads it as it is. If you used `prettier` and `ts-node` only for docs-ts, you can remove them.
2. Select your outputs. By default, fp-ts-docs writes only the HTML site. To keep your Jekyll site, add `"outputs": ["markdown"]` to `docs-ts.json`. For both outputs, use `["markdown", "html"]`.
3. Run `npm run docs`. Your Markdown pages keep the file names, front matter and anchors of docs-ts, so existing links continue to work. Front matter is the YAML header of a Jekyll page. An anchor is the part of a link after `#`. Expect these changes in the pages:
   - A link to a repeated heading goes to the correct heading. The second `Apply` is `#apply-1`, as on GitHub. docs-ts linked both to `#apply`.
   - A function without a written return type shows the inferred return type. docs-ts printed nothing after the parameters.
   - Long overloads break their parameters, not their return types, as Prettier does.
   - TypeScript 6 prints types as your source writes them, for example `Either<E, A>` and not `E.Either<E, A>`. It also puts some union members in a different order.
   - The text of a `@deprecated` tag is printed under `**Deprecated**`, between the description and the signature. docs-ts left it out.

fp-ts-docs runs examples as ES modules, so top-level `await` works. When an example uses `assert`, fp-ts-docs imports it for you. Imports of your package go to your sources, whatever the subpath: `my-lib`, `my-lib/lib/X`, `my-lib/es6/X` and `my-lib/X` all work.

## Configuration

fp-ts-docs reads its configuration from `fp-ts-docs.json` in the project directory. If that file does not exist, it reads `docs-ts.json`. Every key is optional. fp-ts-docs reports unknown keys as warnings. An invalid value stops the run with an explanation. The keys marked "New." do not exist in docs-ts.

| Key                       | Default                                                            |                                                                                        |
| ------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `projectName`             | `name` in `package.json`                                           | The site header shows it. Examples import the package by this name.                    |
| `projectHomepage`         | `homepage` in `package.json`, else its repository URL              | The site header links to it.                                                           |
| `srcDir`                  | `"src"`                                                            | The directory of the sources.                                                          |
| `outDir`                  | `"docs"`                                                           | The directory of the documentation.                                                    |
| `exclude`                 | `[]`                                                               | Glob patterns of source files to skip, such as `"src/internal/**"`.                    |
| `enforceVersion`          | `true`                                                             | When `true`, every documented export must have `@since`.                               |
| `enforceDescriptions`     | `false`                                                            | When `true`, every export and module must have a description.                          |
| `enforceExamples`         | `false`                                                            | When `true`, every export must have an `@example`.                                     |
| `enableSearch`            | `true`                                                             | Turns on search in the HTML site and in the Jekyll theme.                              |
| `theme`                   | `"pmarsceill/just-the-docs"`                                       | The Jekyll `remote_theme` for the Markdown output.                                     |
| `parseCompilerOptions`    | `{}`                                                               | Compiler options that override your tsconfig, for reading the sources.                 |
| `examplesCompilerOptions` | `{}`                                                               | Compiler options that override your tsconfig, for the examples.                        |
| `outputs`                 | `["html"]`                                                         | New. The outputs to write: any of `"html"`, `"markdown"` and `"json"`.                 |
| `runExamples`             | `true`                                                             | New. When `false`, fp-ts-docs does not type-check or run the examples.                 |
| `exampleTimeout`          | `30000`                                                            | New. The time in milliseconds that one example can run.                                |
| `tsconfig`                | `"tsconfig.json"`                                                  | New. The tsconfig to start from.                                                       |
| `sourceUrl`               | the GitHub or GitLab repository in `package.json`, at `blob/HEAD/` | New. The base URL of the "source" links. When `false` or `""`, pages lack these links. |
| `printWidth`              | `120`                                                              | New. The width at which signatures break. The minimum is 40.                           |
| `singleQuote`             | `true`                                                             | New. The quote style for string literals in signatures.                                |

For example:

```json
{
  "srcDir": "lib",
  "exclude": ["lib/internal*.ts"],
  "outputs": ["html", "markdown"]
}
```

## Writing documentation

The first JSDoc comment in a file documents the module. The comment above each exported function, constant, type alias, interface and class documents that declaration:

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

| Tag                    | Meaning                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `@since`               | The version that added the declaration.                                                              |
| `@category`            | Puts declarations in a group on the page. Declarations without a category go under `utils`.          |
| `@example`             | Code that the page shows and that fp-ts-docs type-checks and runs. Repeat the tag for more examples. |
| `@deprecated`          | Strikes through the name, adds a badge and shows the text of the tag.                                |
| `@internal`, `@ignore` | Leaves the declaration out.                                                                          |

Class pages also list static methods, methods and public instance properties. Each of them has its own comment.

As in docs-ts, a comment on each name documents a re-export. The comment above `export {` documents only the first name:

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

The checks report all the problems at the same time. They report:

- A module without a comment, when `enforceVersion` or `enforceDescriptions` is `true`.
- A re-exported name without a comment.
- A missing `@since`, when `enforceVersion` is `true`.
- An empty `@category`.
- A missing description, when `enforceDescriptions` is `true`.
- A missing `@example`, when `enforceExamples` is `true`.

## Examples

fp-ts-docs compiles every `@example` as a separate ES module. It uses your tsconfig with `examplesCompilerOptions` over it, and it turns off `noUnusedLocals` and `noUnusedParameters`. Without a tsconfig, it uses strict mode. Then it runs each example separately, at most eight at the same time.

When fp-ts-docs runs in the directory of your project, as the command line does, each example gets a new worker thread. The thread has its own modules and globals, but it shares the working directory of the process. For this reason, `process.chdir()` is not available in examples. In other cases, each example gets a Node process that starts in the directory of your project.

- An example passes when it finishes without an exception. Use `assert` to test the results.
- Packages resolve from your project, so examples can import all the dependencies of your library.
- Each example has `exampleTimeout` milliseconds to finish. A failure or a timeout names the file, the declaration and the example. The line numbers count from the start of the example:

```
src/index.ts#inc example 1 failed:
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

  2 !== 3

      at <anonymous> (example:3:8)
```

To turn off the examples, use `--no-examples` or set `"runExamples": false`.

## Outputs

### `html`

fp-ts-docs writes a static site in `outDir`. The site does not need Jekyll. It works from `file://` and from GitHub Pages. It contains these files:

- `index.html`: your `docs/index.md` without its front matter. If that file does not exist, your README.
- `modules/index.html`: a list of every module.
- `modules/<Module>.ts.html`: one page for each module, at the URLs and anchors of docs-ts.
- `assets/`: the style sheet, the script and the search index.
- `.nojekyll`, unless the Markdown output is also on.

Each page has a sidebar of modules and an outline of the current page. The pages also have:

- Light and dark mode.
- Search over every module and export (`/` or `Ctrl`/`⌘` `K`).
- Highlighted signatures, in which type names link to their documentation. This also works through a namespace import of another module (`M.Module`).
- Copy buttons on code blocks.
- `since` and `deprecated` badges, and a note with the text of `@deprecated`.
- Links to the source.

The HTML theme is part of fp-ts-docs. The `theme` key applies only to the Markdown output.

### `markdown`

fp-ts-docs writes the Jekyll site of docs-ts. The site contains these files:

- `modules/<Module>.ts.md`, with the front matter, table of contents and layout of docs-ts.
- `index.md` and `modules/index.md`, only when they do not exist yet.
- `_config.yml`. fp-ts-docs creates it, or it updates `remote_theme`, `search_enabled` and the header link in place.

### `json`

fp-ts-docs writes `api.json` with the shape `{ schemaVersion, project, modules }`. It contains every parsed module, declaration, signature, example and source location. It also contains the text of each `@deprecated` tag (`deprecation`), and the names under which each module imports other modules. A missing value is `null`. `schemaVersion` changes when a change to the format can break a reader. A new field does not change it.

Each output first removes its own old pages, so the page of a deleted module goes away.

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

`generate` does the full run. It reads the configuration, finds and parses the sources, and runs the checks and the examples. Then it renders the outputs and writes them.

Each stage is also exported as a `ReaderTaskEither`: `Docs.readConfig`, `Docs.discover`, `Docs.parse`, `Docs.check`, `Examples.checkExamples`, `Docs.render` and `Docs.write`. Thus you can compose stages with `pipe` and `RTE.chain`. A renderer turns the parsed modules into the files of one output. The renderers are exported too: `Html.renderer`, `Markdown.renderer` and `Json.renderer`. To replace a renderer, give your own `Renderer` in the second argument of `generate`.

`FileSystem` and `Logger` are interfaces, so tests can run the full generator without access to the disk.

The [API reference](https://velocityzen.github.io/fp-ts-docs/) describes every module and export.

## Development

Install the dependencies first:

```bash
npm install
```

| Script                  |                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run compile`       | Type-check all the code, tests included.                                                                                                                                                                                                                                                                                   |
| `npm run lint`          | Run ESLint with the strict and stylistic type-checked rules of typescript-eslint.                                                                                                                                                                                                                                          |
| `npm run format`        | Report each file that does not follow the Prettier format.                                                                                                                                                                                                                                                                 |
| `npm run build`         | Compile `src` to `dist`.                                                                                                                                                                                                                                                                                                   |
| `npm run check:package` | Make sure that the built package passes publint and Are the Types Wrong. Then load the package through its exports map and run the command line.                                                                                                                                                                           |
| `npm test`              | Run the unit tests, the property tests and the memory tests. A property test tries a rule on many generated inputs.                                                                                                                                                                                                        |
| `npm run test:unit`     | Run the Vitest unit tests.                                                                                                                                                                                                                                                                                                 |
| `npm run test:props`    | Run the [Hegel](https://github.com/hegeldev/hegel) property tests, 100 cases each.                                                                                                                                                                                                                                         |
| `npm run test:memory`   | Run the memory tests with a small heap. They look for memory leaks, and they give deeply nested input to every function that reads text.                                                                                                                                                                                   |
| `npm run test:nightly`  | Run the property tests with 2000 cases each.                                                                                                                                                                                                                                                                               |
| `npm run test:fuzz`     | Run the fuzz tests, which give random inputs to every parser and renderer. The inputs are generated and broken modules, text made to break the renderers within a time limit, and any JSON as configuration. Each test runs 300 cases. For a long run, set `FUZZ_CASES=20000`.                                             |
| `npm run bench`         | Benchmark each stage and the text processors on two synthetic libraries: a small one, and one the size of fp-ts.                                                                                                                                                                                                           |
| `npm run profile`       | Profile full runs on a synthetic library, and print where the time goes, by area and by function. Its command-line options are `--modules`, `--declarations`, `--examples` (the share of declarations with an example), `--runs` and `--top`.                                                                              |
| `npm run docs`          | Document fp-ts-docs with itself into `docs`. GitHub Pages serves `docs` as the [API reference](https://velocityzen.github.io/fp-ts-docs/). Commit the result with your change, because CI fails when `docs` is out of date.                                                                                                |
| `npm run release`       | Test, lint and build, then release with [release-it](https://github.com/release-it/release-it). release-it increases the version, publishes to npm, adds a tag, pushes, and makes a GitHub release with `RELEASE.md` as its notes. If `RELEASE.md` does not mention the new version, release-it stops before it publishes. |

The code uses [fp-ts](https://github.com/gcanti/fp-ts), [io-ts](https://github.com/gcanti/io-ts) and [fp-ts-iterators](https://github.com/velocityzen/fp-ts-iterators). Each stage is a `ReaderTaskEither` over the environment: the project directory, the file system, the logger and the configuration. All access to the compiler goes through `src/typescript.ts`.

The tests run against the libraries in `tests/fixtures`. They compare the Markdown pages with the snapshots in `tests/__snapshots__`. The property tests and the fuzz tests use wide inputs on purpose: any Unicode, lone surrogates, control characters, CRLF, and every part of the TypeScript type syntax. Hegel keeps the failing cases that it finds in `.hegel/`. The benchmarks and the profiler build their libraries with `bench/library.ts`.

## License

fp-ts-docs uses the MIT license.
