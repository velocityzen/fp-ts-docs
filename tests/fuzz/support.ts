import type * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as Config from "../../src/config.ts";
import type { Environment } from "../../src/environment.ts";
import { nodeFileSystem } from "../../src/file-system.ts";
import { memoryLogger } from "../../src/logger.ts";
import type * as M from "../../src/model.ts";
import { parseFiles } from "../../src/parser.ts";
import { createProject, ts } from "../../src/typescript.ts";
import {
  anyText,
  chance,
  commentSafe,
  count,
  identifier,
  pick,
  typeExpression,
} from "../properties/support.ts";
import { right } from "../support.ts";

// -------------------------------------------------------------------------------------
// an in-memory project
// -------------------------------------------------------------------------------------

/** Where the generated library lives; nothing is read from or written to it. */
export const CWD = "/fuzz";
export const FILE = `${CWD}/src/Module.ts`;

const options: ts.CompilerOptions = {
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: [],
  noEmit: true,
};

/** TypeScript's own declaration files, parsed once for every case. */
const library = new Map<string, ts.SourceFile | undefined>();

const host = (text: string): ts.CompilerHost => {
  const base = ts.createCompilerHost(options);
  return {
    ...base,
    getSourceFile: (fileName, languageVersion) => {
      if (fileName === FILE)
        return ts.createSourceFile(fileName, text, languageVersion, true);
      if (!library.has(fileName))
        library.set(fileName, base.getSourceFile(fileName, languageVersion));
      return library.get(fileName);
    },
    fileExists: (fileName) => fileName === FILE || base.fileExists(fileName),
    readFile: (fileName) =>
      fileName === FILE ? text : base.readFile(fileName),
  };
};

/** Parses one module's source as `src/Module.ts` of a library named `fuzz`. */
export const parseSource = (text: string) =>
  parseFiles(createProject([FILE], options, host(text)), CWD, "src", [FILE]);

export const environment = (
  overrides: Config.ConfigFile = {},
): Environment => ({
  cwd: CWD,
  fileSystem: nodeFileSystem,
  logger: memoryLogger(),
  config: Config.resolve(
    Config.getDefaultConfig(
      right(
        Config.decodePackageJson({ name: "fuzz", repository: "acme/fuzz" }),
      ),
    ),
    overrides,
  ),
});

/** Every name the model holds, class members as `Class.member`. */
export const documentedNames = (module: M.Module): ReadonlyArray<string> => [
  ...module.functions.map((d) => d.name),
  ...module.constants.map((d) => d.name),
  ...module.interfaces.map((d) => d.name),
  ...module.typeAliases.map((d) => d.name),
  ...module.exports.map((d) => d.name),
  ...module.classes.flatMap((c) => [
    c.name,
    ...[...c.staticMethods, ...c.methods, ...c.properties].map(
      (m) => `${c.name}.${m.name}`,
    ),
  ]),
];

// -------------------------------------------------------------------------------------
// generated modules
// -------------------------------------------------------------------------------------

/** Whether TypeScript reads the text without a syntax error. */
export const parsesCleanly = (text: string): boolean =>
  (
    ts.createSourceFile(
      FILE,
      text,
      ts.ScriptTarget.Latest,
      true,
    ) as unknown as { readonly parseDiagnostics: ReadonlyArray<unknown> }
  ).parseDiagnostics.length === 0;

/** Words for descriptions: Markdown, HTML and characters that need escaping, never `*\/`. */
const WORDS = [
  "maps",
  "the",
  "value",
  "`code`",
  "*em*",
  "**strong**",
  "_x_",
  "<b>",
  "</b>",
  "&amp;",
  "&",
  "<",
  ">",
  "[link](https://a.dev)",
  "[ref][r]",
  "[r]: https://r.dev",
  "https://b.dev",
  "é",
  "😀",
  "#",
  "-",
  "|",
  "\\",
  "{",
  "}",
  "@",
  "${x}",
  "'",
  '"',
  "~~gone~~",
  "1.",
  "> q",
  "<script>alert(1)</script>",
  "javascript:void(0)",
  "{@link map}",
  "{@link https://a.dev|A}",
  "\t",
  "\u0000",
  "\ufeff",
  "\u202e",
  "\ud800",
  "```",
  "<!--",
  "-->",
  "| a | b |",
  "|---|---|",
];

/** One line of description: words, or any text at all. */
const line = (tc: hegel.TestCase): string =>
  chance(tc)
    ? tc
        .draw(gs.arrays(gs.sampledFrom(WORDS), { minSize: 1, maxSize: 8 }))
        .join(" ")
    : commentSafe(anyText(tc, 300));

const description = (tc: hegel.TestCase): ReadonlyArray<string> =>
  Array.from({ length: count(tc, 1, 4) }, () => (chance(tc) ? line(tc) : ""));

const EXAMPLE_LINES = [
  "import { NAME } from 'fuzz'",
  "import * as F from 'fuzz/Module'",
  "import { pipe } from 'fuzz/lib/Module'",
  "import type { X } from 'fuzz'",
  "import 'fuzz'",
  "import x = require('fuzz')",
  "export {}",
  "assert.deepStrictEqual(NAME, NAME)",
  "assert.ok(true)",
  "const x: number = 1",
  "await Promise.resolve(1)",
  "",
  "  indented()",
  "\tTabbed()",
  "if (x) {",
  "}",
  "`template ${x}`",
  "// a comment",
  "/* a block */",
  "```ts",
  "```",
];

const exampleCode = (tc: hegel.TestCase, name: string): string =>
  Array.from({ length: count(tc, 1, 5) }, () =>
    chance(tc)
      ? pick(tc, EXAMPLE_LINES).replace(/NAME/g, name)
      : commentSafe(anyText(tc, 120)),
  ).join("\n");

/** A tag line: the tags fp-ts-docs reads, with good and bad values, and any other. */
const tagLines = (tc: hegel.TestCase, name: string): ReadonlyArray<string> => {
  switch (count(tc, 0, 10)) {
    case 0:
      return [
        `@since ${pick(tc, ["1.0.0", "2.1.0-beta.1", "0.0.0", "v1", "1", "next", "1.0.0 extra words", "😀", ""])}`.trimEnd(),
      ];
    case 1:
      return [
        `@category ${pick(tc, ["mapping", "constructors", "a b", "A/B", "<b>", "__proto__", "constructor", ""])}`.trimEnd(),
      ];
    case 2:
      return ["@example", ...exampleCode(tc, name).split("\n")];
    case 3:
      return [
        `@deprecated${pick(tc, ["", " use other instead", " - reason"])}`,
      ];
    case 4:
      return [
        pick(tc, ["@internal", "@ignore", "@internal reason", "@ignore\t"]),
      ];
    case 5:
      return [
        `@param ${pick(tc, ["a", "a - the value", "{string} a", ""])}`.trimEnd(),
      ];
    case 6:
      return [
        `@example ${pick(tc, ["<caption>Captioned</caption>", "<caption>Unclosed", "</caption>", "<caption></caption>", "inline code()"])}`,
        exampleCode(tc, name),
      ];
    case 7:
      return [
        `@${pick(tc, ["see", "throws", "todo", "returns", "link", "a1", "SINCE", "Since", "example2"])} ${line(tc)}`,
      ];
    case 8:
      return [
        pick(tc, [
          "@",
          "@@",
          "@ since",
          "@since@category",
          "\t@since 1.0.0",
          "  @category x",
        ]),
      ];
    case 9:
      return [
        `@${tc.draw(gs.text({ alphabet: "abcXYZ019", minSize: 1, maxSize: 12 }))} ${line(tc)}`.trimEnd(),
      ];
    default:
      return [`@since 1.0.0 @category inline`];
  }
};

/** How the comment's lines are framed: ` * `, nothing, tabs or odd spacing. */
const frame = (tc: hegel.TestCase, lines: ReadonlyArray<string>): string => {
  switch (count(tc, 0, 5)) {
    case 0:
      return `/** ${lines.join(" ")} */`;
    case 1:
      return `/**\n${lines.join("\n")}\n*/`;
    case 2:
      return `/**\n${lines.map((l) => `\t* ${l}`).join("\n")}\n\t*/`;
    case 3:
      return `/**${lines.map((l) => `\n   *${l}`).join("")}*/`;
    default:
      return `/**\n${lines.map((l) => (l === "" ? " *" : ` * ${l}`)).join("\n")}\n */`;
  }
};

const comment = (tc: hegel.TestCase, name: string): string => {
  if (!chance(tc)) return "";
  const lines: Array<string> = chance(tc) ? [...description(tc), ""] : [];
  for (let i = count(tc, 0, 5); i > 0; i--) lines.push(...tagLines(tc, name));
  if (chance(tc)) lines.push("@since 1.0.0");
  const framed = frame(tc, lines.join("\n").split("\n"));
  // Nothing inside may end the comment early, such as a framing `*` before a line's `/`.
  const doc = `/**${commentSafe(framed.slice(3, -2))}*/`;
  // Other comments around it: TypeScript keeps the last doc comment.
  const before = pick(tc, [
    "",
    "",
    "// line comment\n",
    "/* block */\n",
    "/** an earlier doc comment */\n",
  ]);
  return `${before}${doc}\n`;
};

/** Names: plain, Unicode, `$`, contextual keywords and the names of `Object.prototype`. */
const name = (tc: hegel.TestCase): string =>
  chance(tc)
    ? identifier(tc)
    : pick(tc, [
        "map",
        "of",
        "flatMap",
        "Maybe",
        "Box",
        "fold",
        "x",
        "_private",
        "$dollar",
        "café",
        "a1",
        "type",
        "async",
        "get",
        "set",
        "declare",
        "readonly",
        "as",
        "from",
        "module",
        "namespace",
        "abstract",
        "is",
        "keyof",
        "infer",
        "satisfies",
        "accessor",
        "global",
        "then",
        "length",
        "name",
        "__defineGetter__",
        "isPrototypeOf",
      ]);

/** A type name: contextual keywords that cannot name a type are left out. */
const typeName = (tc: hegel.TestCase): string => {
  const n = name(tc);
  return [
    "type",
    "infer",
    "keyof",
    "is",
    "readonly",
    "satisfies",
    "declare",
    "abstract",
    "async",
    "as",
    "from",
    "global",
  ].includes(n)
    ? `${n}Type`
    : n;
};

const typeParameters = (tc: hegel.TestCase): string =>
  pick(tc, [
    "<A>",
    "",
    "<A, B>",
    "<A extends string = 'a'>",
    "<const A extends ReadonlyArray<unknown>>",
    "<in out A>",
    "<A = never>",
  ]);

const classMembers = (
  tc: hegel.TestCase,
  className: string,
): ReadonlyArray<string> =>
  [
    `  ${comment(tc, "of")}static of<A>(a: A): ${className}<A> { return new ${className}(a) }`,
    `  ${comment(tc, "kind")}readonly kind: ${typeExpression(tc, 2)} = null as any;`,
    `  ${comment(tc, "get")}get(): ${typeExpression(tc, 2)} { return null as any }`,
    "  private secret = 1;",
    "  #hidden = 2;",
    "  protected guarded(): void {}",
    `  ${comment(tc, "count")}static count = 0;`,
    `  ${comment(tc, "ctor")}constructor(readonly value: A) {}`,
    `  ${comment(tc, "size")}get size(): number { return 1 }`,
    `  ${comment(tc, "size")}set size(value: number) {}`,
    `  ${comment(tc, "index")}[key: string]: any;`,
    "  static { }",
    `  ${comment(tc, "accessor")}accessor field = 1;`,
    `  ${comment(tc, "declared")}declare declared: string;`,
    `  ${comment(tc, "over")}over(a: string): string`,
    `  ${comment(tc, "over")}over(a: number): number`,
    `  over(a: any): any { return a }`,
    `  ${comment(tc, "gen")}*gen(): Generator<number> { yield 1 }`,
    `  ${comment(tc, "later")}async later(): Promise<void> {}`,
    `  ${comment(tc, "self")}self(): this { return this }`,
    `  ${comment(tc, "computed")}['computed' + 1] = 1;`,
    `  ${comment(tc, "quoted")}'quoted key' = 1;`,
    `  ${comment(tc, "numeric")}0 = 1;`,
    // A property may not be called `constructor`.
    `  ${comment(tc, name(tc))}${chance(tc) ? "static " : ""}${identifier(tc).replace(/^constructor$/, "notConstructor")}${chance(tc) ? "?" : ""}: ${typeExpression(tc, 2)};`,
  ].filter(() => chance(tc));

const declaration = (tc: hegel.TestCase): string => {
  const n = name(tc);
  const t = typeName(tc);
  const type = (depth = 2) => typeExpression(tc, depth);
  const doc = comment(tc, n);
  switch (count(tc, 0, 21)) {
    case 0:
      return `${doc}export declare const ${n}: ${type(chance(tc) ? 2 : 4)}`;
    case 1:
      // An arrow function's return type cannot be a bare function type: `(a): (b) => c => d`.
      return chance(tc)
        ? `${doc}export const ${n} = <A>(a: A): Array<${type()}> => a as any`
        : `${doc}export const ${n} = function <A>(a: A): ${type()} { return a as any }`;
    case 2:
      return `${doc}export const ${n} = (a: number) => (b: string) => [a, b] as const`;
    case 3: {
      const overloads = Array.from(
        { length: count(tc, 0, 3) },
        (_, i) => `export function ${n}(a${i}: ${type()}): ${type()}`,
      );
      return `${doc}${[...overloads, `export function ${n}(...args: Array<any>): any { return args }`].join("\n")}`;
    }
    case 4: {
      const members = Array.from({ length: count(tc, 0, 4) }, (_, i) =>
        pick(tc, [
          `  ${comment(tc, `m${i}`)}readonly m${i}${chance(tc) ? "?" : ""}: ${type()}`,
          `  ${comment(tc, `m${i}`)}m${i}<B>(b: B): ${type()}`,
          `  (a: ${type()}): ${type()}`,
          `  new (a: ${type()}): ${type()}`,
          `  [key: string]: any`,
          `  ${comment(tc, "quoted")}'quoted-key': ${type()}`,
          `  ${comment(tc, `m${i}`)}get g${i}(): string`,
        ]),
      );
      return `${doc}export interface ${t}${typeParameters(tc)}${chance(tc) ? " extends Object" : ""} {\n${members.join("\n")}\n}`;
    }
    case 5:
      return `${doc}export type ${t}${typeParameters(tc)} = ${type(chance(tc) ? 2 : 4)}`;
    case 6:
      return `${doc}export ${chance(tc) ? "abstract " : ""}class ${t}<A> {\n${classMembers(tc, t).join("\n")}\n}`;
    case 7:
      return `export {\n  ${comment(tc, n)}${n}${chance(tc) ? ` as ${pick(tc, [name(tc), "default", '"a string name"', "'😀'"])}` : ""}\n}`;
    case 8:
      return `${doc}export * as ${pick(tc, [n, '"string name"'])} from "./${pick(tc, ["Module", "missing", "Module.js", "../outside"])}"`;
    case 9:
      return `${doc}export ${pick(tc, ["let", "var", "const"])} ${n}${chance(tc) ? `: ${type()}` : ""} = ${pick(tc, ["1", "'s'", "[]", "{}", "null as any", "() => 1", "function () {}", "class {}", "Symbol()", "1n", "/re/g", "`t${1}`"])}`;
    case 10:
      return `${doc}export ${pick(tc, ["", "const ", "declare ", "declare const "])}enum ${t} {\n${Array.from({ length: count(tc, 0, 4) }, (_, i) => `  ${comment(tc, `E${i}`)}E${i}${chance(tc) ? ` = ${pick(tc, [String(i), `'e${i}'`])}` : ""}`).join(",\n")}\n}`;
    case 11:
      return `${doc}export ${chance(tc) ? "declare " : ""}namespace ${t} {\n  ${comment(tc, "inner")}export const inner: ${type()}${chance(tc) ? " = null as any" : ""}\n  export type Inner = ${type()}\n}`.replace(
        "declare namespace",
        chance(tc) ? "declare namespace" : "declare module",
      );
    case 12:
      return `${doc}export default ${pick(tc, [`function ${n}() {}`, `class ${t} {}`, "1", "{}", `function* ${n}() {}`, `async function ${n}() {}`, `abstract class ${t} {}`])}`;
    case 13:
      return `${doc}export ${pick(tc, ["async function", "function*", "async function*", "declare function"])} ${n}${typeParameters(tc)}(${pick(tc, ["", "this: Window", "a = 1", "{ a, b }: { a: 1; b: 2 }", "[a]: [1]", "...rest: Array<A>", "a?: string"])})${pick(tc, [": any", ""])}${tc.draw(gs.booleans()) ? " {}" : ""}`.replace(
        /declare function (.*) \{\}$/,
        "declare function $1",
      );
    case 14:
      return `${doc}export const ${pick(tc, [`[${n}, second]`, `{ ${n}, other }`, `{ a: ${n} }`, `[, ${n}]`])} = ${pick(tc, ["[1, 2] as const", "{ a: 1, other: 2 } as any", "null as any"])}`;
    case 15:
      return `${doc}export const ${n} = ${pick(tc, ["{ a: 1 } satisfies Record<string, number>", "1 as const", "<const>['a']", "null!", "[] as unknown as ReadonlyArray<never>"])}`;
    case 16:
      return `${doc}export declare const ${n}: unique symbol`;
    case 17:
      return `${doc}export ${pick(tc, ["type { ", "{ type "])}${t} }`.replace(
        / }$/,
        chance(tc) ? " }" : ` as ${typeName(tc)} }`,
      );
    case 18:
      return `${doc}export * from "./${pick(tc, ["Module", "missing"])}"`;
    case 19:
      return `${doc}export import ${t} = ${pick(tc, ["Inner.Deep", "globalThis"])}`;
    case 20:
      return `declare global {\n  ${comment(tc, n)}interface ${t}Global { a: ${type()} }\n}`;
    default:
      return `${doc}export ${pick(tc, ["const", "let"])} ${n}${count(tc, 0, 3) === 0 ? "" : `, ${n}Second = 2`} = 1`;
  }
};

/** Content before the declarations: a BOM, shebang, directives and imports. */
const preamble = (tc: hegel.TestCase): string =>
  [
    // TypeScript reads a shebang only as the very first characters.
    pick(tc, ["", "", "\ufeff", "#!/usr/bin/env node\n"]),
    chance(tc) ? "" : "'use strict'\n",
    chance(tc)
      ? ""
      : "import type { X } from './missing'\nimport * as Self from './Module'\n",
    "namespace Inner { export namespace Deep {} }\n",
  ].join("");

/** The source of a module: valid TypeScript with every kind of declaration, in any style. */
export const moduleSource = (tc: hegel.TestCase): string => {
  const parts = [
    comment(tc, "Module"),
    ...Array.from({ length: count(tc, 0, 6) }, () => declaration(tc)),
  ];
  const text = preamble(tc) + parts.join(pick(tc, ["\n\n", "\n", ";\n"]));
  switch (count(tc, 0, 4)) {
    case 0:
      return text.replace(/\n/g, "\r\n");
    case 1:
      return text.replace(/^ {2}/gm, "\t");
    default:
      return text;
  }
};

/** Breaks a source with a few random edits: deletions, insertions and duplications. */
export const mutate = (tc: hegel.TestCase, source: string): string => {
  let text = source;
  for (let i = count(tc, 1, 6); i > 0; i--) {
    const at = count(tc, 0, text.length);
    const end = Math.min(text.length, at + count(tc, 0, 30));
    switch (count(tc, 0, 3)) {
      case 0:
        text = text.slice(0, at) + text.slice(end);
        break;
      case 1:
        text =
          text.slice(0, at) +
          pick(tc, [
            "/**",
            "*/",
            "{",
            "}",
            "(",
            "<",
            "export ",
            "@since",
            "\n",
            "'",
            "`",
            "declare ",
            "=>",
            "default ",
            "class {}",
            "\u0000",
            "\ud800",
            "@example\n```",
          ]) +
          text.slice(at);
        break;
      case 2:
        text = text.slice(0, at) + anyText(tc, 60) + text.slice(at);
        break;
      default:
        text = text.slice(0, end) + text.slice(at, end) + text.slice(end);
    }
  }
  return text;
};
