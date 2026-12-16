import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as O from "fp-ts/lib/Option.js";
import { expect, test } from "vitest";
import * as Config from "../../src/config.ts";
import {
  newConfigYml,
  printModule,
  updateConfigYml,
} from "../../src/markdown.ts";
import * as M from "../../src/model.ts";
import { formatSignature } from "../../src/signature.ts";
import {
  anyText,
  chance,
  commentSafe,
  count,
  identifier,
  pick,
  signature,
  soup,
} from "./support.ts";

/** Any configuration of the formatter: the configuration allows any width of 40 or more. */
const options = (tc: hegel.TestCase) => ({
  printWidth: tc.draw(gs.integers({ minValue: 40, maxValue: 200 })),
  singleQuote: tc.draw(gs.booleans()),
});

/** The text as a UTF-8 file holds it: a lone surrogate becomes U+FFFD. */
const wellFormed = (text: string): string =>
  text.replace(/[\u{d800}-\u{dfff}]/gu, "\u{fffd}");

/** One line of text: no line terminator, so that it stays one line of the file. */
const oneLine = (tc: hegel.TestCase): string =>
  soup(tc, 8).replace(/[\n\r\u{2028}\u{2029}]/gu, " ");

/** CommonMark's and YAML's line ends: `\n`, `\r` and `\r\n`. */
const lines = (text: string): ReadonlyArray<string> => text.split(/\r\n|\r|\n/);

// -------------------------------------------------------------------------------------
// code blocks
// -------------------------------------------------------------------------------------

/**
 * The content of each fenced code block of a CommonMark document, as lines.
 * A fence of three or more backticks or tildes opens a block. The block ends
 * at a fence of the same character, at least as long and without an info
 * string, or at the end of the document.
 */
const fencedBlocks = (
  markdown: string,
): ReadonlyArray<ReadonlyArray<string>> => {
  const blocks: Array<ReadonlyArray<string>> = [];
  let open:
    { readonly fence: string; readonly content: Array<string> } | undefined;
  for (const line of lines(markdown)) {
    if (open === undefined) {
      const start = /^ {0,3}(`{3,}|~{3,})(.*)$/su.exec(line);
      const fence = start?.[1] ?? "";
      // The info string of a backtick fence cannot hold a backtick.
      if (fence !== "" && !(fence.startsWith("`") && start?.[2]?.includes("`")))
        open = { fence, content: [] };
    } else {
      const end = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line)?.[1] ?? "";
      // A fence is a run of one character: a longer run of it closes the block too.
      if (end.startsWith(open.fence)) {
        blocks.push(open.content);
        open = undefined;
      } else open.content.push(line);
    }
  }
  if (open !== undefined) blocks.push(open.content);
  return blocks;
};

/** Lines that start with fences, as code that holds Markdown in a template string has. */
const fencedLines = (tc: hegel.TestCase): string =>
  Array.from(
    { length: count(tc, 1, 4) },
    () =>
      `${pick(tc, ["", " ", "   "])}${pick(tc, ["`", "~"]).repeat(count(tc, 0, 6))}${pick(tc, ["", "ts", "`", " "])}${chance(tc) ? soup(tc, 4) : ""}`,
  ).join(pick(tc, ["\n", "\r\n", "\r"]));

/** The code of an example, trimmed as the parser gives it. */
const example = (tc: hegel.TestCase): string =>
  (chance(tc) ? fencedLines(tc) : anyText(tc, 200)).trim();

/** A signature, or one with a comment that holds lines that start with fences. */
const fencedSignature = (tc: hegel.TestCase): string =>
  chance(tc)
    ? signature(tc)
    : `export declare const md: /*\n${commentSafe(fencedLines(tc))}\n*/ string`;

const documentable = (tc: hegel.TestCase, name: string): M.Documentable =>
  M.Documentable(
    name,
    O.none,
    O.none,
    false,
    Array.from({ length: count(tc, 0, 2) }, () => example(tc)),
    O.none,
  );

const signatures = (tc: hegel.TestCase): ReadonlyArray<string> =>
  Array.from({ length: count(tc, 1, 2) }, () => fencedSignature(tc));

test("each example and each signature is the content of its own fenced code block", () => {
  hegel.test((tc) => {
    const functions = Array.from({ length: count(tc, 0, 2) }, () =>
      M.Function(documentable(tc, identifier(tc)), signatures(tc)),
    );
    const methods = Array.from({ length: count(tc, 0, 2) }, () =>
      M.Method(documentable(tc, identifier(tc)), signatures(tc)),
    );
    const classes = chance(tc)
      ? [
          M.Class(
            documentable(tc, identifier(tc)),
            fencedSignature(tc),
            methods,
            [],
            [],
          ),
        ]
      : [];
    const module = M.Module(
      documentable(tc, "m"),
      ["m.ts"],
      "src/m.ts",
      classes,
      [],
      functions,
      [],
      [],
      [],
    );
    const drawn = options(tc);
    const format = formatSignature(drawn);
    const code = [
      ...module.examples,
      ...[...functions, ...classes.flatMap((c) => c.methods)].flatMap((d) => [
        d.signatures.map(format).join("\n"),
        ...d.examples,
      ]),
      ...classes.flatMap((c) => [format(c.signature), ...c.examples]),
    ];
    const page = printModule(module, 1, drawn);
    tc.note(page);
    expect(
      fencedBlocks(page)
        .map((block) => block.join("\n"))
        .sort(),
    ).toEqual(code.map((text) => lines(text).join("\n")).sort());
  });
});

// -------------------------------------------------------------------------------------
// YAML
// -------------------------------------------------------------------------------------

/**
 * A line that YAML reads: printable characters only, so no line break, no
 * control character and no byte order mark.
 */
const PRINTABLE_LINE =
  /^[\t\x20-\x7e\xa0-\u{2027}\u{202a}-\u{d7ff}\u{e000}-\u{fefe}\u{ff00}-\u{fffd}\u{10000}-\u{10ffff}]*$/u;

/** What YAML reads each escape of a double-quoted scalar as, but `\x`, `\u` and `\U`. */
const ESCAPES: Readonly<Record<string, string>> = {
  "0": "\0",
  a: "\x07",
  b: "\b",
  t: "\t",
  "\t": "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
  e: "\x1b",
  " ": " ",
  '"': '"',
  "/": "/",
  "\\": "\\",
  N: "\x85",
  _: "\xa0",
  L: "\u{2028}",
  P: "\u{2029}",
};

/** A scalar in double quotes, with YAML's escapes. */
const DOUBLE_QUOTED =
  /^"((?:[^"\\]|\\(?:x[\da-fA-F]{2}|u[\da-fA-F]{4}|U[\da-fA-F]{8}|[0abt\tnvfre "/\\N_LP]))*)"/u;

/** The text between double quotes as YAML reads it, or undefined for an escape of a surrogate. */
const unescape = (body: string): string | undefined => {
  const invalid: Array<number> = [];
  const value = body.replace(
    /\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/gu,
    (
      _: string,
      x: string | undefined,
      u: string | undefined,
      long: string | undefined,
      named: string | undefined,
    ) => {
      const hex = x ?? u ?? long;
      if (hex === undefined) return ESCAPES[named ?? ""] ?? "";
      const code = parseInt(hex, 16);
      // YAML reads no escape of a surrogate, nor of a code point past U+10FFFF.
      if ((code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) {
        invalid.push(code);
        return "";
      }
      return String.fromCodePoint(code);
    },
  );
  return invalid.length === 0 ? value : undefined;
};

/** What follows a scalar on its line: nothing, or blanks and a comment. */
const AFTER_SCALAR = /^(?:[ \t]+(?:#.*)?)?$/su;

/**
 * Reads the scalar at the start of one line as YAML does in a block: in
 * single quotes, in double quotes, or plain. It gives the value and the rest
 * of the line, or undefined where YAML reads no scalar. A plain scalar is
 * always a string here.
 */
const readScalar = (
  text: string,
): { readonly value: string; readonly rest: string } | undefined => {
  if (!PRINTABLE_LINE.test(text)) return undefined;
  const quoted = /^'((?:[^']|'')*)'/su.exec(text);
  if (quoted !== null)
    return {
      value: (quoted[1] ?? "").replace(/''/g, "'"),
      rest: text.slice(quoted[0].length),
    };
  const doubleQuoted = DOUBLE_QUOTED.exec(text);
  if (doubleQuoted !== null) {
    const value = unescape(doubleQuoted[1] ?? "");
    return value === undefined
      ? undefined
      : { value, rest: text.slice(doubleQuoted[0].length) };
  }
  // No indicator, blank or byte order mark starts a plain scalar. `-`, `?` and `:` start one before a character that is not blank.
  if (
    !/^(?:[^-?:,[\]{}#&*!|>'"%@` \t\u{feff}]|[-?:][^ \t\u{feff}])/u.test(text)
  )
    return undefined;
  // `: ` starts a mapping value and ` #` starts a comment.
  const end = text.search(/:(?:[ \t]|$)|[ \t]#/u);
  const raw = end < 0 ? text : text.slice(0, end);
  return raw.includes("\u{feff}")
    ? undefined
    : { value: raw.replace(/[ \t]+$/u, ""), rest: text.slice(raw.length) };
};

/** The value of `key: value` on one line. */
const readEntry = (line: string, key: string): string | undefined => {
  const value = /^[ \t]+/u.exec(line.slice(key.length + 1));
  const scalar =
    line.startsWith(`${key}:`) && value !== null
      ? readScalar(line.slice(key.length + 1 + value[0].length))
      : undefined;
  return scalar !== undefined && AFTER_SCALAR.test(scalar.rest)
    ? scalar.value
    : undefined;
};

/** The key of `  key:`, the first line of an aux link. */
const readKey = (line: string): string | undefined => {
  const scalar = line.startsWith("  ") ? readScalar(line.slice(2)) : undefined;
  return scalar !== undefined &&
    scalar.rest.startsWith(":") &&
    AFTER_SCALAR.test(scalar.rest.slice(1))
    ? scalar.value
    : undefined;
};

/** The item of `    - item`, the second line of an aux link. */
const readItem = (line: string): string | undefined => {
  const scalar = line.startsWith("    - ")
    ? readScalar(line.slice(6))
    : undefined;
  return scalar !== undefined && AFTER_SCALAR.test(scalar.rest)
    ? scalar.value
    : undefined;
};

/** Text that YAML reads as syntax at the start of a scalar or inside it. */
const YAML_SYNTAX = [
  "Option",
  "[id]",
  "{a}",
  "@",
  "!",
  "*",
  "&",
  "%",
  "`",
  "|",
  ">",
  "'",
  "''",
  '"',
  ",",
  "#",
  " #",
  "\t#",
  ":",
  ": ",
  "-",
  "- ",
  "?",
  "? ",
  " ",
  "\t",
  "\u{feff}",
  "\u{a0}",
];

/** A file or folder name: YAML syntax and any characters, line breaks and control characters included, but no `/`. */
const pathSegment = (tc: hegel.TestCase): string =>
  Array.from({ length: count(tc, 1, 3) }, () =>
    chance(tc) ? pick(tc, YAML_SYNTAX) : soup(tc, 3),
  )
    .join("")
    .replace(/\//g, "");

test("the title of the front matter reads back in YAML as the module's title", () => {
  hegel.test((tc) => {
    const path = [
      ...Array.from({ length: count(tc, 0, 2) }, () => pathSegment(tc)),
      `${pathSegment(tc)}${pick(tc, [".ts", ".d.ts"])}`,
    ];
    const module = M.Module(
      M.Documentable("m", O.none, O.none, false, [], O.none),
      path,
      `src/${path.join("/")}`,
      [],
      [],
      [],
      [],
      [],
      [],
    );
    const title = lines(printModule(module, 1, options(tc)))[1] ?? "";
    tc.note(title);
    expect(readEntry(title, "title")).toBe(wellFormed(M.moduleTitle(module)));
  });
});

// -------------------------------------------------------------------------------------
// _config.yml
// -------------------------------------------------------------------------------------

/**
 * Values with quotes and blanks, with the `$` patterns that a replacement
 * string reads (`$&`, `$'`, `` $` ``, `$$` and `$1`), and with any text after
 * them, line breaks and control characters included.
 */
const value = (tc: hegel.TestCase, plain: string): string =>
  pick(tc, [
    plain,
    "it's",
    "my lib",
    "''",
    "$&",
    "a$'b",
    "$`",
    "$$",
    "$1",
    "x$<name>",
  ]) + (chance(tc) ? soup(tc, 8) : "");

/** Homepages whose header is the GitHub link, as docs-ts decides it. */
const GITHUB = ["https://github.com/", "https://acme.GitHub.io/"];

const configWith = (
  tc: hegel.TestCase,
  homepages: ReadonlyArray<string>,
): Config.Config => ({
  ...Config.getDefaultConfig({ name: "x" }),
  projectName: value(tc, "fp-ts"),
  projectHomepage: `${pick(tc, homepages)}${value(tc, "acme/lib")}`,
  theme: value(tc, "pmarsceill/just-the-docs"),
  enableSearch: tc.draw(gs.booleans()),
});

/**
 * A configuration whose `_config.yml` names the project's GitHub link, the
 * only form that `updateConfigYml` changes: any project name, and a homepage
 * on GitHub.
 */
const gitHubConfig = (tc: hegel.TestCase): Config.Config =>
  configWith(tc, GITHUB);

/** A configuration with any name, and a homepage on GitHub or elsewhere. */
const yamlConfig = (tc: hegel.TestCase): Config.Config =>
  configWith(tc, [...GITHUB, "https://acme.dev/"]);

/**
 * Lines of the user's own: any text, but none that starts with a key the update
 * changes, as `remote_theme:` or `search_enabled:` would.
 */
const ownLines = (tc: hegel.TestCase): ReadonlyArray<string> =>
  Array.from({ length: count(tc, 0, 2) }, () => {
    const line = oneLine(tc);
    return /^(?:remote_theme|search_enabled):|^ {2}['"]/.test(line)
      ? `# ${line}`
      : line;
  });

/** The user's lines before each line of a new `_config.yml`, but the last, and after the end. */
const ownLinesAt = (
  tc: hegel.TestCase,
): ReadonlyMap<number, ReadonlyArray<string>> =>
  // newConfigYml writes 9 lines: the GitHub link is the last two.
  new Map([0, 1, 2, 3, 4, 5, 6, 7, -1].map((i) => [i, ownLines(tc)] as const));

/** Puts the user's lines into a `_config.yml`, but never between the GitHub link's two lines. */
const withOwnLines = (
  yml: string,
  own: ReadonlyMap<number, ReadonlyArray<string>>,
): string =>
  yml
    .split("\n")
    .flatMap((line, i) => [...(own.get(i) ?? []), line])
    .concat(own.get(-1) ?? [])
    .join("\n");

const crlf = (text: string): string => text.replace(/\n/g, "\r\n");

test("updating a _config.yml writes the configuration's lines and keeps every other line", () => {
  hegel.test((tc) => {
    const before = gitHubConfig(tc);
    const after = gitHubConfig(tc);
    const own = ownLinesAt(tc);
    const previous = withOwnLines(newConfigYml(before), own);
    tc.note(previous);
    expect(updateConfigYml(previous, after)).toBe(
      withOwnLines(newConfigYml(after), own),
    );
  });
});

test("updating a _config.yml with CRLF line ends gives the same lines with CRLF line ends", () => {
  hegel.test((tc) => {
    const previous = withOwnLines(
      newConfigYml(gitHubConfig(tc)),
      ownLinesAt(tc),
    );
    const config = gitHubConfig(tc);
    tc.note(previous);
    expect(updateConfigYml(crlf(previous), config)).toBe(
      crlf(updateConfigYml(previous, config)),
    );
  });
});

test("the aux link of a new _config.yml reads back in YAML as the header and the homepage", () => {
  hegel.test((tc) => {
    const config = yamlConfig(tc);
    const [header, homepage] = lines(newConfigYml(config)).slice(-2);
    tc.note(`${header}\n${homepage}`);
    expect({
      header: readKey(header ?? ""),
      homepage: readItem(homepage ?? ""),
    }).toEqual({
      header: config.projectHomepage.toLowerCase().includes("github")
        ? wellFormed(`${config.projectName} on GitHub`)
        : "Homepage",
      homepage: wellFormed(config.projectHomepage),
    });
  });
});
