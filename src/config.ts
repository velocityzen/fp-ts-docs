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

/**
 * The longest delay that a Node timer accepts, and so the longest
 * `exampleTimeout`: 2³¹ - 1 ms, about 24.8 days.
 *
 * @category constants
 * @since 0.1.0
 */
export const MAX_TIMEOUT = 2_147_483_647;

// One decoder for each key of `Config`: `satisfies` makes sure that no key is
// missing and that no key is extra.
const properties = {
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
} satisfies Record<keyof Config, D.Decoder<unknown, unknown>>;

const ConfigDecoder = D.partial(properties);

/** The keys of the configuration file, which are the keys of `Config`. */
const knownKeys: ReadonlySet<string> = new Set(Object.keys(properties));

/**
 * The keys that a `docs-ts.json` file can hold.
 *
 * @category model
 * @since 0.1.0
 */
export type ConfigFile = D.TypeOf<typeof ConfigDecoder>;

/**
 * Explains a decoding error. The text shows the invalid value as JSON. In some
 * versions of Node, `JSON.stringify` runs out of stack on a value that nests
 * thousands of levels deep.
 */
const explain = (error: D.DecodeError): string =>
  pipe(
    O.tryCatch(() => D.draw(error)),
    O.getOrElse(() => "an invalid value nests too deep to show"),
  );

/**
 * Decodes the contents of a configuration file. Every key is optional, and an
 * invalid value gives a `Left` that explains it. It drops unknown keys. To find
 * them, use `unknownKeys`.
 *
 * @category decoders
 * @since 0.1.0
 */
export const decode = (input: unknown): E.Either<string, ConfigFile> =>
  pipe(ConfigDecoder.decode(input), E.mapLeft(explain));

/**
 * The own keys of a configuration object that fp-ts-docs does not use. No key
 * of `Config` is in the list. A key such as `__proto__` or `constructor` is
 * unknown. An array, `null` or any other value that is not an object has no
 * unknown keys.
 *
 * @category utils
 * @since 0.1.0
 */
export const unknownKeys = (input: unknown): ReadonlyArray<string> =>
  typeof input === "object" && input !== null && !Array.isArray(input)
    ? pipe(
        Object.keys(input),
        RA.filter((key) => !knownKeys.has(key)),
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
    E.mapLeft((e) => `Unable to decode package.json:\n${explain(e)}`),
  );

/** A repository on a web host. */
interface Repository {
  /** The host name in lower case, without a user or a port. */
  readonly host: string;
  /** The segments of the path: none is empty, `.` or `..`, and the last has no `.git`. */
  readonly path: ReadonlyArray<string>;
}

const SHORTHAND_HOSTS = {
  github: "github.com",
  gitlab: "gitlab.com",
  bitbucket: "bitbucket.org",
} as const;

/** `user/repo`, with `github:`, `gitlab:` or `bitbucket:` before it or not. */
const SHORTHAND = /^(?:(github|gitlab|bitbucket):)?([\w.-]+(?:\/[\w.-]+)+)$/;

/** The start of a URL: `git+https://`, `https://`, `git://`, `ssh://` and the others. */
const URL_SCHEME = /^(?:git\+)?(?:https?|git|ssh):\/\//i;

/** The scp form of git: `user@host:path`. */
const SCP = /^[^@/:]+@(\[[^\]]*\]|[^@/:]+):(.*)$/;

/** A host, then a colon and a port or the start of the path. */
const HOST_AND_PORT = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/;

/** A host name, or an IPv6 address in brackets. */
const HOST = /^(?:\[[\da-f:.]+\]|[^/@:?#[\]]+)$/i;

/** The text before the first `separator`, or all of the text. */
const before = (text: string, separator: string): string => {
  const index = text.indexOf(separator);
  return index === -1 ? text : text.slice(0, index);
};

/** A segment that a browser reads as `.` or `..`, also when it is percent-encoded. */
const isDotSegment = (segment: string): boolean =>
  /^(?:\.|%2e){1,2}$/i.test(segment);

/**
 * The segments of the repository's own path. GitHub and Bitbucket name a
 * repository `user/repo`, so later segments, as in `user/repo/tree/main`,
 * name a page of it. On GitLab a `-` segment starts a page, as in
 * `group/repo/-/tree/main`, and a repository is in a group. Other hosts keep
 * the whole path.
 */
const ownPath = (
  host: string,
  segments: ReadonlyArray<string>,
): O.Option<ReadonlyArray<string>> => {
  switch (host) {
    case "github.com":
    case "bitbucket.org":
      return segments.length >= 2 ? O.some(segments.slice(0, 2)) : O.none;
    case "gitlab.com": {
      const end = segments.indexOf("-");
      const own = end === -1 ? segments : segments.slice(0, end);
      return own.length >= 2 ? O.some(own) : O.none;
    }
    default:
      return O.some(segments);
  }
};

/**
 * A repository from a host and a path. It removes the query, empty segments,
 * the page after the repository's own path, and the `.git` at the end. A path
 * with a `.` or `..` segment anywhere gives `None`, because a browser reads it.
 */
const repository = (host: string, path: string): O.Option<Repository> => {
  const lower = host.toLowerCase();
  const segments = pipe(
    before(path, "?").split("/"),
    RA.filter((segment) => segment !== ""),
  );
  return pipe(
    HOST.test(host) && !segments.some(isDotSegment)
      ? ownPath(lower, segments)
      : O.none,
    O.chain(
      RA.matchRight(
        (): O.Option<ReadonlyArray<string>> => O.none,
        (init, last) => O.some(RA.append(last.replace(/\.git$/, ""))(init)),
      ),
    ),
    O.filter((own) =>
      own.every((segment) => segment !== "" && !isDotSegment(segment)),
    ),
    O.map((own) => ({ host: lower, path: own })),
  );
};

const parseAddress = (address: string): O.Option<Repository> => {
  // A `#committish` names a commit of the repository.
  const raw = before(address, "#").trim();
  if (/[\s\\\p{Cc}]/u.test(raw)) return O.none;
  const scheme = URL_SCHEME.exec(raw);
  if (scheme !== null) {
    const rest = raw.slice(scheme[0].length);
    const authority = before(rest, "/");
    const path = rest.slice(authority.length);
    const [, host = "", afterColon] =
      HOST_AND_PORT.exec(authority.slice(authority.lastIndexOf("@") + 1)) ?? [];
    // Digits after the colon are a port. npm wrote the path after the colon,
    // as in `git+ssh://git@github.com:user/repo.git`.
    return afterColon === undefined || /^\d*$/.test(afterColon)
      ? repository(host, path)
      : repository(host, `${afterColon}${path}`);
  }
  const scp = SCP.exec(raw);
  if (scp !== null) return repository(scp[1] ?? "", scp[2] ?? "");
  return pipe(
    O.fromNullable(SHORTHAND.exec(raw)),
    O.chain(([, prefix = "github", path = ""]) => {
      const host = SHORTHAND_HOSTS[prefix as keyof typeof SHORTHAND_HOSTS];
      // GitLab has subgroups. GitHub and Bitbucket have a user and a name.
      return host === "gitlab.com" || path.split("/").length === 2
        ? repository(host, path)
        : O.none;
    }),
  );
};

const parseRepository = (
  repository: PackageJson["repository"],
): O.Option<Repository> =>
  pipe(
    O.fromNullable(repository),
    O.map((r) => (typeof r === "string" ? r : r.url)),
    O.chain(parseAddress),
  );

const webAddress = (r: Repository): string =>
  `https://${r.host}/${r.path.join("/")}`;

/**
 * The web address of a git repository, from the forms that `package.json`
 * allows: `github:user/repo`, `gitlab:group/subgroup/repo`,
 * `bitbucket:user/repo`, `user/repo`, `git+https://…`, `ssh://git@host:port/…`
 * and `git@host:user/repo.git`. The address has no user, port, query,
 * `#committish` or `.git`. The host is in lower case. On GitHub and Bitbucket
 * it ends after `user/repo`, and on GitLab before a `-` segment, so the
 * address of a page such as `user/repo/tree/main` names its repository. A
 * relative path, a path with a `.` or `..` segment, a blank or a backslash in
 * the address, or a GitHub, Bitbucket or GitLab path too short for a
 * repository gives `None`.
 *
 * @category utils
 * @since 0.1.0
 */
export const repositoryUrl = (
  repository: PackageJson["repository"],
): O.Option<string> => pipe(parseRepository(repository), O.map(webAddress));

/** Where a host keeps the files of the default branch, under a repository. */
const blobPath = (host: string): O.Option<string> =>
  host === "github.com"
    ? O.some("/blob/HEAD/")
    : host === "gitlab.com"
      ? O.some("/-/blob/HEAD/")
      : O.none;

/**
 * The segments of a directory in the repository, without empty and `.`
 * segments. A `..` segment removes the segment before it. A directory outside
 * the repository gives `None`.
 */
const directorySegments = (
  directory: string,
): O.Option<ReadonlyArray<string>> =>
  pipe(
    directory.split("/"),
    RA.reduce(O.some<ReadonlyArray<string>>([]), (resolved, segment) =>
      pipe(
        resolved,
        O.chain((segments) =>
          segment === "" || segment === "."
            ? O.some(segments)
            : segment === ".."
              ? RA.init(segments)
              : O.some(RA.append(segment)(segments)),
        ),
      ),
    ),
  );

/**
 * Where the "view source" links point: the default branch of the repository,
 * on GitHub or GitLab. The host decides, in any letter case. Then comes
 * `repository.directory`, without empty or `.` segments. A directory outside
 * the repository gives `None`.
 *
 * @category utils
 * @since 0.1.0
 */
export const defaultSourceUrl = (pkg: PackageJson): O.Option<string> =>
  pipe(
    O.Do,
    O.apS("repository", parseRepository(pkg.repository)),
    O.bind("blob", ({ repository }) => blobPath(repository.host)),
    O.apS(
      "directory",
      directorySegments(
        typeof pkg.repository === "object"
          ? (pkg.repository.directory ?? "")
          : "",
      ),
    ),
    O.map(
      ({ repository, blob, directory }) =>
        `${webAddress(repository)}${blob}${directory.map((segment) => `${segment}/`).join("")}`,
    ),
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

/** The object without the keys whose value is `undefined`. */
const definedKeys = <A extends object>(a: A): Partial<A> =>
  Object.fromEntries(
    Object.entries(a).filter(([, value]) => value !== undefined),
  ) as Partial<A>;

/**
 * Applies a configuration file over the defaults, or command-line options over
 * a configuration. A key set to `undefined` is the same as a missing key. A
 * `sourceUrl` of `false`, or of empty or blank text, hides the source links.
 * Any other `sourceUrl` ends with a slash.
 *
 * @category constructors
 * @since 0.1.0
 */
export const resolve = (defaults: Config, file: ConfigFile): Config => {
  const { sourceUrl, outputs, ...rest } = file;
  return {
    ...defaults,
    ...definedKeys(rest),
    outputs: pipe(
      outputs ?? defaults.outputs,
      RA.uniq({ equals: (a, b) => a === b }),
    ),
    sourceUrl:
      sourceUrl === undefined
        ? defaults.sourceUrl
        : // With blank text, the links start at the root of the site.
          sourceUrl === false || sourceUrl.trim() === ""
          ? O.none
          : O.some(sourceUrl.endsWith("/") ? sourceUrl : `${sourceUrl}/`),
  };
};
