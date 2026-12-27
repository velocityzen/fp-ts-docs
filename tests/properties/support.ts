/**
 * Generators shared by the properties and the fuzzers. Each mixes realistic
 * input with hostile input: any Unicode, lone surrogates, control characters,
 * huge repetitions and every corner of TypeScript's type syntax.
 */
import type * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { ts } from "../../src/typescript.ts";

export const pick = <A>(tc: hegel.TestCase, values: ReadonlyArray<A>): A =>
  tc.draw(gs.sampledFrom([...values]));
export const count = (tc: hegel.TestCase, min: number, max: number): number =>
  tc.draw(gs.integers({ minValue: min, maxValue: max }));
export const chance = (tc: hegel.TestCase): boolean => tc.draw(gs.booleans());

// -------------------------------------------------------------------------------------
// text
// -------------------------------------------------------------------------------------

/** Pieces of TypeScript, Markdown, HTML and awkward Unicode, so random text hits the interesting cases. */
export const FRAGMENTS = [
  // TypeScript
  "a",
  "Foo",
  "x1",
  "_",
  "$",
  "<",
  ">",
  "(",
  ")",
  "{",
  "}",
  "[",
  "]",
  "=>",
  "=",
  "|",
  "&",
  "?",
  ":",
  ";",
  ",",
  ".",
  "...",
  "'",
  '"',
  "`",
  "${",
  "}`",
  "/",
  "*",
  "**",
  "//",
  "/*",
  "*/",
  "/**",
  "\\",
  "\\'",
  '\\"',
  "\\u{1F600}",
  "1",
  "0x1f",
  "1_000n",
  "1.5e3",
  "-1",
  "const",
  "type",
  "export",
  "declare",
  "extends",
  "keyof",
  "infer",
  "typeof",
  "readonly",
  "new",
  "abstract",
  "asserts",
  "is",
  "unique symbol",
  "@",
  "#private",
  "?.",
  "??",
  "!",
  // Markdown and HTML
  "#",
  "-",
  "+",
  "~",
  "~~",
  "_x_",
  "*x*",
  "**x**",
  "<b>",
  "</b>",
  "<script>",
  "</script>",
  "<!--",
  "-->",
  "]]>",
  "&amp;",
  "&#39;",
  "&#x27;",
  "&",
  "[a](b)",
  "[a][r]",
  "[r]: https://r.dev",
  "![i](s)",
  "<https://a.dev>",
  "https://b.dev",
  "javascript:alert(1)",
  "```",
  "```ts",
  "~~~",
  "> ",
  "- ",
  "* ",
  "1. ",
  "| a |",
  "|---|",
  ":--",
  "    ",
  "  \n",
  "---",
  "===",
  "\\*",
  '<p align="center">',
  // whitespace and line breaks
  " ",
  "  ",
  "\t",
  "\n",
  "\n\n",
  "\r\n",
  "\r",
  "\u2028",
  "\u2029",
  "\u00a0",
  "\u3000",
  "\u000b",
  "\f",
  // awkward Unicode
  "\u0000",
  "\ufeff",
  "\u200b",
  "\u200d",
  "\u202e",
  "e\u0301",
  "é",
  "ß",
  "İ",
  "ﬁ",
  "Ω",
  "😀",
  "👩‍👩‍👧",
  "🇺🇦",
  "\ud800",
  "\udfff",
  "\uffff",
  "𝔘",
  "ǅ",
];

/** Short random text built from `FRAGMENTS` and arbitrary characters. */
export const soup = (tc: hegel.TestCase, maxSize = 40): string =>
  tc
    .draw(
      gs.arrays(gs.oneOf(gs.sampledFrom(FRAGMENTS), gs.text({ maxSize: 3 })), {
        maxSize,
      }),
    )
    .join("");

/** Links and images in Markdown and in HTML, reference definitions and code, with relative targets. */
export const LINK_FRAGMENTS = [
  "[a](./b.md)",
  "[a](b.md#c)",
  "![i](img/i.png)",
  "[a](<s p.md>)",
  "[a](../up.md)",
  "[a][r]",
  "[r]",
  "![i][r]",
  "\n[r]: docs/r.md\n",
  '\n[r]: ./r.md "t"\n',
  "`[c](c.md)`",
  "\n```\n[d](d.md)\n```\n",
  "\n```md\n[e](e.md)\n```\n",
  "[a](#top)",
  "[a](/root.md)",
  "<https://x.dev>",
  '<img src="i.png">',
  '\n<p align="center">\n<img src=\'./i.svg\' alt="x">\n</p>\n',
  '<picture><source srcset="d.svg 2x, ./e.svg"><img src=f.png></picture>',
  '<img src="a&amp;b.png" data-src="g.png">',
  '<a href="x.md">x</a>',
  "<a href='./y.md' title=\"t\">y</a>",
  "<A HREF=z.md>z</A>",
  "<a name=top></a>",
  '\n<p>\n<a href="docs/"><img src=logo.png></a>\n</p>\n',
  '<img alt=" src=x" src="y.png">',
  "<a title='href=w' href=w.md>w</a>",
  "\n\n",
  "\n",
];

/** Markdown with links and images: the fragments above among any other text. */
export const linkedMarkdown = (tc: hegel.TestCase): string =>
  Array.from({ length: count(tc, 0, 20) }, () =>
    chance(tc) ? pick(tc, LINK_FRAGMENTS) : soup(tc, 4),
  ).join("");

/**
 * The URL of each candidate of a `srcset`. HTML ends a URL at a blank: a tab,
 * a line break, a form feed or a space.
 */
export const srcsetUrls = (value: string): ReadonlyArray<string> =>
  value
    .split(/,[\t\n\f\r ]+/)
    .map((candidate) => candidate.split(/[\t\n\f\r ]/)[0] ?? "");

/** A character reference other than the five of XML: the converter leaves such a value as it is. */
export const OTHER_REFERENCE = /&(?!amp;|lt;|gt;|quot;|apos;)[\w#]/;

/** An `a`, `img` or `source` tag. As in the converter, a `>` in a value ends it. */
const URL_TAG = /<(a|img|source)(?=[\s/>])[^<>]*>/gi;

/**
 * An attribute as HTML reads it: a name, then `=` and a value in double
 * quotes, in single quotes or bare. Quoted text is read whole, so a name
 * inside a value is not an attribute.
 */
const TAG_ATTRIBUTE =
  /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?|"[^"]*"|'[^']*'/g;

/** The attributes with a value of the `a`, `img` and `source` tags of HTML, names in lower case, values as written. */
export const urlAttributes = (
  html: string,
): ReadonlyArray<{
  readonly tag: string;
  readonly attribute: string;
  readonly value: string;
}> =>
  Array.from(html.matchAll(URL_TAG)).flatMap(([tag, name = ""]) =>
    Array.from(tag.slice(1 + name.length).matchAll(TAG_ATTRIBUTE)).flatMap(
      ([, attribute, double, single, bare]) => {
        const value = double ?? single ?? bare;
        return attribute === undefined || value === undefined
          ? []
          : [
              {
                tag: name.toLowerCase(),
                attribute: attribute.toLowerCase(),
                value,
              },
            ];
      },
    ),
  );

/** UTF-16 code units, lone surrogates included: strings no Unicode generator makes. */
const codeUnits = (tc: hegel.TestCase, maxSize: number): string =>
  String.fromCharCode(
    ...tc.draw(
      gs.arrays(gs.integers({ minValue: 0, maxValue: 0xffff }), { maxSize }),
    ),
  );

/** One short motif repeated many times (`*a*a*a`, `[[[[`, `- - - -`), the shape that breaks regular expressions. */
const repeated = (tc: hegel.TestCase, maxLength: number): string => {
  const motif = soup(tc, 4) || "(";
  return (
    motif.repeat(
      count(tc, 1, Math.max(1, Math.floor(maxLength / motif.length))),
    ) + soup(tc, 3)
  );
};

/** Any string at all: structured fragments, any Unicode, raw code units, repetitions or nothing. */
export const anyText = (tc: hegel.TestCase, maxLength = 2000): string => {
  switch (count(tc, 0, 5)) {
    case 0:
      return soup(tc, 60);
    case 1:
      return tc.draw(gs.text({ maxSize: Math.min(maxLength, 300) }));
    case 2:
      return codeUnits(tc, Math.min(maxLength, 300));
    case 3:
      return repeated(tc, maxLength);
    case 4:
      return Array.from({ length: count(tc, 1, 4) }, () =>
        chance(tc) ? soup(tc, 20) : tc.draw(gs.text({ maxSize: 40 })),
      ).join(pick(tc, ["\n", "\r\n", " ", ""]));
    default:
      return "";
  }
};

/** Text that cannot end a block comment. */
export const commentSafe = (text: string): string =>
  text.replace(/\*\//g, "* /");

/** A block comment with any text in it, line breaks included. */
const blockComment = (tc: hegel.TestCase): string =>
  `/* ${commentSafe(soup(tc, 4))} */`;

/** A line comment or a block comment: either one can end a line. */
const lineEndComment = (tc: hegel.TestCase): string =>
  chance(tc)
    ? `// ${soup(tc, 4).replace(/[\n\r\u2028\u2029]/g, " ")}`
    : blockComment(tc);

// -------------------------------------------------------------------------------------
// TypeScript
// -------------------------------------------------------------------------------------

/** Identifiers: plain, Unicode, `$` and `_`, very long, and names that clash with object keys. */
export const identifier = (tc: hegel.TestCase): string =>
  pick(tc, [
    "A",
    "B",
    "a",
    "map",
    "Option",
    "Either",
    "AsyncIterable",
    "ReadonlyArray",
    "ALongTypeNameThatForcesBreaks",
    "aVeryLongParameterNameIndeed",
    "$",
    "_",
    "$dollar",
    "_private",
    "café",
    "ñandú",
    "Ωmega",
    "𝔘nicode",
    "x1",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "valueOf",
    "prototype",
    "an_identifier_that_is_much_longer_than_any_reasonable_name_would_ever_be",
  ]);

const stringLiteral = (tc: hegel.TestCase): string =>
  pick(tc, [
    "'a'",
    '"b"',
    "''",
    "'it\\'s'",
    '"say \\"hi\\""',
    "'\\n\\t'",
    "'é😀'",
    "'\\u{1F600}'",
    "'a\\\\'",
    '"\'"',
    "'\"'",
  ]);

const numberLiteral = (tc: hegel.TestCase): string =>
  pick(tc, [
    "0",
    "1",
    "-1",
    "1.5",
    "1e3",
    "0x1F",
    "0b101",
    "1_000",
    "10n",
    "-0",
  ]);

interface Type {
  readonly text: string;
  /** Needs parentheses as a union member or array element. */
  readonly loose: boolean;
}

const tight = (text: string): Type => ({ text, loose: false });
const loose = (text: string): Type => ({ text, loose: true });
const wrapped = (t: Type): string => (t.loose ? `(${t.text})` : t.text);

const typeParameters = (tc: hegel.TestCase, depth: number): string => {
  if (!chance(tc)) return "";
  const parameters = Array.from({ length: count(tc, 1, 3) }, (_, i) => {
    const name = ["A", "B", "C"][i] ?? "A";
    const constraint = chance(tc)
      ? ` extends ${typeOf(tc, depth - 1).text}`
      : "";
    const fallback = chance(tc) ? ` = ${typeOf(tc, depth - 1).text}` : "";
    return `${chance(tc) ? "const " : ""}${name}${constraint}${fallback}`;
  });
  return `<${parameters.join(", ")}>`;
};

/**
 * A destructuring pattern, as declaration files keep it: shorthand, renamed
 * and nested elements, holes and rest elements, but no default values.
 */
const bindingPattern = (tc: hegel.TestCase, depth: number): string => {
  const target = (i: number): string =>
    depth > 0 && count(tc, 0, 2) === 0
      ? bindingPattern(tc, depth - 1)
      : `${identifier(tc)}${depth}${i}`;
  const size = count(tc, 0, 4);
  if (chance(tc)) {
    const elements = Array.from({ length: size }, (_, i) => {
      if (chance(tc)) return `${identifier(tc)}${depth}${i}`;
      const key = pick(tc, [
        `${identifier(tc)}${i}`,
        stringLiteral(tc),
        numberLiteral(tc).replace("-", ""),
        `[${identifier(tc)}]`,
      ]);
      return `${key}: ${target(i)}`;
    });
    const rest = chance(tc) ? [`...${identifier(tc)}${depth}${size}`] : [];
    return `{ ${[...elements, ...rest].join(", ")} }`;
  }
  // An empty element is a hole: `[, b]` skips the first element.
  const elements = Array.from({ length: size }, (_, i) =>
    count(tc, 0, 3) === 0 ? "" : target(i),
  );
  const hole = elements[elements.length - 1] === "" ? "," : "";
  const rest = chance(tc) ? [`...${target(size)}`] : [];
  return rest.length > 0
    ? `[${[...elements, ...rest].join(", ")}]`
    : `[${elements.join(", ")}${hole}]`;
};

const parameters = (tc: hegel.TestCase, depth: number): string =>
  Array.from({ length: count(tc, 0, 3) }, (_, i) => {
    const name = `${identifier(tc)}${i}`;
    switch (count(tc, 0, 5)) {
      case 0:
        return `${name}?: ${typeOf(tc, depth - 1).text}`;
      case 1:
        return `...${name}: ${wrapped(typeOf(tc, depth - 1))}[]`;
      case 2:
        return `this: ${typeOf(tc, depth - 1).text}`;
      case 3: {
        // A destructured parameter: optional when it had a default value, and
        // without a type only in source text.
        const pattern = bindingPattern(tc, 2);
        if (chance(tc))
          return `...${pattern}: ${wrapped(typeOf(tc, depth - 1))}[]`;
        return count(tc, 0, 4) === 0
          ? pattern
          : `${pattern}${chance(tc) ? "?" : ""}: ${typeOf(tc, depth - 1).text}`;
      }
      default:
        return `${name}: ${typeOf(tc, depth - 1).text}`;
    }
  }).join(", ");

const member = (tc: hegel.TestCase, depth: number, i: number): string => {
  const name = `${identifier(tc)}${i}`;
  const type = () => typeOf(tc, depth - 1).text;
  switch (count(tc, 0, 7)) {
    case 0:
      return `${name}(${parameters(tc, depth)}): ${type()}`;
    case 1:
      return `(${parameters(tc, depth)}): ${type()}`;
    case 2:
      return `new (${parameters(tc, depth)}): ${type()}`;
    case 3:
      return `[key: ${pick(tc, ["string", "number", "symbol"])}]: ${type()}`;
    case 4:
      return `get ${name}(): ${type()}`;
    case 5:
      return `${chance(tc) ? "readonly " : ""}${pick(tc, [stringLiteral(tc), numberLiteral(tc).replace("-", ""), `[${identifier(tc)}]`])}?: ${type()}`;
    default:
      return `${chance(tc) ? "readonly " : ""}${name}${chance(tc) ? "?" : ""}: ${type()}`;
  }
};

const typeOf = (tc: hegel.TestCase, depth: number): Type => {
  const kind = count(tc, 0, depth <= 0 ? 3 : 22);
  const inner = () => typeOf(tc, depth - 1);
  switch (kind) {
    case 0:
      return tight(
        pick(tc, [
          "A",
          "B",
          "string",
          "number",
          "boolean",
          "bigint",
          "symbol",
          "object",
          "never",
          "unknown",
          "any",
          "void",
          "undefined",
          "null",
          "this",
          "true",
        ]),
      );
    case 1:
      return tight(stringLiteral(tc));
    case 2:
      return tight(numberLiteral(tc));
    case 3:
      return tight(identifier(tc));
    case 4:
      return tight(
        `${identifier(tc)}<${Array.from({ length: count(tc, 1, 3) }, () => inner().text).join(", ")}>`,
      );
    case 5:
      return tight(
        `${identifier(tc)}.${identifier(tc)}${chance(tc) ? `.${identifier(tc)}` : ""}`,
      );
    case 6:
    case 7:
      return loose(
        `${typeParameters(tc, depth)}(${parameters(tc, depth)}) => ${inner().text}`,
      );
    case 8:
      return loose(
        `${chance(tc) ? "abstract " : ""}new ${typeParameters(tc, depth)}(${parameters(tc, depth)}) => ${inner().text}`,
      );
    case 9:
      return loose(
        `(${identifier(tc)}: unknown) => ${chance(tc) ? "asserts " : ""}${identifier(tc)} is ${inner().text}`,
      );
    case 10: {
      const members = Array.from({ length: count(tc, 0, 4) }, (_, i) =>
        member(tc, depth, i),
      );
      // Members on one line, and now and then a comment after a separator.
      const separator = pick(tc, [";", ","]);
      const body = members
        .map((m, i) =>
          i === members.length - 1
            ? m
            : `${m}${separator}${count(tc, 0, 5) === 0 ? ` ${blockComment(tc)}` : ""} `,
        )
        .join("");
      return tight(`{ ${body} }`);
    }
    case 11:
    case 12:
      return loose(
        Array.from({ length: count(tc, 2, 4) }, () => wrapped(inner())).join(
          " | ",
        ),
      );
    case 13:
      return loose(
        Array.from({ length: count(tc, 2, 3) }, () => wrapped(inner())).join(
          " & ",
        ),
      );
    case 14:
      return loose(`${chance(tc) ? "readonly " : ""}${wrapped(inner())}[]`);
    case 15: {
      const elements = Array.from({ length: count(tc, 0, 4) }, (_, i) => {
        const named = chance(tc)
          ? `${identifier(tc)}${i}${chance(tc) ? "?" : ""}: `
          : "";
        return chance(tc) && i > 0
          ? `...${named}${wrapped(inner())}[]`
          : `${named}${inner().text}`;
      });
      return tight(`[${elements.join(", ")}]`);
    }
    case 16:
      return loose(
        `${wrapped(inner())} extends ${wrapped(inner())} ? ${chance(tc) ? `infer ${identifier(tc)}` : inner().text} : ${inner().text}`,
      );
    case 17:
      return tight(
        `{ ${pick(tc, ["", "readonly ", "-readonly ", "+readonly "])}[K in ${chance(tc) ? `keyof ${wrapped(inner())}` : inner().text}${chance(tc) ? ` as ${inner().text}` : ""}]${pick(tc, ["", "?", "-?", "+?"])}: ${inner().text} }`,
      );
    case 18:
      return tight(
        `${wrapped(inner())}[${pick(tc, [stringLiteral(tc), "number", "K", inner().text])}]`,
      );
    case 19:
      return loose(
        pick(tc, [
          `keyof ${wrapped(inner())}`,
          "keyof typeof x",
          "typeof x",
          "typeof x.y.z",
          "typeof import('./m')",
          "import('./m').A<B>",
          "unique symbol",
          `readonly ${wrapped(inner())}[]`,
          "readonly [A, B?, ...C[]]",
          "asserts this",
        ]).replace(/^asserts this$/, "this"),
      );
    case 20:
      return tight(
        `\`${pick(tc, ["", "prefix-", "é😀"])}\${${inner().text}}${pick(tc, ["", "-suffix", "\\`"])}\``,
      );
    case 21:
      return tight(`(${inner().text})`);
    default: {
      // A comment changes nothing: the type keeps its own precedence.
      const t = inner();
      return { text: `${blockComment(tc)} ${t.text}`, loose: t.loose };
    }
  }
};

/** A type expression: any of TypeScript's type syntax, nested up to `depth`. */
export const typeExpression = (tc: hegel.TestCase, depth: number): string =>
  typeOf(tc, depth).text;

/** A declaration's signature, as the parser produces them, or source text as written. */
export const signature = (tc: hegel.TestCase): string => {
  const name = identifier(tc);
  const type = (depth = 3) => typeExpression(tc, depth);
  switch (count(tc, 0, 7)) {
    case 0:
      return `export declare const ${name}: ${type()}`;
    case 1:
      return `export type ${name}${typeParameters(tc, 2)} = ${type()};`;
    case 2: {
      const heritage = chance(tc)
        ? ` extends ${identifier(tc)}<A>, ${identifier(tc)}`
        : "";
      // A comment can end a member's line, after its semicolon.
      const members = Array.from(
        { length: count(tc, 0, 4) },
        (_, i) =>
          `  ${member(tc, 2, i)};${count(tc, 0, 3) === 0 ? ` ${lineEndComment(tc)}` : ""}`,
      );
      return `export interface ${name}${typeParameters(tc, 2)}${heritage} {\n${members.join("\n")}\n}`;
    }
    case 3:
      return `export declare function ${name}${typeParameters(tc, 2)}(${parameters(tc, 2)}): ${type()}${pick(tc, ["", ";"])}`;
    case 4:
      return `export declare ${chance(tc) ? "abstract " : ""}class ${name}${typeParameters(tc, 2)} { constructor(${parameters(tc, 2)}) }`;
    case 5:
      return `export declare ${chance(tc) ? "const " : ""}enum ${name} {\n${Array.from({ length: count(tc, 0, 4) }, (_, i) => `  ${identifier(tc)}${i}${chance(tc) ? ` = ${pick(tc, [numberLiteral(tc), stringLiteral(tc)])}` : ""}`).join(",\n")}\n}`;
    case 6:
      return `export declare namespace ${name} {\n  const x: ${type(2)};\n  type Y = ${type(2)};\n}`;
    default:
      return `static ${name}${typeParameters(tc, 2)}(${parameters(tc, 2)}): ${type()}`;
  }
};

/** Class members only parse inside a class. */
const parsable = (source: string): string =>
  /^static\s/.test(source) ? `declare class Holder {\n${source}\n}` : source;

const parse = (source: string): ts.SourceFile =>
  ts.createSourceFile(
    "signature.ts",
    parsable(source),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

/** The syntax errors TypeScript reports when it reads the signature. */
export const parseErrors = (source: string): ReadonlyArray<string> =>
  (
    parse(source) as unknown as {
      readonly parseDiagnostics: ReadonlyArray<ts.Diagnostic>;
    }
  ).parseDiagnostics.map((d) =>
    ts.flattenDiagnosticMessageText(d.messageText, "\n"),
  );

/** Whether TypeScript reads the signature without a syntax error. */
export const parsesCleanly = (source: string): boolean =>
  parseErrors(source).length === 0;

/**
 * Whether the signature has `{ a: { b } }` or `{ a: [b] }`: an object pattern
 * with a property whose value is a pattern. Prettier 2 breaks most of these
 * at any width.
 */
export const holdsNestedPattern = (source: string): boolean => {
  const visit = (node: ts.Node): boolean =>
    (ts.isBindingElement(node) &&
      node.propertyName !== undefined &&
      node.initializer === undefined &&
      (ts.isObjectBindingPattern(node.name) ||
        ts.isArrayBindingPattern(node.name))) ||
    ts.forEachChild(node, visit) === true;
  return visit(parse(source));
};

/**
 * How many brackets of a signature Prettier 2 keeps broken when it reads it
 * again: an object type or an object literal with a line break after its
 * `{`, and a mapped type written over several lines.
 */
export const keptBroken = (source: string): number => {
  const file = parse(source);
  const text = file.getFullText();
  let count = 0;
  const visit = (node: ts.Node): void => {
    const first = ts.isTypeLiteralNode(node)
      ? node.members[0]
      : ts.isObjectLiteralExpression(node)
        ? node.properties[0]
        : undefined;
    if (
      first !== undefined &&
      text.slice(node.getStart(file), first.getStart(file)).includes("\n")
    )
      count += 1;
    if (ts.isMappedTypeNode(node) && node.getText(file).includes("\n"))
      count += 1;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return count;
};

/** Prettier 2's isSimpleType: a keyword, a literal or a name without type arguments. */
const isSimpleTypeNode = (node: ts.TypeNode): boolean =>
  (ts.isTypeReferenceNode(node) && node.typeArguments === undefined) ||
  ts.isLiteralTypeNode(node) ||
  ts.isTemplateLiteralTypeNode(node) ||
  ts.isThisTypeNode(node) ||
  [
    ts.SyntaxKind.AnyKeyword,
    ts.SyntaxKind.BigIntKeyword,
    ts.SyntaxKind.BooleanKeyword,
    ts.SyntaxKind.NeverKeyword,
    ts.SyntaxKind.NumberKeyword,
    ts.SyntaxKind.ObjectKeyword,
    ts.SyntaxKind.StringKeyword,
    ts.SyntaxKind.SymbolKeyword,
    ts.SyntaxKind.UndefinedKeyword,
    ts.SyntaxKind.UnknownKeyword,
    ts.SyntaxKind.VoidKeyword,
  ].includes(node.kind);

const isObjectTypeNode = (node: ts.Node | undefined): boolean =>
  node !== undefined &&
  (ts.isTypeLiteralNode(node) || ts.isMappedTypeNode(node));

const isNullOrVoid = (node: ts.TypeNode): boolean =>
  node.kind === ts.SyntaxKind.VoidKeyword ||
  (ts.isLiteralTypeNode(node) &&
    node.literal.kind === ts.SyntaxKind.NullKeyword);

/** Prettier 2's shouldHugType: a type that `< >` or `( )` holds with no line breaks. */
const huggedType = (node: ts.TypeNode): boolean =>
  isSimpleTypeNode(node) ||
  isObjectTypeNode(node) ||
  (ts.isUnionTypeNode(node) &&
    node.types.filter(isNullOrVoid).length === node.types.length - 1 &&
    node.types.some((t) => isObjectTypeNode(t) || ts.isTypeReferenceNode(t)));

/** Prettier 2's shouldHugTheOnlyFunctionParameter. */
const huggedParameter = (
  parameters: ts.NodeArray<ts.ParameterDeclaration>,
): boolean => {
  const [parameter] = parameters;
  if (parameters.length !== 1 || parameter === undefined) return false;
  if (parameter.dotDotDotToken !== undefined) return false;
  const { name, initializer, type } = parameter;
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name))
    return (
      initializer === undefined ||
      ts.isIdentifier(initializer) ||
      (ts.isObjectLiteralExpression(initializer) &&
        initializer.properties.length === 0) ||
      (ts.isArrayLiteralExpression(initializer) &&
        initializer.elements.length === 0)
    );
  return initializer === undefined && isObjectTypeNode(type);
};

/**
 * The lines of a signature that hold a pair of brackets that Prettier 2 can
 * break: a non-empty object, mapped type, tuple, array or pattern, a list of
 * parameters that does not hug its only parameter, type parameters, type
 * arguments other than one hugged type, and a union in parentheses that does
 * not hug, so not `(A | void)`. Both brackets are on the line. Brackets in a
 * template literal never break.
 */
export const breakableLines = (source: string): ReadonlySet<number> => {
  const file = parse(source);
  const offset = parsable(source) === source ? 0 : 1;
  const lineOf = (position: number) =>
    file.getLineAndCharacterOfPosition(position).line - offset;
  const lines = new Set<number>();
  const mark = (start: number, end: number) => {
    const line = lineOf(start);
    if (line === lineOf(end)) lines.add(line);
  };
  // A node list starts after its opening bracket and ends at its closing one.
  const markList = (list: ts.NodeArray<ts.Node> | undefined) => {
    if (list !== undefined && list.length > 0) mark(list.pos - 1, list.end);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isTemplateLiteralTypeNode(node) || ts.isTemplateExpression(node))
      return;
    if (
      (ts.isTypeLiteralNode(node) && node.members.length > 0) ||
      ts.isMappedTypeNode(node) ||
      (ts.isTupleTypeNode(node) && node.elements.length > 0) ||
      (ts.isObjectLiteralExpression(node) && node.properties.length > 0) ||
      (ts.isArrayLiteralExpression(node) && node.elements.length > 0) ||
      (ts.isObjectBindingPattern(node) && node.elements.length > 0) ||
      (ts.isArrayBindingPattern(node) && node.elements.length > 0) ||
      (ts.isUnionTypeNode(node) &&
        ts.isParenthesizedTypeNode(node.parent) &&
        !huggedType(node))
    )
      mark(node.getStart(file), node.getEnd());
    if (
      ts.isFunctionLike(node) &&
      !ts.isIndexSignatureDeclaration(node) &&
      !huggedParameter(node.parameters)
    )
      markList(node.parameters);
    if ("typeParameters" in node)
      markList(node.typeParameters as ts.NodeArray<ts.Node> | undefined);
    if ("typeArguments" in node) {
      const typeArguments = node.typeArguments as
        ts.NodeArray<ts.TypeNode> | undefined;
      const [only] = typeArguments ?? [];
      if (!(
        typeArguments?.length === 1 &&
        only !== undefined &&
        huggedType(only)
      ))
        markList(typeArguments);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
};

/** A property name written as a string: `'a'` in `{ 'a': A }` names `a`, as an identifier does. */
const isQuotedPropertyName = (node: ts.Node): boolean => {
  const parent = node.parent as ts.Node | undefined;
  return (
    ts.isStringLiteral(node) &&
    parent !== undefined &&
    (ts.isPropertySignature(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isBindingElement(parent)) &&
    (ts.isBindingElement(parent) ? parent.propertyName : parent.name) === node
  );
};

/** The value of a numeric literal: `0x1F`, `31` and `31.0` are the same. */
const numericValue = (node: ts.NumericLiteral | ts.BigIntLiteral): string =>
  ts.isBigIntLiteral(node)
    ? `${BigInt(node.text.slice(0, -1))}n`
    : String(Number(node.text));

/**
 * The syntax tree TypeScript reads from a signature, as text: node kinds,
 * names and literal values, without parentheses around types, trivia,
 * separators or quote style. A quoted property name is a name, and a number
 * is its value. Two signatures with the same shape mean the same.
 */
export const shape = (source: string): string => {
  const parts: Array<string> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isParenthesizedTypeNode(node)) {
      visit(node.type);
      return;
    }
    if (isQuotedPropertyName(node)) {
      parts.push(`Identifier =${(node as ts.StringLiteral).text} ( )`);
      return;
    }
    parts.push(ts.SyntaxKind[node.kind]);
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node))
      parts.push(`=${node.text}`);
    else if (ts.isNumericLiteral(node) || ts.isBigIntLiteral(node))
      parts.push(`=${numericValue(node)}`);
    else if (ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node))
      parts.push(`=${JSON.stringify(node.text)}`);
    parts.push("(");
    ts.forEachChild(node, visit);
    parts.push(")");
  };
  visit(parse(source));
  return parts.join(" ");
};
