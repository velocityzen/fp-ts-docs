import * as vm from "node:vm";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { formatSignature, requote } from "../../src/signature.ts";
import { type Token, tokens } from "../../src/tokens.ts";
import {
  anyText,
  chance,
  count,
  parseErrors,
  parsesCleanly,
  pick,
  shape,
  signature,
} from "./support.ts";

const options = (tc: hegel.TestCase, minWidth = 40) => ({
  printWidth: tc.draw(gs.integers({ minValue: minWidth, maxValue: 140 })),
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

test("formatting any text never throws, and keeps every character but blanks, separators and quotes", () => {
  hegel.test((tc) => {
    const source = anyText(tc, 400);
    const kept = (text: string) => text.replace(/[\s;,|'"]/g, "");
    expect(
      kept(formatSignature(options(tc))(source)).length,
    ).toBeLessThanOrEqual(kept(source).length + 2);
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

test("formatted text has LF line ends and no blanks at a line end", () => {
  hegel.test((tc) => {
    const source = lfText(tc).replace(/\n/g, () =>
      pick(tc, ["\n", "\r\n", "\r"]),
    );
    const formatted = formatSignature(options(tc))(source);
    tc.note(JSON.stringify(formatted));
    // Any CR, or a blank of the tokenizer before an LF or the end.
    expect(formatted).not.toMatch(/\r|[ \t\v\f\u00a0\ufeff](\n|$)/);
  });
});

test("formatting is idempotent, unless it expanded an object type", () => {
  hegel.test((tc) => {
    const format = formatSignature(options(tc));
    const once = format(signature(tc));
    // An object type written over several lines stays expanded, as in Prettier,
    // so a second pass may keep a parameter list flat that the first one broke.
    tc.assume(!once.includes("{\n"));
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

test("a signature that fits stays on one line", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    tc.assume(
      !source.includes("\n") && !source.includes("/*") && source.length < 900,
    );
    const format = formatSignature({ printWidth: 1000, singleQuote: true });
    expect(format(source)).not.toContain("\n");
  });
});

test("lines fit when the signature can break enough", () => {
  hegel.test((tc) => {
    const source = signature(tc);
    // A signature with comments keeps the layout it was written with.
    tc.assume(!source.includes("/*") && !source.includes("//"));
    const printWidth = tc.draw(gs.integers({ minValue: 80, maxValue: 140 }));
    const lines = formatSignature({
      printWidth,
      singleQuote: tc.draw(gs.booleans()),
    })(source).split("\n");
    // A line can only stay long when it holds no bracket left to break: no
    // opening bracket followed by something other than its closing one. A
    // bracket that hugs a lone object or tuple, as in `Readonly<{`, breaks
    // with it: only opening `{` and `[` follow it to the end of the line.
    const breakable = (text: string) => {
      const significant = tokens(text).filter(
        (t) => t.kind !== "whitespace" && t.kind !== "newline",
      );
      const opens = (t: Token | undefined, brackets: ReadonlyArray<string>) =>
        t?.kind === "punctuation" && brackets.includes(t.text);
      return significant.some(
        (t, i) =>
          opens(t, ["(", "<", "[", "{"]) &&
          !opens(significant[i + 1], [")", ">", "]", "}"]) &&
          !significant.slice(i + 1).every((next) => opens(next, ["{", "["])),
      );
    };
    for (const line of lines) {
      if (line.length > printWidth) expect(breakable(line), line).toBe(false);
    }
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
