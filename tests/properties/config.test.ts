import * as NodePath from "node:path";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { expect, test } from "vitest";
import * as Config from "../../src/config.ts";
import * as Docs from "../../src/docs.ts";
import { nodeFileSystem } from "../../src/file-system.ts";
import { memoryLogger } from "../../src/logger.ts";
import { chance, count, pick, soup } from "./support.ts";

// -------------------------------------------------------------------------------------
// repositories
// -------------------------------------------------------------------------------------

/** A repository: its host in lower case, its groups and its name. */
interface Repository {
  readonly host: string;
  readonly groups: ReadonlyArray<string>;
  readonly name: string;
}

/** Names of users, groups and repositories. Each has a letter, so that none reads as a port, and none ends in `.git`. */
const NAMES = [
  "acme",
  "a",
  "B",
  "fp-ts",
  "io_ts",
  "x.y",
  "2fa",
  "Repo",
  "lib2",
  "a-b.c_d",
  ".config",
  "git",
  "gitlab.com-tools",
  "github.com",
  "gitlab.com",
];

/**
 * A name of a user, group or repository: one of `NAMES`, or any text of
 * letters, digits, `.`, `-` and `_` around a letter. The alphabet has no `g`,
 * so no drawn name ends in `.git`.
 */
const name = (tc: hegel.TestCase): string => {
  if (chance(tc)) return pick(tc, NAMES);
  const around = () =>
    tc.draw(gs.text({ alphabet: "abzABZ019.-_", maxSize: 4 }));
  return `${around()}${pick(tc, ["a", "Z", "q"])}${around()}`;
};

const HOSTS = [
  "github.com",
  "gitlab.com",
  "bitbucket.org",
  "gitlab.example.com",
  "github.example.com",
  "git.sr.ht",
  "codeberg.org",
  "localhost",
];

const SHORTHANDS: Readonly<Record<string, string>> = {
  "github.com": "github",
  "gitlab.com": "gitlab",
  "bitbucket.org": "bitbucket",
};

/** GitHub and Bitbucket have a user and a name. GitLab and other hosts can have subgroups. */
const repository = (tc: hegel.TestCase): Repository => {
  const host = pick(tc, HOSTS);
  const flat = host === "github.com" || host === "bitbucket.org";
  return {
    host,
    groups: Array.from({ length: flat ? 1 : count(tc, 1, 3) }, () => name(tc)),
    name: name(tc),
  };
};

const path = (r: Repository): string => [...r.groups, r.name].join("/");

/** The web address of a repository. */
const webAddress = (r: Repository): string => `https://${r.host}/${path(r)}`;

/** The same host in another letter case. */
const anyCase = (tc: hegel.TestCase, host: string): string =>
  pick(tc, [
    host,
    host.toUpperCase(),
    host.replace(
      /(^|\.)([a-z])/g,
      (_, dot: string, c: string) => `${dot}${c.toUpperCase()}`,
    ),
  ]);

const committish = (tc: hegel.TestCase): string =>
  chance(tc)
    ? ""
    : pick(tc, ["#main", "#v1.0.0", "#semver:^1.0.0", "#", "#a/b#c"]);

/**
 * The path of a page of a repository on GitHub, Bitbucket or GitLab, as in
 * `user/repo/tree/main`. GitLab writes `-` before it, so that it does not
 * read as a subgroup. Other hosts have no page here.
 */
const page = (tc: hegel.TestCase, host: string): string => {
  const segments = Array.from({ length: count(tc, 1, 3) }, () =>
    chance(tc)
      ? pick(tc, [
          "tree",
          "main",
          "blob",
          "HEAD",
          "src",
          "issues",
          "1",
          "x.git",
        ])
      : name(tc),
  );
  return host === "gitlab.com" ? `-/${segments.join("/")}` : segments.join("/");
};

const HAS_PAGES: ReadonlyArray<string> = [
  "github.com",
  "bitbucket.org",
  "gitlab.com",
];

/**
 * Every address that `package.json` allows for a repository: shorthands, URLs
 * with any scheme, user and port, and the scp form of git. Each can have
 * `.git`, a final slash, a `#committish` and blanks around it. On GitHub,
 * Bitbucket and GitLab, the URL of a page of the repository names it too.
 */
const addresses = (
  tc: hegel.TestCase,
  r: Repository,
): ReadonlyArray<string> => {
  const shorthand = SHORTHANDS[r.host];
  const git = () => (chance(tc) ? ".git" : "");
  const slash = () => (chance(tc) ? "/" : "");
  const host = () => anyCase(tc, r.host);
  const forms = [
    `${pick(tc, ["https", "http", "git+https", "git", "HTTPS"])}://${pick(tc, ["", "user@", "user:secret@"])}${host()}${pick(tc, ["", ":443", ":8080"])}/${path(r)}${git()}${slash()}`,
    `${pick(tc, ["ssh", "git+ssh"])}://git@${host()}${pick(tc, ["", ":22", ":2222"])}/${path(r)}${git()}${slash()}`,
    // npm wrote the path after a colon in git+ssh URLs.
    `git+ssh://git@${host()}:${path(r)}${git()}`,
    `git@${host()}:${path(r)}${git()}${slash()}`,
    ...(HAS_PAGES.includes(r.host)
      ? [
          `${pick(tc, ["https", "git+https"])}://${host()}/${path(r)}${git()}/${page(tc, r.host)}${slash()}`,
        ]
      : []),
    ...(shorthand === undefined ? [] : [`${shorthand}:${path(r)}${git()}`]),
    ...(r.host === "github.com" ? [`${path(r)}${git()}`] : []),
  ];
  return forms.map(
    (form) =>
      `${pick(tc, ["", " "])}${form}${committish(tc)}${pick(tc, ["", " ", "\n"])}`,
  );
};

/** A repository field: the address, or an object with it. */
const field = (
  tc: hegel.TestCase,
  text: string,
): Config.PackageJson["repository"] => (chance(tc) ? text : { url: text });

test("every address of a repository that package.json allows gives the same web address", () => {
  hegel.test((tc) => {
    const r = repository(tc);
    for (const text of addresses(tc, r)) {
      tc.note(JSON.stringify(text));
      expect(Config.repositoryUrl(field(tc, text)), text).toEqual(
        O.some(webAddress(r)),
      );
    }
  });
});

test("a relative path, or an address with a . or .. segment in its path, names no repository", () => {
  hegel.test((tc) => {
    const r = repository(tc);
    const dot = pick(tc, ["..", ".", "%2e", "%2E%2e", ".%2e"]);
    const segments = [...r.groups, r.name];
    const at = count(tc, 0, segments.length - 1);
    const broken = segments.map((s, i) => (i === at ? dot : s));
    const texts = [
      ...addresses(tc, {
        host: r.host,
        groups: broken.slice(0, -1),
        name: broken.at(-1) ?? dot,
      }),
      `${pick(tc, ["../", "./"])}${path(r)}`,
    ];
    for (const text of texts) {
      tc.note(JSON.stringify(text));
      expect(Config.repositoryUrl(text), text).toEqual(O.none);
    }
  });
});

/** Pieces of repository addresses, good and broken, so that random addresses hit every branch. */
const PIECES = [
  "a",
  "B",
  "acme",
  "github.com",
  "GitLab.com",
  "user@",
  "u:p@",
  "git@",
  "@",
  ":",
  ":2222",
  ":x",
  "/",
  "//",
  ".",
  "..",
  "%2e",
  "%2E.",
  ".git",
  "#main",
  "#",
  "?x=1",
  "?",
  "[::1]",
  "[",
  "]",
  "-",
  "_",
  " ",
  "\t",
  "\\",
  "\u00a0",
];

const PREFIXES = [
  "",
  "github:",
  "gitlab:",
  "bitbucket:",
  "gist:",
  "https://",
  "HTTP://",
  "git+https://",
  "git://",
  "ssh://",
  "git+ssh://",
  "git@",
  "file:",
  "./",
  "../",
];

const SEPARATORS = ["/", "/", "//", ":", "@", ""];

/** A prefix, then pieces and random text, mostly between separators. */
const hostileAddress = (tc: hegel.TestCase): string =>
  pick(tc, PREFIXES) +
  Array.from(
    { length: count(tc, 0, 8) },
    () => (chance(tc) ? pick(tc, PIECES) : soup(tc, 2)) + pick(tc, SEPARATORS),
  ).join("");

/** A segment that a browser reads as `.` or `..`, also when percent-encoded. */
const isDotSegment = (segment: string): boolean =>
  /^(?:\.|%2e){1,2}$/i.test(segment);

test("a repository's web address has no user, port, query, fragment, blank, empty segment or dot segment", () => {
  hegel.test((tc) => {
    const text = hostileAddress(tc);
    tc.note(JSON.stringify(text));
    const url = O.toUndefined(Config.repositoryUrl(text));
    if (url === undefined) return;
    tc.note(url);
    const parts = /^https:\/\/([^/]+)((?:\/[^/]+)+)$/.exec(url);
    expect(parts, url).not.toBeNull();
    const [, host = "", rest = ""] = parts ?? [];
    expect(host).toBe(host.toLowerCase());
    expect(host).toMatch(/^(?:\[[^\]]*\]|[^@:[\]]+)$/);
    expect(url).not.toMatch(/[\s?#\\]/);
    expect(rest.split("/").slice(1).filter(isDotSegment)).toEqual([]);
  });
});

// -------------------------------------------------------------------------------------
// source URLs
// -------------------------------------------------------------------------------------

test("source links go to /blob/HEAD/ on GitHub, to /-/blob/HEAD/ on GitLab, and nowhere on other hosts", () => {
  hegel.test((tc) => {
    const r = repository(tc);
    const blob =
      r.host === "github.com"
        ? O.some("/blob/HEAD/")
        : r.host === "gitlab.com"
          ? O.some("/-/blob/HEAD/")
          : O.none;
    for (const text of addresses(tc, r)) {
      tc.note(JSON.stringify(text));
      expect(
        Config.defaultSourceUrl({ name: "p", repository: field(tc, text) }),
        text,
      ).toEqual(O.map((path: string) => `${webAddress(r)}${path}`)(blob));
    }
  });
});

/** A directory with the given names, written with any of the empty, `.` and `..` segments that mean the same. */
const directory = (
  tc: hegel.TestCase,
  names: ReadonlyArray<string>,
): string => {
  const noise = () =>
    Array.from({ length: count(tc, 0, 2) }, () =>
      pick(tc, ["", ".", `${name(tc)}/..`]),
    );
  const segments = [...noise(), ...names.flatMap((n) => [n, ...noise()])];
  return `${pick(tc, ["", "/", "./"])}${segments.join("/")}${pick(tc, ["", "/"])}`;
};

const monorepo = (tc: hegel.TestCase): Repository => ({
  host: pick(tc, ["github.com", "gitlab.com"]),
  groups: [name(tc)],
  name: name(tc),
});

test("the source URL has no empty or dot segment after the scheme", () => {
  hegel.test((tc) => {
    const r = monorepo(tc);
    const names = Array.from({ length: count(tc, 0, 3) }, () => name(tc));
    const dir = directory(tc, names);
    tc.note(JSON.stringify(dir));
    const url = Config.defaultSourceUrl({
      name: "p",
      repository: { url: webAddress(r), directory: dir },
    });
    expect(O.isSome(url)).toBe(true);
    const segments = O.getOrElse(() => "")(url)
      .slice("https://".length)
      .split("/");
    // The URL ends with a slash: only the last segment is empty.
    expect(
      segments.slice(0, -1).filter((s) => s === "" || isDotSegment(s)),
    ).toEqual([]);
  });
});

test("the source URL ends with the package's directory inside the repository", () => {
  hegel.test((tc) => {
    const r = monorepo(tc);
    const names = Array.from({ length: count(tc, 0, 3) }, () => name(tc));
    const dir = directory(tc, names);
    tc.note(JSON.stringify(dir));
    const blob = r.host === "gitlab.com" ? "/-/blob/HEAD/" : "/blob/HEAD/";
    expect(
      Config.defaultSourceUrl({
        name: "p",
        repository: { url: pick(tc, addresses(tc, r)), directory: dir },
      }),
    ).toEqual(
      O.some(`${webAddress(r)}${blob}${names.map((n) => `${n}/`).join("")}`),
    );
  });
});

// -------------------------------------------------------------------------------------
// resolve
// -------------------------------------------------------------------------------------

const defaults = Config.getDefaultConfig({ name: "p", repository: "acme/lib" });

/** The keys of the configuration, which are the keys of the configuration file too. */
const KEYS = Object.keys(defaults) as ReadonlyArray<keyof Config.ConfigFile>;

/** A valid value for each key of the configuration file. */
const value = (tc: hegel.TestCase, key: keyof Config.ConfigFile): unknown => {
  switch (key) {
    case "projectName":
    case "projectHomepage":
    case "srcDir":
    case "outDir":
    case "theme":
    case "tsconfig":
      return pick(tc, ["lib", "src", "", "site", "a/b", soup(tc, 4)]);
    case "enableSearch":
    case "enforceDescriptions":
    case "enforceExamples":
    case "enforceVersion":
    case "runExamples":
    case "singleQuote":
      return chance(tc);
    case "exclude":
      return Array.from({ length: count(tc, 0, 2) }, () =>
        pick(tc, ["src/internal.ts", "**/*.test.ts", ""]),
      );
    case "parseCompilerOptions":
    case "examplesCompilerOptions":
      return pick(tc, [{}, { strict: true }, { target: "es2020" }]);
    case "outputs":
      return Array.from({ length: count(tc, 0, 3) }, () =>
        pick(tc, ["html", "markdown", "json"] as const),
      );
    case "exampleTimeout":
      return count(tc, 1, Config.MAX_TIMEOUT);
    case "sourceUrl":
      return pick(tc, [false, "https://example.com/src", "https://e.com/"]);
    case "printWidth":
      return count(tc, 40, 200);
  }
};

/** A configuration file with some of the keys, as `decode` gives it. */
const configFile = (tc: hegel.TestCase): Config.ConfigFile => {
  const file = Object.fromEntries(
    KEYS.filter(() => chance(tc)).map((key) => [key, value(tc, key)]),
  );
  const decoded = Config.decode(file);
  if (E.isLeft(decoded)) throw new Error(decoded.left);
  return decoded.right;
};

const without = (
  file: Config.ConfigFile,
  key: keyof Config.ConfigFile,
): Config.ConfigFile =>
  Object.fromEntries(Object.entries(file).filter(([k]) => k !== key));

test("a key set to undefined is the same as a missing key", () => {
  hegel.test((tc) => {
    const file = configFile(tc);
    const key = pick(tc, KEYS);
    tc.note(key);
    expect(
      Config.resolve(defaults, { ...file, [key]: undefined }),
    ).toStrictEqual(Config.resolve(defaults, without(file, key)));
  });
});

test("a source URL of blank text hides the source links, as false does", () => {
  hegel.test((tc) => {
    const sourceUrl = Array.from({ length: count(tc, 0, 4) }, () =>
      pick(tc, [" ", "\t", "\n", "\r\n", "\u00a0", "\u2028", "\ufeff"]),
    ).join("");
    tc.note(JSON.stringify(sourceUrl));
    expect(
      Config.resolve(defaults, { ...configFile(tc), sourceUrl }).sourceUrl,
    ).toEqual(O.none);
  });
});

/** A project with a package.json and a configuration file, in memory. */
const capabilities = (file: Config.ConfigFile) => {
  const cwd = NodePath.resolve("/project");
  const files = new Map([
    [
      NodePath.join(cwd, "package.json"),
      JSON.stringify({ name: "p", repository: "acme/lib" }),
    ],
    [NodePath.join(cwd, "docs-ts.json"), JSON.stringify(file)],
  ]);
  return {
    cwd,
    logger: memoryLogger(),
    fileSystem: {
      ...nodeFileSystem,
      readFile: (path: string) =>
        TE.fromOption(() => `no ${path}`)(O.fromNullable(files.get(path))),
      exists: (path: string) => TE.right(files.has(path)),
    },
  };
};

test("an override set to undefined keeps the configuration file's value", async () => {
  await hegel.testAsync(async (tc) => {
    const file = configFile(tc);
    const key = pick(tc, KEYS);
    const overrides = without(configFile(tc), key);
    tc.note(`${key} ${JSON.stringify(file)} ${JSON.stringify(overrides)}`);
    const read = (o: Config.ConfigFile) =>
      Docs.readConfig({ overrides: o })(capabilities(file))();
    expect(await read({ ...overrides, [key]: undefined })).toStrictEqual(
      await read(overrides),
    );
  });
});

// -------------------------------------------------------------------------------------
// unknown keys
// -------------------------------------------------------------------------------------

const OTHER_KEYS = [
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "valueOf",
  "prototype",
  "srcdir",
  "",
  "0",
];

/** Any JSON value, as `JSON.parse` builds it: `__proto__` is an own key there. */
const json: gs.PrintableGenerator<unknown> = gs.recursive(
  gs.oneOf<unknown>(
    gs.just(null),
    gs.booleans(),
    gs.integers({ minValue: -10, maxValue: 10 }),
    gs.text({ maxSize: 6 }),
  ),
  (inner) =>
    gs.oneOf<unknown>(
      gs.arrays(inner, { maxSize: 4 }),
      gs
        .maps(
          gs.oneOf(
            gs.sampledFrom([...KEYS]),
            gs.sampledFrom(OTHER_KEYS),
            gs.text({ maxSize: 6 }),
          ),
          inner,
          { maxSize: 8 },
        )
        .map((m): unknown => JSON.parse(JSON.stringify(Object.fromEntries(m)))),
    ),
);

test("the unknown keys are the object's own keys that the configuration does not have", () => {
  hegel.test((tc) => {
    const input = tc.draw(json);
    const unknown = Config.unknownKeys(input);
    const own =
      typeof input === "object" && input !== null && !Array.isArray(input)
        ? Object.keys(input)
        : [];
    expect([...unknown].sort()).toEqual(
      own
        .filter((key) => !(KEYS as ReadonlyArray<string>).includes(key))
        .sort(),
    );
  });
});
