/**
 * The configuration: the keys that docs-ts reads from `docs-ts.json`, with the
 * docs-ts defaults, and a few new keys. fp-ts-docs reports unknown keys, so that
 * typos do not pass silently.
 *
 * @since 0.1.0
 */
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import { pipe } from "fp-ts/lib/function.js";
import * as D from "io-ts/lib/Decoder.js";

/**
 * What to generate: the modern HTML site, the Jekyll Markdown of docs-ts, or
 * the documentation model as JSON.
 *
 * @category model
 * @since 0.1.0
 */
export type Output = "html" | "markdown" | "json";

/**
 * The configuration of a run. It starts with the defaults from
 * `getDefaultConfig`. Then `resolve` applies the configuration file and the
 * command line over them.
 *
 * @category model
 * @since 0.1.0
 */
export interface Config {
  readonly projectName: string;
  readonly projectHomepage: string;
  readonly srcDir: string;
  readonly outDir: string;
  /**
   * The Jekyll `remote_theme` that the Markdown output writes to
   * `_config.yml`.
   */
  readonly theme: string;
  readonly enableSearch: boolean;
  readonly enforceDescriptions: boolean;
  readonly enforceExamples: boolean;
  readonly enforceVersion: boolean;
  readonly exclude: ReadonlyArray<string>;
  readonly parseCompilerOptions: Readonly<Record<string, unknown>>;
  readonly examplesCompilerOptions: Readonly<Record<string, unknown>>;
  // new in fp-ts-docs
  readonly outputs: ReadonlyArray<Output>;
  /** Whether to type-check and run the `@example` blocks. */
  readonly runExamples: boolean;
  /** The longest time, in milliseconds, that one example can run. */
  readonly exampleTimeout: number;
  /** The project's tsconfig, used as the base for parsing and examples. */
  readonly tsconfig: string;
  /**
   * The base URL of the sources, for the "view source" links. `None` hides
   * them.
   */
  readonly sourceUrl: O.Option<string>;
  readonly printWidth: number;
  readonly singleQuote: boolean;
}

const OutputDecoder: D.Decoder<unknown, Output> = D.literal(
  "html",
  "markdown",
  "json",
);

const knownKeys = [
  "projectName",
  "projectHomepage",
  "srcDir",
  "outDir",
  "theme",
  "enableSearch",
  "enforceDescriptions",
  "enforceExamples",
  "enforceVersion",
  "exclude",
  "parseCompilerOptions",
  "examplesCompilerOptions",
  "outputs",
  "runExamples",
  "exampleTimeout",
  "tsconfig",
  "sourceUrl",
  "printWidth",
  "singleQuote",
] as const;

/**
 * The longest delay that a Node timer accepts, and so the longest
 * `exampleTimeout`: 2³¹ - 1 ms, about 24.8 days.
 *
 * @category constants
 * @since 0.1.0
 */
export const MAX_TIMEOUT = 2_147_483_647;

const ConfigDecoder = D.partial({
  projectName: D.string,
  projectHomepage: D.string,
  srcDir: D.string,
  outDir: D.string,
  theme: D.string,
  enableSearch: D.boolean,
  enforceDescriptions: D.boolean,
  enforceExamples: D.boolean,
  enforceVersion: D.boolean,
  exclude: D.array(D.string),
  parseCompilerOptions: D.UnknownRecord,
  examplesCompilerOptions: D.UnknownRecord,
  outputs: D.array(OutputDecoder),
  runExamples: D.boolean,
  // Node takes a timer's delay as a 32-bit integer: it throws on a fraction
  // and cuts anything longer to 1 ms.
  exampleTimeout: pipe(
    D.number,
    D.refine(
      (n): n is number => Number.isInteger(n) && n >= 1 && n <= MAX_TIMEOUT,
      `a whole number of milliseconds from 1 to ${MAX_TIMEOUT}`,
    ),
  ),
  tsconfig: D.string,
  sourceUrl: D.union(D.string, D.literal(false)),
  printWidth: pipe(
    D.number,
    D.refine(
      (n): n is number => Number.isInteger(n) && n >= 40,
      "an integer of at least 40",
    ),
  ),
  singleQuote: D.boolean,
});

/**
 * The keys that a `docs-ts.json` file can hold.
 *
 * @category model
 * @since 0.1.0
 */
export type ConfigFile = D.TypeOf<typeof ConfigDecoder>;

/**
 * Decodes the contents of a configuration file. Every key is optional, and an
 * invalid value gives a `Left` that explains it. It drops unknown keys. To find
 * them, use `unknownKeys`.
 *
 * @category decoders
 * @since 0.1.0
 */
export const decode = (input: unknown): E.Either<string, ConfigFile> =>
  pipe(ConfigDecoder.decode(input), E.mapLeft(D.draw));

/**
 * The keys of a configuration object that fp-ts-docs does not use.
 *
 * @category utils
 * @since 0.1.0
 */
export const unknownKeys = (input: unknown): ReadonlyArray<string> =>
  typeof input === "object" && input !== null && !Array.isArray(input)
    ? pipe(
        Object.keys(input),
        RA.filter((key) => !(knownKeys as ReadonlyArray<string>).includes(key)),
      )
    : [];

// -------------------------------------------------------------------------------------
// package.json
// -------------------------------------------------------------------------------------

const RepositoryDecoder = D.union(
  D.string,
  pipe(
    D.struct({ url: D.string }),
    D.intersect(D.partial({ directory: D.string })),
  ),
);

/**
 * The parts of `package.json` that fp-ts-docs reads. Unlike in docs-ts,
 * `homepage` is optional.
 *
 * @category decoders
 * @since 0.1.0
 */
export const PackageJsonDecoder = pipe(
  D.struct({ name: D.string }),
  D.intersect(D.partial({ homepage: D.string, repository: RepositoryDecoder })),
);

/**
 * What fp-ts-docs reads from `package.json`: `name`, and `homepage` and
 * `repository` when they are there.
 *
 * @category model
 * @since 0.1.0
 */
export type PackageJson = D.TypeOf<typeof PackageJsonDecoder>;

/**
 * Decodes `package.json`, or explains what is missing or invalid.
 *
 * @category decoders
 * @since 0.1.0
 */
export const decodePackageJson = (
  input: unknown,
): E.Either<string, PackageJson> =>
  pipe(
    PackageJsonDecoder.decode(input),
    E.mapLeft((e) => `Unable to decode package.json:\n${D.draw(e)}`),
  );

/**
 * The web address of a git repository, from the forms that `package.json`
 * allows: `github:user/repo`, `user/repo`, `git+https://…`,
 * `git@host:user/repo.git`.
 *
 * @category utils
 * @since 0.1.0
 */
export const repositoryUrl = (
  repository: PackageJson["repository"],
): O.Option<string> => {
  if (repository === undefined) return O.none;
  const raw = (
    typeof repository === "string" ? repository : repository.url
  ).trim();
  const shorthand =
    /^(?:(github|gitlab|bitbucket):)?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(
      raw,
    );
  if (shorthand !== null) {
    const host = {
      github: "github.com",
      gitlab: "gitlab.com",
      bitbucket: "bitbucket.org",
    }[(shorthand[1] ?? "github") as "github" | "gitlab" | "bitbucket"];
    return O.some(`https://${host}/${shorthand[2]}/${shorthand[3]}`);
  }
  const ssh =
    /^(?:git\+)?(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?\/?$/.exec(raw);
  if (ssh !== null) return O.some(`https://${ssh[1]}/${ssh[2]}`);
  const web =
    /^(?:git\+)?(?:https?|git):\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(
      raw,
    );
  if (web !== null) return O.some(`https://${web[1]}/${web[2]}`);
  return O.none;
};

/**
 * Where the "view source" links point: the default branch of the repository,
 * on GitHub or GitLab.
 *
 * @category utils
 * @since 0.1.0
 */
export const defaultSourceUrl = (pkg: PackageJson): O.Option<string> =>
  pipe(
    repositoryUrl(pkg.repository),
    O.filter((url) => /^https:\/\/(github\.com|gitlab\.com)\//.test(url)),
    O.map((url) => {
      const directory =
        typeof pkg.repository === "object" &&
        pkg.repository.directory !== undefined
          ? `${pkg.repository.directory.replace(/^\/+|\/+$/g, "")}/`
          : "";
      return `${url}${url.includes("gitlab.com") ? "/-" : ""}/blob/HEAD/${directory}`;
    }),
  );

// -------------------------------------------------------------------------------------
// defaults
// -------------------------------------------------------------------------------------

/**
 * The defaults of docs-ts, and the defaults of the new keys.
 *
 * @category constructors
 * @since 0.1.0
 */
export const getDefaultConfig = (pkg: PackageJson): Config => ({
  projectName: pkg.name,
  projectHomepage:
    pkg.homepage ?? O.getOrElse(() => "")(repositoryUrl(pkg.repository)),
  srcDir: "src",
  outDir: "docs",
  theme: "pmarsceill/just-the-docs",
  enableSearch: true,
  enforceDescriptions: false,
  enforceExamples: false,
  enforceVersion: true,
  exclude: [],
  parseCompilerOptions: {},
  examplesCompilerOptions: {},
  outputs: ["html"],
  runExamples: true,
  exampleTimeout: 30_000,
  tsconfig: "tsconfig.json",
  sourceUrl: defaultSourceUrl(pkg),
  printWidth: 120,
  singleQuote: true,
});

/**
 * Applies a configuration file over the defaults.
 *
 * @category constructors
 * @since 0.1.0
 */
export const resolve = (defaults: Config, file: ConfigFile): Config => {
  const { sourceUrl, ...rest } = file;
  return {
    ...defaults,
    ...rest,
    outputs: pipe(
      file.outputs ?? defaults.outputs,
      RA.uniq({ equals: (a, b) => a === b }),
    ),
    sourceUrl:
      sourceUrl === undefined
        ? defaults.sourceUrl
        : sourceUrl === false
          ? O.none
          : O.some(sourceUrl.endsWith("/") ? sourceUrl : `${sourceUrl}/`),
  };
};
