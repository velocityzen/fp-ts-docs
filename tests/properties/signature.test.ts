import * as vm from "node:vm";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { formatSignature, requote } from "../../src/signature.ts";
import { tokens } from "../../src/tokens.ts";
import {
  anyText,
  breakableLines,
  chance,
  count,
  holdsNestedPattern,
  identifier,
  keptBroken,
  parseErrors,
  parsesCleanly,
  pick,
  shape,
  signature,
  typeExpression,
} from "./support.ts";

const options = (tc: hegel.TestCase, minWidth = 40) => ({
  printWidth: tc.draw(gs.integers({ minValue: minWidth, maxValue: 140 })),
  singleQuote: tc.draw(gs.booleans()),
});

/** Widths that most signatures of the layout properties do not fit. */
const narrow = (tc: hegel.TestCase) => ({
  printWidth: tc.draw(gs.integers({ minValue: 20, maxValue: 60 })),
  singleQuote: tc.draw(gs.booleans()),
});

test("formatting a signature that parses gives text that parses", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    tc.assume(parsesCleanly(source));
    const format = formatSignature(options(tc, 20));
    const once = format(source);
    tc.note(once);
    expect(parseErrors(once)).toEqual([]);
    // The output is valid input too: a second pass sees its line breaks.
    expect(parseErrors(format(once))).toEqual([]);
  });
});

test("formatting never changes what a signature means", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    // With a syntax error, what TypeScript recovers depends on the layout.
    tc.assume(parsesCleanly(source));
    const format = formatSignature(options(tc));
    const once = format(source);
    tc.note(once);
    expect(shape(once)).toBe(shape(source));
    // A second and third pass see the first's line breaks: they must not change the meaning either.
    const twice = format(once);
    expect(shape(twice)).toBe(shape(source));
    expect(shape(format(twice))).toBe(shape(source));
  });
});

/** How many times each character occurs in the text. */
const counts = (text: string): ReadonlyMap<string, number> => {
  const result = new Map<string, number>();
  for (const c of text) result.set(c, (result.get(c) ?? 0) + 1);
  return result;
};

test("formatting any text never throws, and adds no character but blanks, separators, quotes and zeros", () => {
  hegel.test((tc) => {
    const source = anyText(tc, 400);
    const formatted = formatSignature(options(tc))(source);
    tc.note(JSON.stringify(formatted));
    // A number can gain a zero and change case: Prettier prints `.5` as
    // `0.5` and `0X1F` as `0x1f`.
    const kept = (text: string) =>
      counts(text.replace(/[\s;,|'"0]/g, "").toLowerCase());
    const before = kept(source);
    const added = [...kept(formatted)].filter(
      ([c, n]) => n > (before.get(c) ?? 0),
    );
    expect(added).toEqual([]);
  });
});

/** A signature or any text, with LF line ends only. */
const lfText = (tc: hegel.TestCase): string =>
  (chance(tc) ? signature(tc) : anyText(tc, 400)).replace(/\r\n?/g, "\n");

test("formatting gives the same text for LF and CRLF line ends", () => {
  hegel.test((tc) => {
    const lf = lfText(tc);
    const format = formatSignature(options(tc));
    expect(format(lf.replace(/\n/g, "\r\n"))).toBe(format(lf));
  });
});

/** The text with each template literal replaced by `T`: blanks inside one are part of its value. */
const outsideTemplates = (text: string): string =>
  tokens(text)
    .map((t) => (t.kind === "template" ? "T" : t.text))
    .join("");

test("formatted text has LF line ends and no blanks at a line end, outside template literals", () => {
  hegel.test((tc) => {
    const source = lfText(tc).replace(/\n/g, () =>
      pick(tc, ["\n", "\r\n", "\r"]),
    );
    const formatted = formatSignature(options(tc))(source);
    tc.note(JSON.stringify(formatted));
    expect(formatted).not.toContain("\r");
    // A blank of the tokenizer before an LF or the end.
    expect(outsideTemplates(formatted)).not.toMatch(
      /[ \t\v\f\u00a0\ufeff](\n|$)/,
    );
  });
});

test("formatting twice gives the same text as formatting once, unless the first pass broke a bracket that stays broken", () => {
  hegel.test((tc) => {
    const format = formatSignature(options(tc));
    const source = signature(tc);
    const once = format(source);
    tc.note(once);
    // Prettier 2 keeps an object type broken once its `{` ends a line, and a
    // mapped type once it spans lines. When the first pass breaks one, the
    // second pass reads a forced break, and Prettier 2 changes its layout too.
    tc.assume(keptBroken(once) <= keptBroken(source));
    expect(format(once)).toBe(once);
  });
});

test("formatting settles after a second pass", () => {
  hegel.test((tc) => {
    const format = formatSignature(options(tc));
    const twice = format(format(signature(tc)));
    expect(format(twice)).toBe(twice);
  });
});

test("a signature that fits stays on one line, unless it has a class body or a nested pattern", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    // Prettier always breaks the body of a class, and a pattern that holds a pattern.
    tc.assume(
      !source.includes("\n") &&
        !source.includes("/*") &&
        !/^export declare (abstract )?class /.test(source) &&
        source.length < 900 &&
        !holdsNestedPattern(source),
    );
    const format = formatSignature({
      printWidth: 1000,
      singleQuote: tc.draw(gs.booleans()),
    });
    expect(format(source)).not.toContain("\n");
  });
});

test("lines fit when the signature can break enough", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    // A signature with comments keeps the layout it was written with.
    tc.assume(
      parsesCleanly(source) && !source.includes("/*") && !source.includes("//"),
    );
    const printWidth = tc.draw(gs.integers({ minValue: 40, maxValue: 140 }));
    const formatted = formatSignature({
      printWidth,
      singleQuote: tc.draw(gs.booleans()),
    })(source);
    tc.note(formatted);
    // A line can only stay long when it holds no pair of brackets that
    // Prettier 2 can break. `A[K]`, `Option<A>`, `Readonly<{`, `({`,
    // `(A | void)` and the parentheses around a type other than a union never
    // break.
    const breakable = breakableLines(formatted);
    formatted.split("\n").forEach((line, k) => {
      if (line.length > printWidth) expect(breakable.has(k), line).toBe(false);
    });
  });
});

// -------------------------------------------------------------------------------------
// layout as in Prettier 2
// -------------------------------------------------------------------------------------

/** A type without brackets or parentheses, so that a property can find the one bracket it is about. */
const plainType = (tc: hegel.TestCase): string =>
  pick(tc, [
    "A",
    "string",
    "'a'",
    '"b"',
    "1",
    "null",
    "A | B",
    "keyof A",
    "typeof x",
    identifier(tc),
  ]);

/** A non-empty object type of plain members, on one line. */
const plainObject = (tc: hegel.TestCase): string =>
  `{ ${Array.from(
    { length: count(tc, 1, 3) },
    (_, i) => `${identifier(tc)}${i}${pick(tc, ["", "?"])}: ${plainType(tc)}`,
  ).join(pick(tc, ["; ", ", "]))} }`;

/** Any type expression without comments: a comment keeps the written layout. */
const uncommentedType = (tc: hegel.TestCase, depth: number): string => {
  const type = typeExpression(tc, depth);
  tc.assume(!type.includes("/*"));
  return type;
};

test("a lone tuple type argument and a tuple of one object do not hug their brackets", () => {
  hegel.test((tc) => {
    const tuple = chance(tc)
      ? `[${plainObject(tc)}]`
      : `[${Array.from({ length: count(tc, 1, 3) }, () => uncommentedType(tc, 2)).join(", ")}]`;
    const source = `export declare const ${identifier(tc)}: ${identifier(tc)}<${tuple}>`;
    tc.assume(parsesCleanly(source));
    const formatted = formatSignature(narrow(tc))(source);
    tc.note(formatted);
    // Prettier 2 hugs only a lone object type argument: `<{`. The `[` of an
    // indexed access `A[{` or `{ a: A }[{` never breaks: it follows a name,
    // a literal or a closing bracket.
    expect(formatted).not.toMatch(
      /(<\[|(?<![\p{ID_Continue}$)\]}>"'`])\[\{)\n/u,
    );
  });
});

test("a lone simple type argument never breaks", () => {
  hegel.test((tc) => {
    const simple = pick(tc, [
      "A",
      "string",
      "null",
      "undefined",
      "this",
      "true",
      "'a'",
      '"b"',
      "1",
      "-1",
      "10n",
      "A.B.C",
      "`a${B}`",
      identifier(tc),
    ]);
    const before = chance(tc) ? `${uncommentedType(tc, 1)} & ` : "";
    const source = `export declare const ${identifier(tc)}: ${before}Target<${simple}>`;
    tc.assume(parsesCleanly(source));
    const formatted = formatSignature(narrow(tc))(source);
    tc.note(formatted);
    const unquoted = (text: string) => text.replace(/["']/g, "");
    expect(unquoted(formatted)).toContain(`Target<${unquoted(simple)}>`);
  });
});

test("a sole parameter with an object type, or a sole destructuring pattern, hugs its `(`", () => {
  hegel.test((tc) => {
    const names = Array.from(
      { length: count(tc, 1, 4) },
      (_, i) => `${identifier(tc)}${i}`,
    );
    const pattern = chance(tc)
      ? `{ ${names.join(", ")} }`
      : `[${names.join(", ")}]`;
    const parameter = pick(tc, [
      `${identifier(tc)}${pick(tc, ["", "?"])}: ${plainObject(tc)}`,
      `this: ${plainObject(tc)}`,
      `${pattern}${pick(tc, ["", "?"])}: ${chance(tc) ? plainObject(tc) : plainType(tc)}`,
      pattern,
      `${pattern} = ${pick(tc, ["x", "{}", "[]"])}`,
    ]);
    const name = identifier(tc);
    const source = chance(tc)
      ? `export declare const ${name}: (${parameter}) => ${plainType(tc)}`
      : `export declare function ${name}(${parameter}): ${plainType(tc)}`;
    tc.assume(parsesCleanly(source));
    const formatted = formatSignature(narrow(tc))(source);
    tc.note(formatted);
    // The only `(` is the parameter list's: its parameter starts on its line.
    expect(formatted).not.toContain("(\n");
  });
});

test("a lone object type argument with `null` or `void` beside it hugs its `<`, as in Prettier 2", () => {
  hegel.test((tc) => {
    const members = Array.from({ length: count(tc, 1, 2) }, () =>
      pick(tc, ["null", "void"]),
    );
    members.splice(count(tc, 0, members.length), 0, plainObject(tc));
    const source = `export declare const ${identifier(tc)}: ${identifier(tc)}<${members.join(" | ")}>`;
    const formatted = formatSignature(narrow(tc))(source);
    tc.note(formatted);
    // `keyof A` and `A | B` hold no `<`: the only one is the type argument list's.
    expect(formatted).not.toContain("<\n");
  });
});

test("a union type argument, or a parenthesized union, that does not fit puts each member on a line of its own", () => {
  hegel.test((tc) => {
    const union = Array.from({ length: count(tc, 2, 4) }, () =>
      identifier(tc),
    ).join(" | ");
    const type = pick(tc, [
      `Target<${union}>`,
      `Target<${union}, ${identifier(tc)}>`,
      `Target<${identifier(tc)}, ${union}>`,
      `(${union})[]`,
    ]);
    const { printWidth, singleQuote } = narrow(tc);
    const formatted = formatSignature({ printWidth, singleQuote })(
      `export declare const ${identifier(tc)}: ${type}`,
    );
    tc.note(formatted);
    // A union stays on one line only when it fits. A line of its own starts with `| `.
    for (const line of formatted.split("\n")) {
      if (line.trim().replace(/^\| /, "").includes(" | "))
        expect(line.length, line).toBeLessThanOrEqual(printWidth);
    }
  });
});

test("an indexed access type never breaks its brackets", () => {
  hegel.test((tc) => {
    const index = pick(tc, [
      "K",
      "number",
      "'a'",
      "keyof A",
      "'a' | 'b'",
      identifier(tc),
    ]);
    const source = `export type ${identifier(tc)} = ${identifier(tc)}[${index}]${pick(tc, ["", "[]", "[K]"])}`;
    const formatted = formatSignature(narrow(tc))(source);
    tc.note(formatted);
    // A `[` right after a name or a bracket opens an indexed access.
    expect(formatted).not.toMatch(/[\p{L}\p{N}_$)\]>'"]\[\n/u);
  });
});

test("a non-empty interface, class, namespace or enum body breaks", () => {
  hegel.test((tc) => {
    const name = identifier(tc);
    const members = Array.from(
      { length: count(tc, 1, 3) },
      (_, i) => `${identifier(tc)}${i}: ${plainType(tc)}`,
    );
    const source = pick(tc, [
      `export interface ${name} { ${members.join("; ")} }`,
      `export declare ${pick(tc, ["", "abstract "])}class ${name} { constructor(${members.join(", ")}) }`,
      `export declare namespace ${name} { const x: ${plainType(tc)}; type Y = ${plainType(tc)} }`,
      `export declare ${pick(tc, ["", "const "])}enum ${name} { ${members.map((_, i) => `${identifier(tc)}${i}`).join(", ")} }`,
    ]);
    tc.assume(parsesCleanly(source));
    const formatted = formatSignature(options(tc))(source);
    tc.note(formatted);
    expect(formatted).toMatch(/\{\n[^]*\n\}$/);
  });
});

test("a broken enum body, destructuring pattern or object literal has a comma after its last item", () => {
  hegel.test((tc) => {
    const names = Array.from(
      { length: count(tc, 1, 4) },
      (_, i) => `${identifier(tc)}${i}`,
    );
    const rest = chance(tc) ? [`...${identifier(tc)}`] : [];
    const items = [...names, ...rest].join(", ");
    const source = pick(tc, [
      `export declare enum ${identifier(tc)} { ${items.replace("...", "")} }`,
      `export declare function ${identifier(tc)}({ ${items} }: ${plainType(tc)}): void`,
      `export declare function ${identifier(tc)}([${items}]: ${plainType(tc)}): void`,
      `export declare function ${identifier(tc)}(${identifier(tc)} = { ${names.map((n) => `${n}: 1`).join(", ")} }): void`,
    ]);
    tc.assume(parsesCleanly(source));
    const formatted = formatSignature(narrow(tc))(source);
    tc.note(formatted);
    const lines = formatted.split("\n");
    lines.forEach((line, i) => {
      // A line that closes a broken pattern, literal or body: the item before
      // it ends with a comma, unless it is a rest element.
      const previous = lines[i - 1]?.trim() ?? "";
      if (/^[}\]]/.test(line.trim()) && i > 0 && !previous.startsWith("..."))
        expect(previous, formatted).toMatch(/,$/);
    });
  });
});

/**
 * Whether a property name can stand without quotes: an ES5 identifier name
 * without escapes, so no letter outside the Basic Multilingual Plane.
 */
const isIdentifierName = (name: string): boolean =>
  /^[$_\p{ID_Start}][$\u{200c}\u{200d}\p{ID_Continue}]*$/u.test(name) &&
  !/[\u{10000}-\u{10ffff}]/u.test(name);

test("a quoted property name loses its quotes where Prettier 2 drops them", () => {
  hegel.test((tc) => {
    const keys = Array.from({ length: count(tc, 1, 3) }, () =>
      pick(tc, [
        "a",
        "café",
        "constructor",
        "$x",
        "_",
        "b-c",
        "1",
        "1a",
        "",
        "a b",
        "\\u0061",
        "é",
        "ǅ",
        "\u{1d518}nicode",
      ]),
    );
    const quote = () => pick(tc, ["'", '"']);
    const quoted = keys.map((key) => {
      const q = quote();
      return `${q}${key}${q}`;
    });
    const name = identifier(tc);
    // Property signatures, destructuring patterns and object literals drop
    // quotes. Class properties, methods and enum members keep them.
    const [source, drops] = pick(tc, [
      [
        `export type ${name} = { ${quoted.map((k, i) => `${pick(tc, ["", "readonly "])}${k}${pick(tc, ["", "?"])}: A${i}`).join("; ")} }`,
        true,
      ],
      [
        `export interface ${name} {\n${quoted.map((k, i) => `  ${k}: A${i}`).join("\n")}\n}`,
        true,
      ],
      [
        `export declare function ${name}({ ${quoted.map((k, i) => `${k}: a${i}`).join(", ")} }: A): void`,
        true,
      ],
      [
        `export declare function ${name}(a = { ${quoted.map((k, i) => `${k}: ${i}`).join(", ")} }): void`,
        true,
      ],
      [
        `export type ${name} = { ${quoted.map((k, i) => `${k}(): A${i}`).join("; ")} }`,
        false,
      ],
      [
        `export declare class ${name} {\n${quoted.map((k, i) => `  ${k}: A${i}`).join("\n")}\n}`,
        false,
      ],
      [
        `export declare enum ${name} {\n${quoted.map((k, i) => `  ${k} = ${i}`).join(",\n")}\n}`,
        false,
      ],
    ] as const);
    const formatted = formatSignature(options(tc))(source);
    tc.note(formatted);
    const strings = tokens(formatted)
      .filter((t) => t.kind === "string")
      .map((t) => t.text.slice(1, -1));
    for (const key of keys) {
      const unquoted = drops && isIdentifierName(key) && !key.includes("\\");
      expect(strings.includes(key), key).toBe(!unquoted);
    }
  });
});

/** The value of a numeric literal: a number, or a bigint with its `n`. */
const numericValue = (literal: string): string => {
  const text = literal.replace(/_/g, "");
  return text.endsWith("n")
    ? `${BigInt(text.slice(0, -1))}n`
    : String(Number(text));
};

test("a number prints in lower case, without a plus sign, leading exponent zeros or trailing zeros", () => {
  hegel.test((tc) => {
    const literals = Array.from({ length: count(tc, 1, 3) }, () =>
      pick(tc, [
        "0X1F",
        "0x1f",
        "0B101",
        "0O17",
        "0XFFn",
        "1E3",
        "1e+3",
        "1E-07",
        "1.50",
        "1.00",
        "1.0",
        "1.",
        ".5",
        "0.50e10",
        "1_000.10",
        "10n",
      ]),
    );
    const name = identifier(tc);
    const source = pick(tc, [
      `export type ${name} = ${literals.join(" | ")}`,
      `export declare const ${name}: A<${literals.join(", ")}>`,
      `export declare enum ${name} {\n${literals.map((l, i) => `  A${i} = ${l}`).join(",\n")}\n}`,
    ]);
    tc.assume(parsesCleanly(source));
    const formatted = formatSignature(options(tc))(source);
    tc.note(formatted);
    const printed = tokens(formatted)
      .filter((t) => t.kind === "number")
      .map((t) => t.text);
    expect(printed.map(numericValue)).toEqual(literals.map(numericValue));
    for (const number of printed) {
      expect(number).toBe(number.toLowerCase());
      expect(number).not.toMatch(/^\.|e\+|e-?0\d|\.(e|n|$)|\.\d+0(e|$)/);
    }
  });
});

/**
 * A type that breaks nowhere: no brackets, so a conditional type or an
 * intersection of these breaks only at its operators.
 */
const bare = (tc: hegel.TestCase): string =>
  pick(tc, [
    identifier(tc),
    `${identifier(tc)}.${identifier(tc)}`,
    "string",
    "never",
    "keyof A",
  ]);

/**
 * Where a type stands in a declaration: the text before it, and the
 * indentation of its line. A member of an interface is indented by two.
 */
const annotated = (
  tc: hegel.TestCase,
  type: string,
): {
  readonly source: string;
  readonly line: string;
  readonly indent: string;
} => {
  const name = identifier(tc);
  switch (count(tc, 0, 2)) {
    case 0:
      return {
        source: `export declare const ${name}: ${type}`,
        line: `export declare const ${name}: `,
        indent: "",
      };
    case 1:
      return {
        source: `export declare function ${name}(): ${type}`,
        line: `export declare function ${name}(): `,
        indent: "",
      };
    default:
      return {
        source: `export interface ${identifier(tc)} {\n  readonly ${name}: ${type}\n}`,
        line: `readonly ${name}: `,
        indent: "  ",
      };
  }
};

/** The lines of a formatted declaration, without the first and last line of an interface. */
const typeLines = (
  formatted: string,
  indent: string,
): ReadonlyArray<string> => {
  const lines = formatted.split("\n");
  return indent === "" ? lines : lines.slice(1, -1);
};

test("a conditional type that does not fit puts each `?` and `:` branch on a line of its own", () => {
  hegel.test((tc) => {
    const links = Array.from({ length: count(tc, 1, 3) }, () => ({
      test: `${bare(tc)} extends ${bare(tc)}`,
      consequent: bare(tc),
    }));
    const alternate = bare(tc);
    const chain = `${links.map((l) => `${l.test} ? ${l.consequent} : `).join("")}${alternate}`;
    const { source, line, indent } = annotated(tc, chain);
    const { printWidth, singleQuote } = narrow(tc);
    const formatted = formatSignature({ printWidth, singleQuote })(source);
    tc.note(formatted);
    const flat = `${indent}${line}${chain}`;
    // Prettier 2 puts the branches of a chain at one level, under its first test.
    expect(typeLines(formatted, indent)).toEqual(
      flat.length <= printWidth
        ? [flat]
        : [
            `${indent}${line}${links[0]?.test}`,
            ...links.flatMap((link, i) => [
              `${indent}  ? ${link.consequent}`,
              `${indent}  : ${links[i + 1]?.test ?? alternate}`,
            ]),
          ],
    );
  });
});

test("an intersection that does not fit puts each member that is not an object type on a line of its own", () => {
  hegel.test((tc) => {
    const members = Array.from({ length: count(tc, 2, 5) }, () => bare(tc));
    const { source, line, indent } = annotated(tc, members.join(" & "));
    const { printWidth, singleQuote } = narrow(tc);
    const formatted = formatSignature({ printWidth, singleQuote })(source);
    tc.note(formatted);
    const flat = `${indent}${line}${members.join(" & ")}`;
    expect(typeLines(formatted, indent)).toEqual(
      flat.length <= printWidth
        ? [flat]
        : members.map((member, i) =>
            i === 0
              ? `${indent}${line}${member} &`
              : `${indent}  ${member}${i < members.length - 1 ? " &" : ""}`,
          ),
    );
  });
});

test("a type alias keeps its type parameters on the first line when they fit, and moves a right side that does not fit after its `=` to the next line", () => {
  hegel.test((tc) => {
    const name = identifier(tc);
    const parameters = Array.from(
      { length: count(tc, 1, 3) },
      (_, i) =>
        `${identifier(tc)}${i}${chance(tc) ? ` extends ${bare(tc)}` : ""}`,
    );
    const target = `${identifier(tc)}.${identifier(tc)}`;
    // One argument that is a name never breaks: `Option<A>`.
    const args = Array.from({ length: count(tc, 0, 3) }, () => identifier(tc));
    const right = args.length > 0 ? `${target}<${args.join(", ")}>` : target;
    const start = args.length > 1 ? `${target}<` : right;
    const head = `export type ${name}<${parameters.join(", ")}>`;
    const source = `${head} = ${right}`;
    const { printWidth, singleQuote } = narrow(tc);
    const formatted = formatSignature({ printWidth, singleQuote })(source);
    tc.note(formatted);
    const lines = formatted.split("\n");
    // Prettier 2 lays out an alias with several type parameters, one with a
    // constraint, as `break-lhs`: the right side stays after the `=`. It
    // lays out any other alias as `fluid`.
    const breakLhs =
      parameters.length > 1 && parameters.some((p) => p.includes(" extends "));
    if (source.length <= printWidth) expect(lines).toEqual([source]);
    else if (breakLhs)
      expect(lines[0]).toBe(
        `${head} = ${start}`.length <= printWidth
          ? `${head} = ${start}`
          : `export type ${name}<`,
      );
    else if (`${head} =`.length > printWidth)
      expect(lines[0]).toBe(`export type ${name}<`);
    else if (`${head} = ${start}`.length <= printWidth)
      expect(lines[0]).toBe(`${head} = ${start}`);
    else {
      expect(lines[0]).toBe(`${head} =`);
      expect(lines[1]?.startsWith(`  ${start}`)).toBe(true);
    }
  });
});

/** A type in a heritage clause that never breaks: `A` or `A<B>`. */
const heritageType = (tc: hegel.TestCase): string =>
  chance(tc) ? identifier(tc) : `${identifier(tc)}<${identifier(tc)}>`;

const typeParameterList = (tc: hegel.TestCase): string =>
  chance(tc)
    ? `<${Array.from({ length: count(tc, 1, 3) }, (_, i) => `${identifier(tc)}${i}`).join(", ")}>`
    : "";

test("an interface whose heritage does not fit puts `extends` on a line of its own, after its type parameters when they fit", () => {
  hegel.test((tc) => {
    const name = identifier(tc);
    const parameters = typeParameterList(tc);
    const types = Array.from({ length: count(tc, 1, 3) }, () =>
      heritageType(tc),
    );
    const head = `export interface ${name}${parameters}`;
    const { printWidth, singleQuote } = narrow(tc);
    const formatted = formatSignature({ printWidth, singleQuote })(
      `${head} extends ${types.join(", ")} {\n  a: A\n}`,
    );
    tc.note(formatted);
    const lines = formatted.split("\n");
    const first = `${head} extends ${types.join(", ")} {`;
    // The first type follows `extends`, and the others are indented by two more.
    const clause = (start: string) => [
      `${start}${types[0]}${types.length > 1 ? "," : " {"}`,
      ...types
        .slice(1)
        .map((t, i) => `    ${t}${i < types.length - 2 ? "," : " {"}`),
    ];
    if (first.length <= printWidth) expect(lines[0]).toBe(first);
    else if (parameters === "" || head.length <= printWidth)
      expect(lines.slice(0, types.length + 1)).toEqual([
        head,
        ...clause("  extends "),
      ]);
    else {
      expect(lines[0]).toBe(`export interface ${name}<`);
      const close = lines.findIndex((l) => l.startsWith(">"));
      expect(lines.slice(close, close + types.length)).toEqual(
        clause("> extends "),
      );
    }
  });
});

test("a class whose `implements` clause does not fit puts each clause on a line of its own, and then its `{`", () => {
  hegel.test((tc) => {
    const name = identifier(tc);
    const parameters = typeParameterList(tc);
    const base = chance(tc) ? heritageType(tc) : undefined;
    const types = Array.from({ length: count(tc, 1, 3) }, () =>
      heritageType(tc),
    );
    const prefix = `export declare class ${name}${parameters}${base === undefined ? "" : ` extends ${base}`} implements ${types.join(", ")}`;
    const { printWidth, singleQuote } = narrow(tc);
    const formatted = formatSignature({ printWidth, singleQuote })(
      `${prefix} {\n  a: A\n}`,
    );
    tc.note(formatted);
    const lines = formatted.split("\n");
    if (`${prefix} {`.length <= printWidth) {
      expect(lines[0]).toBe(`${prefix} {`);
      return;
    }
    expect(lines.slice(-3)).toEqual(["{", "  a: A", "}"]);
    if (base !== undefined) expect(lines).toContain(`  extends ${base}`);
    expect(
      lines.some((l) => /^( {2}|> )implements( |$)/.test(l)),
      "an `implements` line",
    ).toBe(true);
  });
});

test("formatting keeps the blanks before a line break inside a template literal", () => {
  hegel.test((tc) => {
    const template = `\`${pick(tc, ["a", "", "é😀", "${A}"])}${pick(tc, [" ", "  ", "\t", "\u{a0}"])}\n${pick(tc, ["b", "", " "])}\``;
    const name = identifier(tc);
    const source = pick(tc, [
      `export type ${name} = ${template}`,
      `export type ${name} = /* note */ ${template}`,
      `export declare const ${name}: A<${template}, ${identifier(tc)}>`,
      `export interface ${name} {\n  a: ${template}\n}`,
      `export interface ${name} {\n  // note\n  a: ${template}\n}`,
    ]);
    const formatted = formatSignature(options(tc))(source);
    tc.note(formatted);
    const templates = (text: string) =>
      tokens(text)
        .filter((t) => t.kind === "template")
        .map((t) => t.text);
    expect(templates(formatted)).toEqual(templates(source));
  });
});

// -------------------------------------------------------------------------------------
// requote
// -------------------------------------------------------------------------------------

const hex = (code: number, width: number) =>
  code.toString(16).padStart(width, "0");

/** One code unit of a string, written raw or as any escape that means it. */
const encode = (tc: hegel.TestCase, code: number, quote: string): string => {
  const char = String.fromCharCode(code);
  const raw = char !== quote && char !== "\\" && char !== "\n" && char !== "\r";
  const identity = !/[\n\r\u2028\u20290-9bfnrtuvx]/.test(char);
  const named: Readonly<Record<string, string>> = {
    "\n": "\\n",
    "\t": "\\t",
    "\r": "\\r",
    "\b": "\\b",
    "\f": "\\f",
    "\v": "\\v",
  };
  const options = [
    `\\u${hex(code, 4)}`,
    `\\u{${hex(code, 1)}}`,
    ...(code < 256 ? [`\\x${hex(code, 2)}`] : []),
    ...(raw ? [char] : []),
    ...(identity ? [`\\${char}`] : []),
    ...(named[char] === undefined ? [] : [named[char]]),
  ];
  return pick(tc, options);
};

/**
 * A string literal with any content: quotes, escapes of every kind, line
 * continuations and lone surrogates. Legacy octal escapes such as `\8` are
 * only valid outside modules: in a module, Prettier and TypeScript reject them.
 */
const stringLiteral = (tc: hegel.TestCase, legacyOctal: boolean): string => {
  const quote = pick(tc, ["'", '"']);
  const units = tc.draw(
    gs.arrays(
      gs.oneOf(
        // Quotes, escapes, line ends, digits after `\0`, and the halves of an emoji.
        gs.sampledFrom([
          "'",
          '"',
          "\\",
          "`",
          "$",
          " ",
          "\n",
          "\r",
          "\t",
          "\u2028",
          "\u2029",
          "a",
          "é",
          "0",
          "1",
          "7",
          "8",
          "\ud83d",
          "\ude00",
        ]),
        gs
          .integers({ minValue: 0, maxValue: 0xffff })
          .map((code) => String.fromCharCode(code)),
      ),
      { maxSize: 30 },
    ),
  );
  const body = units
    .join("")
    .split("")
    .map((unit) =>
      count(tc, 0, 9) === 0
        ? pick(tc, [
            "\\\n",
            "\\\r\n",
            "\\\u2028",
            ...(legacyOctal ? ["\\8", "\\0"] : []),
          ])
        : encode(tc, unit.charCodeAt(0), quote),
    )
    .join("");
  return quote + body + quote;
};

/** The string a literal means, read as a script: legacy octal escapes are valid there. */
const valueOf = (literal: string): unknown =>
  vm.runInNewContext(`(${literal})`) as unknown;

test("requoting keeps the value of a string literal", () => {
  hegel.test((tc) => {
    const literal = stringLiteral(tc, true);
    const requoted = requote(literal, tc.draw(gs.booleans()));
    tc.note(requoted);
    expect(valueOf(requoted)).toBe(valueOf(literal));
  });
});

/** The escaped characters of a literal, and its text without them. */
const escapes = (
  literal: string,
): { readonly escaped: ReadonlyArray<string>; readonly bare: string } => {
  const body = literal.slice(1, -1);
  const escaped: Array<string> = [];
  let bare = "";
  for (let i = 0; i < body.length; i += 1) {
    if (body.charAt(i) === "\\") {
      escaped.push(body.charAt(i + 1));
      i += 1;
    } else bare += body.charAt(i);
  }
  return { escaped, bare };
};

const quoteEscapes = (literal: string): number =>
  escapes(literal).escaped.filter((c) => c === literal.charAt(0)).length;

// The formatter follows docs-ts, whose Prettier 2 also dropped escapes that
// mean nothing. Prettier 3 keeps a literal as written when its quote stays.
test("requoting picks the quote that needs fewer escapes, and the preferred one on a tie", () => {
  hegel.test((tc) => {
    const literal = stringLiteral(tc, true);
    const singleQuote = tc.draw(gs.booleans());
    const [preferred, alternate] = singleQuote ? ["'", '"'] : ['"', "'"];
    // Each quote character written in the literal, bare or escaped, needs an
    // escape when it is the enclosing quote. `\x27` and `'` need none.
    const needs = (quote: string) =>
      literal.slice(1, -1).split(quote).length - 1;
    const requoted = requote(literal, singleQuote);
    tc.note(requoted);
    const quote = needs(preferred) > needs(alternate) ? alternate : preferred;
    expect(requoted.charAt(0)).toBe(quote);
    expect(quoteEscapes(requoted)).toBe(needs(quote));
  });
});

test("requoting twice gives the same literal as requoting once", () => {
  hegel.test((tc) => {
    const singleQuote = tc.draw(gs.booleans());
    const once = requote(stringLiteral(tc, true), singleQuote);
    tc.note(once);
    expect(requote(once, singleQuote)).toBe(once);
  });
});

test("requoting escapes the enclosing quote, and no character that means itself", () => {
  hegel.test((tc) => {
    const requoted = requote(stringLiteral(tc, true), tc.draw(gs.booleans()));
    tc.note(requoted);
    const quote = requoted.charAt(0);
    const { escaped, bare } = escapes(requoted);
    expect(bare).not.toContain(quote);
    for (const c of escaped) {
      expect(/^[\n\r0-7\\bfnrtuvx\u2028\u2029]$/.test(c) || c === quote).toBe(
        true,
      );
    }
  });
});
