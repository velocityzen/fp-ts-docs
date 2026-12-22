/**
 * Lays out declaration signatures as the Prettier 2 pass of docs-ts did. The
 * formatter drops the semicolons that end statements, and it prefers single
 * quotes for string literals. It prints numbers in lower case, and it drops
 * the quotes of a property name that does not need them. It lays out the
 * brackets again to fit the print width. An object type or an object literal
 * stays broken when the author wrote it broken, and so does a mapped type.
 * The body of an interface, a class, a namespace or an enum always breaks. A
 * conditional type breaks before its `?` and its `:`, and an intersection
 * breaks after its `&`. Heritage clauses move to lines of their own. A
 * destructuring pattern, an object literal, an array literal or an enum body
 * keeps its commas when it breaks, with one after the last item too. When a
 * signature has comments, the formatter keeps the layout of the author. The
 * output has LF line ends and no blanks at the end of a line, except in a
 * template literal.
 *
 * @since 0.1.0
 */
import { Iterable as I } from "fp-ts-iterators";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import { pipe } from "fp-ts/lib/function.js";
import { type Token, tokenize } from "./tokens.ts";

/**
 * The values that control the layout of signatures: the line width, and the
 * quote for string literals.
 *
 * @category model
 * @since 0.1.0
 */
export interface FormatOptions {
  readonly printWidth: number;
  readonly singleQuote: boolean;
}

/**
 * The values that docs-ts passed to Prettier.
 *
 * @category constants
 * @since 0.1.0
 */
export const defaultFormatOptions: FormatOptions = {
  printWidth: 120,
  singleQuote: true,
};

// -------------------------------------------------------------------------------------
// string literals
// -------------------------------------------------------------------------------------

const isTerminated = (literal: string, quote: string): boolean => {
  if (literal.length < 2 || !literal.endsWith(quote)) return false;
  const backslashes = /\\*$/.exec(literal.slice(1, -1))?.[0].length ?? 0;
  return backslashes % 2 === 0;
};

/**
 * Writes a string literal again with the preferred quote, unless the other
 * quote needs fewer escapes. Prettier uses the same rule.
 *
 * @category formatters
 * @since 0.1.0
 */
export const requote = (literal: string, singleQuote: boolean): string => {
  const quote = literal.charAt(0);
  if ((quote !== "'" && quote !== '"') || !isTerminated(literal, quote))
    return literal;
  const raw = literal.slice(1, -1);
  const preferred = singleQuote ? "'" : '"';
  const alternate = singleQuote ? '"' : "'";
  const countOf = (q: string) => raw.split(q).length - 1;
  const enclosing =
    countOf(preferred) > countOf(alternate) ? alternate : preferred;
  const other = enclosing === '"' ? "'" : '"';
  // Prettier's makeString: escape the enclosing quote, unescape the other one
  // and drop escapes that mean nothing.
  const body = raw.replace(
    /\\(.)|(["'])/gs,
    (_match, escaped: string | undefined, bare: string | undefined) => {
      if (escaped === other) return escaped;
      if (bare === enclosing) return `\\${bare}`;
      if (bare !== undefined) return bare;
      return /^[^\n\r"'0-7\\bfnrt-vx\u2028\u2029]$/.test(escaped ?? "")
        ? (escaped ?? "")
        : `\\${escaped ?? ""}`;
    },
  );
  return enclosing + body + enclosing;
};

/**
 * Prints a numeric literal as Prettier does: in lower case, without a plus
 * sign or leading zeros in the exponent, without zeros at the end of the
 * fraction, and with a digit on each side of the point.
 */
const printNumber = (literal: string): string =>
  literal
    .toLowerCase()
    .replace(/^([+-]?[\d.]+e)(?:\+|(-))?0*(\d)/, "$1$2$3")
    .replace(/^([+-]?[\d.]+)e[+-]?0+$/, "$1")
    .replace(/^([+-])?\./, "$10.")
    .replace(/(\.\d+?)0+(?=e|$)/, "$1")
    .replace(/\.(?=e|$)/, "");

/** The text of a string literal as written, before `requote`: a property name drops its quotes only when it has no escapes. */
const written = new WeakMap<Token, string>();

/** A letter outside the Basic Multilingual Plane, which the tokenizer leaves as `other`. */
const isAstralLetter = (t: Token | undefined): boolean =>
  t?.kind === "other" && /^[\p{ID_Continue}]$/u.test(t.text);

const isNamePart = (t: Token | undefined): boolean =>
  t?.kind === "identifier" || t?.kind === "keyword" || isAstralLetter(t);

/**
 * Joins the pieces of a name that holds a letter outside the Basic
 * Multilingual Plane, such as `𝔘nicode`, into one identifier.
 */
const joinNames = (tokens: ReadonlyArray<Token>): ReadonlyArray<Token> => {
  if (!tokens.some(isAstralLetter)) return tokens;
  const out: Array<Token> = [];
  for (const t of tokens) {
    const previous = out[out.length - 1];
    if (
      isNamePart(previous) &&
      isNamePart(t) &&
      (isAstralLetter(previous) || isAstralLetter(t))
    )
      out[out.length - 1] = {
        kind: "identifier",
        text: (previous?.text ?? "") + t.text,
      };
    else out.push(t);
  }
  return out;
};

const printTokens = (
  tokens: ReadonlyArray<Token>,
  options: FormatOptions,
): ReadonlyArray<Token> =>
  joinNames(tokens).map((t, i, all) => {
    // A number right after a word, as in `a1.5`, is not valid code. Printed
    // again, `.5` would become `0.5` and join the word.
    const previous = all[i - 1]?.kind;
    if (t.kind === "number")
      return previous === "identifier" ||
        previous === "keyword" ||
        previous === "number"
        ? t
        : { ...t, text: printNumber(t.text) };
    if (t.kind !== "string") return t;
    const printed = { ...t, text: requote(t.text, options.singleQuote) };
    written.set(printed, t.text);
    return printed;
  });

// -------------------------------------------------------------------------------------
// signatures with comments: keep the layout
// -------------------------------------------------------------------------------------

const isPunctuation = (t: Token | undefined, text: string): boolean =>
  t?.kind === "punctuation" && t.text === text;

/**
 * Drops semicolons that end a line, the text or a `{ }` body, as Prettier does
 * with `semi: false`. Comments after a semicolon do not count. A semicolon
 * stays when more code follows it on its line, as after a block comment.
 */
const dropSemicolons = (tokens: ReadonlyArray<Token>): ReadonlyArray<Token> =>
  pipe(
    tokens,
    RA.filterWithIndex((i, t) => {
      if (!isPunctuation(t, ";")) return true;
      let j = i + 1;
      while (tokens[j]?.kind === "whitespace" || tokens[j]?.kind === "comment")
        j += 1;
      const next = tokens[j];
      return !(
        next === undefined ||
        next.kind === "newline" ||
        isPunctuation(next, "}")
      );
    }),
  );

const lineEndBlanks = /[ \t\v\f\u00a0\ufeff]+(?=\n|$)/g;

/**
 * Removes the blanks of the tokenizer at the end of each line. In a template
 * literal they stay: there they are part of the value. A string ends with
 * blanks only when it has no closing quote, at the end of its line.
 */
const trimLineEnds = (tokens: ReadonlyArray<Token>): string =>
  tokens
    .filter(
      (t, i) =>
        t.kind !== "whitespace" ||
        (tokens[i + 1] !== undefined && tokens[i + 1]?.text !== "\n"),
    )
    .map((t) =>
      t.kind === "comment" || t.kind === "string"
        ? t.text.replace(lineEndBlanks, "")
        : t.text,
    )
    .join("");

/** `trimLineEnds` for laid out text, which seldom has blanks to remove. */
const trimText = (text: string): string =>
  /[ \t\v\f\u00a0\ufeff](\n|$)/.test(text)
    ? trimLineEnds(pipe(tokenize(text), I.toArray))
    : text;

// -------------------------------------------------------------------------------------
// layout tree
// -------------------------------------------------------------------------------------

type Node = TextNode | GroupNode;

interface TextNode {
  readonly _tag: "Text";
  readonly token: Token;
}

interface Item {
  readonly nodes: ReadonlyArray<Node>;
  /** The separator written after the item, if any. */
  readonly separator: O.Option<string>;
}

interface GroupNode {
  readonly _tag: "Group";
  readonly open: string;
  readonly close: string;
  readonly items: ReadonlyArray<Item>;
  /** A `{ }` written with a line break after `{`: Prettier keeps it broken. */
  readonly expanded: boolean;
  /** Written over several lines: Prettier keeps a mapped type broken then. */
  readonly multiline: boolean;
  /**
   * A `{ }` that keeps the commas between its items when it breaks: a
   * destructuring pattern, an object literal or an enum body. An object type
   * or a body of members loses its separators.
   */
  readonly commas: boolean;
  /**
   * How the group breaks. A `hug` group keeps its only item on the line of
   * the opening bracket, so that the item breaks instead: `Readonly<{`,
   * `(o: {`, `({`, an indexed access `A[K]` or the parentheses around a
   * type. A `rigid` group never breaks: a lone simple type argument
   * `Option<A>`.
   */
  readonly shape: "break" | "hug" | "rigid";
  /**
   * A broken pattern, object literal, array literal or enum body ends its last
   * item with a comma, as Prettier 2's default `trailingComma: "es5"` does.
   */
  readonly trailingComma: boolean;
  /** A destructuring pattern: its rest element takes no trailing comma. */
  readonly pattern: boolean;
  /**
   * Type arguments or a parenthesized type: an item that is a union puts
   * each member on a line of its own. In type arguments, it does when it
   * does not fit. Parentheses break only with their union.
   */
  readonly unionLines: boolean;
  /**
   * The parameters of a function type, a call signature or a method
   * signature, after its type parameters. They break when the type
   * parameters break. A function declaration or a class method keeps its
   * parameters on a line of their own if they fit.
   */
  readonly sharesTypeParameters: boolean;
  /**
   * Parameters that Prettier groups apart from their return type: those of a
   * call signature, a construct signature or a constructor type, and a lone
   * parameter before an object type or a return type that must break. They
   * stay on one line when they fit there.
   */
  readonly apart: boolean;
  /**
   * Parameters that break because their return type holds a forced break:
   * Prettier prints them in one group with it.
   */
  readonly breaksWithReturnType: boolean;
}

/** A group as the parser makes it, before `markRun` knows what it holds. */
const group = (
  open: string,
  close: string,
  items: ReadonlyArray<Item>,
  expanded: boolean,
  multiline: boolean,
): GroupNode => ({
  _tag: "Group",
  open,
  close,
  items,
  expanded,
  multiline,
  commas: false,
  shape: "break",
  trailingComma: false,
  pattern: false,
  unionLines: false,
  sharesTypeParameters: false,
  apart: false,
  breaksWithReturnType: false,
});

const closing: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "<": ">",
};

const isOpen = (t: Token): boolean =>
  t.kind === "punctuation" && t.text in closing;
const isClose = (t: Token): boolean =>
  t.kind === "punctuation" && [")", "]", "}", ">"].includes(t.text);
const isSeparator = (t: Token): boolean =>
  isPunctuation(t, ",") || isPunctuation(t, ";");
const isBlankToken = (t: Token): boolean =>
  t.kind === "whitespace" || t.kind === "newline";

// Tokens after which a line break continues the member instead of ending it.
const continuesAfter = new Set([
  ":",
  "=",
  "|",
  "&",
  "=>",
  ",",
  "?",
  "extends",
  "keyof",
  "typeof",
  "readonly",
  "new",
]);
// Tokens that continue the previous line when they start the next one.
const continuesBefore = new Set([
  "|",
  "&",
  "=>",
  "?",
  ":",
  "extends",
  ".",
  "=",
  ")",
  "]",
  ">",
]);

const significantBefore = (nodes: ReadonlyArray<Node>): O.Option<string> =>
  pipe(
    nodes,
    RA.findLast((n) => n._tag === "Group" || !isBlankToken(n.token)),
    O.map((n) => (n._tag === "Group" ? n.close : n.token.text)),
  );

/**
 * Builds the bracket tree. `None` when brackets do not balance; the text is
 * then left as it is.
 */
/**
 * Beyond these, a signature is printed as written: no real one comes close,
 * and laying it out would take quadratic time and a deep stack.
 */
const MAX_DEPTH = 64;
const MAX_GROUPS = 500;
/** Conditional types nest without brackets, so they have a limit of their own. */
const MAX_CONDITIONALS = 500;

const parseNodes = (
  tokens: ReadonlyArray<Token>,
): O.Option<ReadonlyArray<Node>> => {
  if (tokens.filter((t) => t.text === "extends").length > MAX_CONDITIONALS)
    return O.none;
  let index = 0;
  let groups = 0;

  const nextSignificant = (): O.Option<string> => {
    for (let j = index; j < tokens.length; j++) {
      const t = tokens[j];
      if (t !== undefined && !isBlankToken(t)) return O.some(t.text);
    }
    return O.none;
  };

  const parseGroup = (open: string, depth: number): O.Option<GroupNode> => {
    groups += 1;
    if (depth > MAX_DEPTH || groups > MAX_GROUPS) return O.none;
    const items: Array<Item> = [];
    let current: Array<Node> = [];
    let expanded = false;
    let multiline = false;
    let first = true;
    for (let t = tokens[index]; t !== undefined; t = tokens[index]) {
      index += 1;
      if (first && !isBlankToken(t)) first = false;
      if (first && t.kind === "newline" && open === "{") expanded = true;
      if (t.text.includes("\n")) multiline = true;
      if (isClose(t)) {
        if (t.text !== closing[open]) return O.none;
        items.push({ nodes: current, separator: O.none });
        return O.some(group(open, t.text, items, expanded, multiline));
      }
      if (isSeparator(t)) {
        items.push({ nodes: current, separator: O.some(t.text) });
        current = [];
      } else if (isOpen(t)) {
        const group = parseGroup(t.text, depth + 1);
        if (O.isNone(group)) return O.none;
        if (group.value.multiline) multiline = true;
        current.push(group.value);
      } else if (
        // Inside `{ }`, a line break between members separates them like `;`.
        open === "{" &&
        t.kind === "newline" &&
        O.exists((s: string) => !continuesAfter.has(s))(
          significantBefore(current),
        ) &&
        !O.exists((s: string) => continuesBefore.has(s))(nextSignificant())
      ) {
        items.push({ nodes: current, separator: O.none });
        current = [];
      } else current.push({ _tag: "Text", token: t });
    }
    return O.none;
  };

  const nodes: Array<Node> = [];
  for (let t = tokens[index]; t !== undefined; t = tokens[index]) {
    index += 1;
    if (isClose(t)) return O.none;
    if (isOpen(t)) {
      const group = parseGroup(t.text, 1);
      if (O.isNone(group)) return O.none;
      nodes.push(group.value);
    } else nodes.push({ _tag: "Text", token: t });
  }
  return O.some(nodes);
};

// -------------------------------------------------------------------------------------
// normalization
// -------------------------------------------------------------------------------------

const space: TextNode = {
  _tag: "Text",
  token: { kind: "whitespace", text: " " },
};
const isBlank = (n: Node | undefined): boolean =>
  n?._tag === "Text" && isBlankToken(n.token);
const isUnionOperator = (n: Node | undefined): boolean =>
  n?._tag === "Text" &&
  (isPunctuation(n.token, "|") || isPunctuation(n.token, "&"));

/** Collapses blanks to one space, trims, and drops a leading `|` or `&`. */
const normalizeRun = (nodes: ReadonlyArray<Node>): ReadonlyArray<Node> => {
  const out: Array<Node> = [];
  for (const node of nodes) {
    if (isBlank(node)) {
      if (out.length > 0 && !isBlank(out[out.length - 1])) out.push(space);
    } else {
      const previous = pipe(
        RA.findLast((n: Node) => !isBlank(n))(out),
        O.toUndefined,
      );
      const leadsUnion =
        isUnionOperator(node) &&
        (previous === undefined ||
          (previous._tag === "Text" &&
            ["=", ":", "=>"].includes(previous.token.text)));
      if (!leadsUnion)
        out.push(node._tag === "Group" ? normalizeGroup(node) : node);
    }
  }
  while (out.length > 0 && isBlank(out[out.length - 1])) out.pop();
  while (out.length > 0 && isBlank(out[0])) out.shift();
  return unwrapReturnType(out);
};

/**
 * `=> ((a: A) => B)` at the end of a run: the parentheses are redundant, and
 * TypeScript 6 prints them when it reuses a written annotation.
 */
const unwrapReturnType = (nodes: Array<Node>): Array<Node> => {
  const last = nodes[nodes.length - 1];
  const arrow = nodes.slice(0, -1).findLast((n) => !isBlank(n));
  if (
    last?._tag === "Group" &&
    last.open === "(" &&
    last.items.length === 1 &&
    arrow?._tag === "Text" &&
    isPunctuation(arrow.token, "=>")
  ) {
    // `=> ((A))`: every redundant pair goes.
    return unwrapReturnType([
      ...nodes.slice(0, -1),
      ...(last.items[0]?.nodes ?? []),
    ]);
  }
  return nodes;
};

/** An empty item of an array pattern with a comma after it: `[, b]` skips an element. */
const isHole = (group: GroupNode, item: Item): boolean =>
  group.open === "[" && item.nodes.length === 0 && O.isSome(item.separator);

const normalizeGroup = (group: GroupNode): GroupNode => ({
  ...group,
  items: pipe(
    group.items,
    RA.map((item) => ({ ...item, nodes: normalizeRun(item.nodes) })),
    // Other empty items follow a trailing comma or fill an empty group.
    RA.filter((item) => item.nodes.length > 0 || isHole(group, item)),
  ),
});

const isTopLevelSemicolon = (n: Node | undefined): boolean =>
  n?._tag === "Text" && isPunctuation(n.token, ";");

const normalize = (nodes: ReadonlyArray<Node>): ReadonlyArray<Node> => {
  const normalized = normalizeRun(nodes);
  const run = isTopLevelSemicolon(normalized[normalized.length - 1])
    ? normalizeRun(normalized.slice(0, -1))
    : normalized;
  // Every signature of a module starts with `export`: the others are class members.
  return markRun(
    run,
    () => "type",
    isText("export")(run[0]) ? "declaration" : "class",
  );
};

// -------------------------------------------------------------------------------------
// marks: what each bracket holds
// -------------------------------------------------------------------------------------

/**
 * Where a run stands: a declaration of a module or a namespace, a member of a
 * class, or a type, such as a member of an interface.
 */
type Context = "declaration" | "class" | "type";

/**
 * What a node of a run is: part of a type, a destructuring pattern or an
 * expression, such as a default value or an enum member's value.
 */
type Role = "type" | "pattern" | "expression";

/** The index of the last node before `k` that is not blank, or -1. */
const before = (run: ReadonlyArray<Node>, k: number): number => {
  let j = k - 1;
  while (j >= 0 && isBlank(run[j])) j -= 1;
  return j;
};

/** The index of the first node after `k` that is not blank, or -1. */
const after = (run: ReadonlyArray<Node>, k: number): number => {
  let j = k + 1;
  while (j < run.length && isBlank(run[j])) j += 1;
  return j < run.length ? j : -1;
};

/**
 * Keywords that a parenthesized type can follow. After any other keyword, as
 * after a name, `(` opens parameters: `new (` or `constructor(`.
 */
const typeOperators: ReadonlySet<string> = new Set([
  "as",
  "asserts",
  "extends",
  "in",
  "infer",
  "is",
  "keyof",
  "readonly",
  "satisfies",
  "typeof",
  "unique",
]);

/** The name of a function, a method or a constructor, or its type parameters. */
const isName = (n: Node | undefined): boolean => {
  if (n === undefined) return false;
  if (n._tag === "Group") return n.open === "<" || n.open === "[";
  const { kind, text } = n.token;
  return (
    kind === "identifier" ||
    kind === "string" ||
    kind === "number" ||
    (kind === "keyword" && !typeOperators.has(text))
  );
};

/**
 * Whether the `( )` at `k` holds parameters and not a parenthesized type. This
 * matters only for a lone pattern without a type. `({ a, b }) => C` holds
 * parameters, but `A extends B ? ({ a, b }) : C` holds a type.
 */
const holdsParameters = (
  run: ReadonlyArray<Node>,
  k: number,
  group: GroupNode,
): boolean => {
  const previous = run[before(run, k)];
  const next = run[after(run, k)];
  // `m?(`: the `?` of an optional method. A conditional type has `extends` before its `?`.
  const optional =
    isText("?")(previous) && !run.slice(0, k).some(isText("extends"));
  return (
    group.items.length > 1 ||
    isText("=>")(next) ||
    isName(previous) ||
    optional ||
    // A call signature: `({ a, b }): C`.
    (previous === undefined && isText(":")(next))
  );
};

/**
 * Marks one item of a `( )`. A destructuring pattern starts a parameter, or
 * follows the `...` of a rest parameter. A default value follows `=`. The
 * rest of the item is a type.
 */
const markParameter = (
  nodes: ReadonlyArray<Node>,
  parameters: boolean,
): ReadonlyArray<Node> => {
  const first = after(nodes, -1);
  const head = isText("...")(nodes[first]) ? after(nodes, first) : first;
  const node = nodes[head];
  const next = nodes[after(nodes, head)];
  const pattern =
    node?._tag === "Group" &&
    (node.open === "{" || node.open === "[") &&
    (next === undefined
      ? parameters || head !== first
      : [":", "?", "="].some((text) => isText(text)(next)));
  const equals = nodes.findIndex(isText("="));
  return markRun(
    nodes,
    (k) =>
      pattern && k === head
        ? "pattern"
        : equals >= 0 && k > equals
          ? "expression"
          : "type",
    "type",
  );
};

const isTextOf =
  (kinds: ReadonlyArray<string>) =>
  (n: Node | undefined): boolean =>
    n?._tag === "Text" && kinds.includes(n.token.kind);

const isLoneGroup = (
  nodes: ReadonlyArray<Node>,
  opens: ReadonlyArray<string>,
): boolean => {
  const only = nodes.length === 1 ? nodes[0] : undefined;
  return only?._tag === "Group" && opens.includes(only.open);
};

/**
 * The sole parameter that Prettier hugs: a destructuring pattern, or a name
 * with an object type. `({ a, b }: T)`, `([a, b] = [])` and `(o?: { a: A })`
 * hug, but not `(...rest: { a: A }[])`.
 */
const isHuggedParameter = (nodes: ReadonlyArray<Node>): boolean => {
  const [head, ...rest] = nodes.filter((n) => !isBlank(n));
  const tail = isText("?")(rest[0]) ? rest.slice(1) : rest;
  if (head?._tag === "Group" && (head.open === "{" || head.open === "["))
    return (
      tail.length === 0 ||
      isText(":")(tail[0]) ||
      // A default value that is a name or an empty literal.
      (isText("=")(tail[0]) &&
        tail.length === 2 &&
        (isTextOf(["identifier"])(tail[1]) ||
          (tail[1]?._tag === "Group" && tail[1].items.length === 0)))
    );
  return (
    isTextOf(["identifier", "keyword"])(head) &&
    tail.length === 2 &&
    isText(":")(tail[0]) &&
    isLoneGroup(tail.slice(1), ["{"])
  );
};

/**
 * The return type after the parameters at `k`: what follows `:` or `=>`. A
 * function type in the `extends` type of a conditional type returns the type
 * up to the `?` of that conditional type.
 */
const returnTypeOf = (
  run: ReadonlyArray<Node>,
  k: number,
): ReadonlyArray<Node> | undefined => {
  const j = after(run, k);
  if (j < 0 || !(isText(":")(run[j]) || isText("=>")(run[j]))) return undefined;
  const typeParameters = run[k - 1];
  const start =
    typeParameters?._tag === "Group" && typeParameters.open === "<" ? k - 1 : k;
  const question = isText("extends")(run[before(run, start)])
    ? run.findIndex((n, i) => i > j && isText("?")(n))
    : -1;
  return run
    .slice(j + 1, question < 0 ? run.length : question)
    .filter((n) => !isBlank(n));
};

/** No type parameters, or one without a constraint or a default. */
const hasSimpleTypeParameters = (n: Node | undefined): boolean =>
  n?._tag !== "Group" ||
  n.open !== "<" ||
  (n.items.length <= 1 &&
    n.items.every(
      (item) => !item.nodes.some((m) => isText("extends")(m) || isText("=")(m)),
    ));

/**
 * The parameters of a call signature `(a: A): B`, a construct signature
 * `new (a: A): B` or a constructor type `new (a: A) => B`.
 */
const isSignatureHead = (run: ReadonlyArray<Node>, k: number): boolean => {
  const typeParameters = run[k - 1];
  const start =
    typeParameters?._tag === "Group" && typeParameters.open === "<" ? k - 1 : k;
  const previous = run[before(run, start)];
  return (
    isText("new")(previous) ||
    (previous === undefined && isText(":")(run[after(run, k)]))
  );
};

/** The members of a union, split at its top-level `|`. */
const unionMembers = (
  nodes: ReadonlyArray<Node>,
): ReadonlyArray<ReadonlyArray<Node>> =>
  nodes
    .filter((n) => !isBlank(n))
    .reduce<Array<Array<Node>>>(
      (members, n) => {
        if (isText("|")(n)) members.push([]);
        else members[members.length - 1]?.push(n);
        return members;
      },
      [[]],
    );

/** `A`, `A.B` or `Option<A>`: a type reference, with type arguments or not. */
const isTypeReference = (member: ReadonlyArray<Node>): boolean => {
  const last = member[member.length - 1];
  const name =
    last?._tag === "Group" && last.open === "<" ? member.slice(0, -1) : member;
  return (
    name.length % 2 === 1 &&
    name.every((n, i) =>
      i % 2 === 0 ? isTextOf(["identifier"])(n) : isText(".")(n),
    )
  );
};

/**
 * A union that Prettier prints on one line, as it does its only object type
 * or reference: all its other members are `null` or `void`.
 * `{ a: A } | null` hugs, and its object type breaks when it does not fit.
 */
const isHuggedUnion = (nodes: ReadonlyArray<Node>): boolean => {
  if (!isUnion(nodes)) return false;
  const members = unionMembers(nodes);
  const empty = members.filter(
    (m) => m.length === 1 && (isText("null")(m[0]) || isText("void")(m[0])),
  );
  return (
    empty.length === members.length - 1 &&
    members.some((m) => isLoneGroup(m, ["{"]) || isTypeReference(m))
  );
};

/**
 * A type that Prettier keeps on the line of its `<` when it is the only type
 * argument: a keyword, a literal or a name without type arguments.
 */
const isSimpleType = (nodes: ReadonlyArray<Node>): boolean =>
  nodes.length > 0 &&
  nodes.every(
    (n, i) =>
      n._tag === "Text" &&
      (["identifier", "string", "number", "template"].includes(n.token.kind) ||
        (n.token.kind === "keyword" && !typeOperators.has(n.token.text)) ||
        // `A.B` and `-1`.
        (isText(".")(n) && i > 0 && i < nodes.length - 1) ||
        (isText("-")(n) && i === 0 && isTextOf(["number"])(nodes[1]))),
  );

/** A name right before a bracket, without a blank between them. */
const isAdjacentName = (n: Node | undefined): boolean =>
  isTextOf(["identifier", "string", "number"])(n) ||
  (isTextOf(["keyword"])(n) &&
    n?._tag === "Text" &&
    !typeOperators.has(n.token.text));

/**
 * `<` opens type parameters, not type arguments, before parameters
 * (`f<A>(`, `<A>(`) and after the name of a type, an interface or a class.
 */
const isTypeParameterList = (run: ReadonlyArray<Node>, k: number): boolean => {
  const next = run[k + 1];
  if (next?._tag === "Group" && next.open === "(") return true;
  const keyword = run[before(run, k - 1)];
  return (
    isAdjacentName(run[k - 1]) &&
    ["type", "interface", "class"].some((text) => isText(text)(keyword))
  );
};

/** `A[K]`: a `[` right after a name or a bracket opens an indexed access. */
const isIndexedAccess = (run: ReadonlyArray<Node>, k: number): boolean => {
  const previous = run[k - 1];
  return (
    previous?._tag === "Group" ||
    isAdjacentName(previous) ||
    isTextOf(["template"])(previous)
  );
};

/**
 * Whether the parameters at `k` break with the type parameters right before
 * them. They do in a function type and in a signature of an interface or an
 * object type. A function declaration and a class method print their type
 * parameters apart.
 */
const sharesTypeParameters = (
  run: ReadonlyArray<Node>,
  k: number,
  context: Context,
): boolean => {
  const typeParameters = run[k - 1];
  if (typeParameters?._tag !== "Group" || typeParameters.open !== "<")
    return false;
  if (!isAdjacentName(run[k - 2])) return true;
  return !(context === "class" || isText("function")(run[before(run, k - 2)]));
};

const modifiers: ReadonlySet<string> = new Set([
  "export",
  "declare",
  "default",
  "abstract",
  "const",
]);

/**
 * The keyword of the declaration whose body is the `{ }` at `k`: `interface`,
 * `class`, `namespace`, `module` or `enum`. The body ends the run, and the
 * keyword follows only modifiers and comes before a name.
 */
const bodyOf = (run: ReadonlyArray<Node>, k: number): O.Option<string> => {
  if (after(run, k) !== -1) return O.none;
  let i = after(run, -1);
  while (i >= 0 && i < k && isTextOf(["keyword"])(run[i])) {
    const node = run[i];
    const text = node?._tag === "Text" ? node.token.text : "";
    if (!modifiers.has(text))
      return ["interface", "class", "namespace", "module", "enum"].includes(
        text,
      ) && isTextOf(["identifier", "keyword", "string"])(run[after(run, i)])
        ? O.some(text)
        : O.none;
    i = after(run, i);
  }
  return O.none;
};

/** Words that can come before the name of a member. */
const memberModifiers: ReadonlySet<string> = new Set([
  "readonly",
  "-",
  "+",
  "static",
  "get",
  "set",
  "async",
  "public",
  "private",
  "protected",
  "abstract",
  "declare",
  "override",
  "accessor",
]);

/**
 * Marks the `[ ]` that starts a member as hugged: a computed name `[a]`, the
 * key of a mapped type `[K in A]` or an index signature `[key: string]`.
 * Prettier never breaks the brackets of these, only what they hold, and a
 * pattern's computed name takes no comma.
 */
const markKey = (nodes: ReadonlyArray<Node>): ReadonlyArray<Node> => {
  const k = nodes.findIndex(
    (n) =>
      !isBlank(n) && !(n._tag === "Text" && memberModifiers.has(n.token.text)),
  );
  const key = nodes[k];
  if (key?._tag !== "Group" || key.open !== "[") return nodes;
  const hugged: GroupNode = { ...key, shape: "hug", trailingComma: false };
  return nodes.map((n, i) => (i === k ? hugged : n));
};

/** An identifier name, which a property name can be without quotes. */
const identifierName = /^[$_\p{ID_Start}][$\u{200c}\u{200d}\p{ID_Continue}]*$/u;

/** A letter outside the Basic Multilingual Plane: no ES5 identifier has one. */
const astral = /[\u{10000}-\u{10ffff}]/u;

/**
 * Drops the quotes of a property name where Prettier 2 does: in a property
 * signature, a destructuring pattern or an object literal. The name needs no
 * escapes and must be an ES5 identifier. `'a': A` becomes `a: A`, but
 * `'a-b': A` and `'a'(): A` stay.
 */
const unquoteKey = (
  nodes: ReadonlyArray<Node>,
  value: boolean,
): ReadonlyArray<Node> => {
  const first = after(nodes, -1);
  const k =
    !value && isText("readonly")(nodes[first]) ? after(nodes, first) : first;
  const key = nodes[k];
  const next = after(nodes, k);
  const colon = !value && isText("?")(nodes[next]) ? after(nodes, next) : next;
  if (k < 0 || key?._tag !== "Text" || !isText(":")(nodes[colon])) return nodes;
  const raw = written.get(key.token) ?? key.token.text;
  const name = raw.slice(1, -1);
  if (
    key.token.kind !== "string" ||
    !isTerminated(raw, raw.charAt(0)) ||
    name.includes("\\") ||
    !identifierName.test(name) ||
    astral.test(name)
  )
    return nodes;
  const unquoted: TextNode = {
    _tag: "Text",
    token: { kind: "identifier", text: name },
  };
  return nodes.map((n, i) => (i === k ? unquoted : n));
};

/**
 * `enum E {`: the members of an enum are values, with commas between them.
 * The name is any text without punctuation, as the tokenizer splits some names.
 */
const isEnumBody = (run: ReadonlyArray<Node>, k: number): boolean => {
  for (let j = k - 1; j >= 0; j -= 1) {
    const node = run[j];
    if (isText("enum")(node)) return true;
    if (node?._tag !== "Text" || node.token.kind === "punctuation")
      return false;
  }
  return false;
};

const markItems = (
  group: GroupNode,
  mark: (nodes: ReadonlyArray<Node>) => ReadonlyArray<Node>,
): ReadonlyArray<Item> =>
  group.items.map((item) => ({ ...item, nodes: mark(item.nodes) }));

/**
 * `{ a: { b } }` or `{ a: [b] }`: a pattern with a property whose value is a
 * pattern. Prettier always breaks it, unless it is the only parameter.
 */
const holdsPattern = (group: GroupNode): boolean =>
  group.items.some((item) => {
    const nodes = item.nodes.filter((n) => !isBlank(n));
    const colon = nodes.findIndex(isText(":"));
    return (
      colon > 0 &&
      colon === nodes.length - 2 &&
      isLoneGroup(nodes.slice(colon + 1), ["{", "["])
    );
  });

/**
 * `[[1, 2], [3, 4]]` or `[{ a, b }, { c, d }]`: an array literal of two or
 * more literals of one kind, each with two or more items. Prettier always
 * breaks it.
 */
const holdsLiterals = (group: GroupNode): boolean => {
  const elements = group.items.map((item) =>
    item.nodes.filter((n) => !isBlank(n)),
  );
  const open = elements[0]?.[0];
  return (
    elements.length > 1 &&
    open?._tag === "Group" &&
    (open.open === "{" || open.open === "[") &&
    elements.every(
      (nodes) =>
        isLoneGroup(nodes, [open.open]) &&
        nodes[0]?._tag === "Group" &&
        nodes[0].items.length > 1,
    )
  );
};

/** `{ [K in A]: B }`: a mapped type. */
const isMappedType = (group: GroupNode): boolean => {
  if (group.items.length !== 1) return false;
  const nodes = group.items[0]?.nodes ?? [];
  const key = nodes.find(
    (n) =>
      !isBlank(n) && !(n._tag === "Text" && memberModifiers.has(n.token.text)),
  );
  const inner =
    key?._tag === "Group" && key.open === "["
      ? (key.items[0]?.nodes.filter((n) => !isBlank(n)) ?? [])
      : [];
  return isText("in")(inner[1]);
};

/**
 * A hugged parameter loses the forced break of the bracket it hugs: Prettier
 * prints that bracket in the group of the parameters. `(o: {` and `({` join
 * when they fit, however they were written.
 */
const unforceHugged = (item: Item): Item => {
  // The pattern of `({` or the object type of `(o: {`: the first bracket.
  const k = item.nodes.findIndex((n) => n._tag === "Group");
  const hugged = item.nodes[k];
  if (hugged?._tag !== "Group" || isMappedType(hugged)) return item;
  return {
    ...item,
    nodes: item.nodes.map((n, i) =>
      i === k ? { ...hugged, expanded: false, apart: false } : n,
    ),
  };
};

/** The only item of a group, if it has one. */
const soleItem = (
  items: ReadonlyArray<Item>,
): ReadonlyArray<Node> | undefined =>
  items.length === 1 ? items[0]?.nodes : undefined;

interface ReturnType {
  readonly nodes: ReadonlyArray<Node>;
  readonly forced: boolean;
}

/** The return types that `holdsForcedBreak` has an answer for, by first node. */
const returnTypes = new WeakMap<Node, ReadonlyArray<ReturnType>>();

/**
 * Whether a return type holds a forced break. The return type is not marked
 * yet, and its breaks depend on its marks, so this marks it. In a curried
 * type `(a: A) => (b: B) => C`, marking a return type asks the same about the
 * next one. Without the answers kept here, each `=>` would double the time.
 */
const holdsForcedBreak = (nodes: ReadonlyArray<Node>): boolean => {
  const first = nodes[0];
  if (first === undefined) return false;
  const known = returnTypes.get(first) ?? [];
  const same = known.find(
    (r) =>
      r.nodes.length === nodes.length &&
      r.nodes.every((n, i) => n === nodes[i]),
  );
  if (same !== undefined) return same.forced;
  const forced = hasExpanded(markRun(nodes, () => "type", "type"));
  returnTypes.set(first, [
    ...(returnTypes.get(first) ?? []),
    { nodes, forced },
  ]);
  return forced;
};

/**
 * Marks what each bracket of a run holds, and so how it breaks. `role` tells
 * which nodes are a pattern or an expression, not a type. In these, every
 * `{ }` is a pattern or an object literal, and only type arguments hold types
 * again. What follows a `=` in a pattern is an expression.
 */
const markRun = (
  run: ReadonlyArray<Node>,
  role: (k: number) => Role,
  context: Context,
): ReadonlyArray<Node> =>
  run.map((node, k): Node => {
    if (node._tag === "Text") return node;
    const nodeRole = role(k);
    if (nodeRole !== "type") {
      const pattern = nodeRole === "pattern";
      const items = markItems(node, (nodes) => {
        const equals = nodes.findIndex(isText("="));
        const marked = markRun(
          nodes,
          (j) =>
            node.open === "<"
              ? "type"
              : pattern && (equals < 0 || j < equals)
                ? "pattern"
                : "expression",
          "type",
        );
        return node.open === "{" ? unquoteKey(markKey(marked), true) : marked;
      });
      const list = node.open === "{" || node.open === "[";
      const marked = { ...node, items };
      return {
        ...marked,
        expanded: pattern
          ? // A pattern that holds a pattern, unless it has a default value.
            node.open === "{" &&
            holdsPattern(marked) &&
            !isText("=")(run[after(run, k)])
          : node.open === "{"
            ? node.expanded
            : node.open === "[" && holdsLiterals(marked),
        commas: node.open === "{",
        trailingComma: list,
        pattern,
        apart: list,
        // `a[0]` in a default value.
        shape: node.open === "[" && isIndexedAccess(run, k) ? "hug" : "break",
      };
    }
    switch (node.open) {
      case "(": {
        const parameters = holdsParameters(run, k, node);
        const items = markItems(node, (nodes) =>
          markParameter(nodes, parameters),
        );
        const sole = soleItem(items);
        // Prettier gives parentheses around a conditional type a group of
        // their own when they are the whole check type or the whole extends
        // type of another: `(A extends B ? C : D) extends E`.
        const previous = run[before(run, k)];
        const test =
          !parameters &&
          sole !== undefined &&
          O.isSome(conditionalOf(trimBlanks(sole))) &&
          ((isText("extends")(run[after(run, k)]) &&
            !(
              previous?._tag === "Text" && insideTest.has(previous.token.text)
            )) ||
            (isText("extends")(previous) && isText("?")(run[after(run, k)])));
        // Prettier prints parentheses around a type with no line breaks,
        // unless they hold a union.
        const hug =
          sole !== undefined &&
          !test &&
          (parameters
            ? isHuggedParameter(sole)
            : !isUnion(sole) || isHuggedUnion(sole));
        const returnType = parameters ? returnTypeOf(run, k) : undefined;
        const forced = returnType !== undefined && holdsForcedBreak(returnType);
        // Prettier's shouldGroupFunctionParameters.
        const grouped =
          returnType !== undefined &&
          sole !== undefined &&
          hasSimpleTypeParameters(run[k - 1]) &&
          (isLoneGroup(returnType, ["{"]) || forced);
        // Parentheses around a union are a group of their own too.
        const apart = parameters ? grouped || isSignatureHead(run, k) : !hug;
        return {
          ...node,
          items: parameters && hug ? items.map(unforceHugged) : items,
          shape: hug ? "hug" : "break",
          unionLines: !parameters,
          sharesTypeParameters:
            parameters && sharesTypeParameters(run, k, context),
          apart,
          breaksWithReturnType: !hug && !apart && forced,
        };
      }
      case "<": {
        const items = markItems(node, (nodes) =>
          markRun(nodes, () => "type", "type"),
        );
        const typeArguments = !isTypeParameterList(run, k);
        const sole = typeArguments ? soleItem(items) : undefined;
        return {
          ...node,
          items,
          shape:
            sole === undefined
              ? "break"
              : isSimpleType(sole)
                ? "rigid"
                : isLoneGroup(sole, ["{"]) || isHuggedUnion(sole)
                  ? "hug"
                  : "break",
          unionLines: typeArguments,
        };
      }
      case "[":
        return {
          ...node,
          items: markItems(node, (nodes) =>
            markRun(nodes, () => "type", "type"),
          ),
          shape: isIndexedAccess(run, k) ? "hug" : "break",
          apart: true,
        };
      default: {
        const body = bodyOf(run, k);
        const members = isEnumBody(run, k);
        const inner: Context = O.isSome(body)
          ? body.value === "class"
            ? "class"
            : body.value === "interface"
              ? "type"
              : "declaration"
          : "type";
        // A class property, an enum member and a statement keep their quotes.
        const unquotes =
          !members && (O.isNone(body) || body.value === "interface");
        return {
          ...node,
          items: markItems(node, (nodes) => {
            const marked = markKey(
              markRun(nodes, () => (members ? "expression" : "type"), inner),
            );
            return unquotes ? unquoteKey(marked, false) : marked;
          }),
          // Prettier always breaks the body of a declaration, and a mapped
          // type written over several lines.
          expanded:
            node.expanded ||
            O.isSome(body) ||
            (isMappedType(node) && node.multiline),
          commas: members,
          trailingComma: members,
          apart: true,
        };
      }
    }
  });

// -------------------------------------------------------------------------------------
// printing
// -------------------------------------------------------------------------------------

const flat = (nodes: ReadonlyArray<Node>): string =>
  nodes.map(flatNode).join("");

/** Flat text of each group, computed once: layout asks for it again at every step. */
const flatGroups = new WeakMap<GroupNode, string>();

const flatNode = (node: Node): string => {
  if (node._tag === "Text") return node.token.text;
  const cached = flatGroups.get(node);
  if (cached !== undefined) return cached;
  const pad = node.open === "{" ? " " : "";
  const body = node.items
    .map((item, k) => {
      // A hole at the end keeps the comma that makes it: `[a, ,]`.
      if (k === node.items.length - 1)
        return isHole(node, item) ? "," : flat(item.nodes);
      const separator = pipe(
        item.separator,
        O.getOrElse((): string =>
          node.open === "{" && !node.commas ? ";" : ",",
        ),
      );
      return `${flat(item.nodes)}${separator} `;
    })
    .join("");
  const text =
    node.items.length === 0
      ? node.open + node.close
      : node.open + pad + body + pad + node.close;
  flatGroups.set(node, text);
  return text;
};

const expandedGroups = new WeakMap<GroupNode, boolean>();

/** A group written over several lines, or holding one, must break. */
const isExpanded = (group: GroupNode): boolean => {
  const cached = expandedGroups.get(group);
  if (cached !== undefined) return cached;
  // An empty `{ }` prints as `{}`, however it was written.
  const expanded =
    (group.expanded && group.items.length > 0) ||
    group.items.some((item) => hasExpanded(item.nodes));
  expandedGroups.set(group, expanded);
  return expanded;
};

/** A forced break makes the flat form unusable. */
const hasExpanded = (nodes: ReadonlyArray<Node>): boolean =>
  nodes.some((n) => n._tag === "Group" && isExpanded(n));

const lastLineWidth = (text: string): number =>
  text.length - (text.lastIndexOf("\n") + 1);

/** Whether the nodes fit flat from `column`; stops at the first node past the width. */
const fits = (
  nodes: ReadonlyArray<Node>,
  column: number,
  width: number,
): boolean => {
  let room = width - column;
  for (const node of nodes) {
    if (node._tag === "Group" && isExpanded(node)) return false;
    room -= flatNode(node).length;
    if (room < 0) return false;
  }
  return true;
};

/**
 * The group to break: the first one that must break, else the first one, as
 * Prettier does with curried signatures (what follows it is laid out again,
 * so later groups break only when the rest still does not fit). Type
 * parameter and argument lists (`<...>`) break only when nothing else can,
 * and then the first one that does not fit breaks. A rigid group breaks only
 * to lay out a forced break inside it.
 */
const pickGroup = (
  nodes: ReadonlyArray<Node>,
  column: number,
  width: number,
  trailing: number,
): O.Option<number> => {
  const candidates = pipe(
    nodes,
    RA.filterMapWithIndex((i, node) =>
      node._tag === "Group" && canBreak(node) ? O.some({ i, node }) : O.none,
    ),
  );
  const mustBreak = (node: GroupNode) =>
    node.breaksWithReturnType || hasExpanded([node]);
  const first = (p: (node: GroupNode) => boolean) =>
    pipe(
      candidates,
      RA.findFirst(({ node }) => p(node)),
      O.map(({ i }) => i),
    );
  return pipe(
    first(mustBreak),
    O.alt(() => first((node) => node.open !== "<")),
    // As in Prettier, each list stays flat when it fits with the text up to
    // the next place to break.
    O.alt(() =>
      pipe(
        candidates,
        RA.findFirst(
          ({ i }) =>
            !fits(
              nodes.slice(0, i + 1),
              column,
              width - trailingWidth(nodes.slice(i + 1), trailing),
            ),
        ),
        O.map(({ i }) => i),
      ),
    ),
    O.alt(() => first(() => true)),
  );
};

const breakableGroups = new WeakMap<GroupNode, boolean>();

/**
 * Whether a group can put a line break anywhere: it holds something, and it
 * is not rigid. A hugged group breaks only inside its item, so that item must
 * hold a group that can break, or be a conditional type or an intersection.
 * A forced break always can.
 */
const canBreak = (group: GroupNode): boolean => {
  const cached = breakableGroups.get(group);
  if (cached !== undefined) return cached;
  const sole = soleItem(group.items);
  const breaks =
    group.items.length > 0 &&
    (isExpanded(group) ||
      group.shape === "break" ||
      (group.shape === "hug" &&
        (sole === undefined ||
          sole.some((n) => n._tag === "Group" && canBreak(n)) ||
          O.isSome(structureOf(sole)))));
  breakableGroups.set(group, breaks);
  return breaks;
};

const isText =
  (text: string) =>
  (n: Node | undefined): boolean =>
    n?._tag === "Text" && n.token.text === text;

/**
 * A union at this level: `A | B`, but not `() => A | B` (a function that
 * returns one) or `A | B extends C ? D : E` (a conditional type).
 */
const isUnion = (nodes: ReadonlyArray<Node>): boolean => {
  const bar = nodes.findIndex(isText("|"));
  const last = nodes.findLast((n) => !isBlank(n));
  return (
    bar >= 0 &&
    !nodes.slice(0, bar).some(isText("=>")) &&
    !nodes.some(isText("extends")) &&
    // `A | ` is the start of a union cut at a group that breaks, not a union.
    last !== undefined &&
    !isText("|")(last)
  );
};

/**
 * Where a union may go on lines of its own, as Prettier puts it in type
 * aliases and annotations: after the first top-level `=` (`type A = B | C`),
 * else after a `:` with nothing bracketed before it (`const a: B | C`,
 * `readonly a: B | C`; not a function's return type).
 */
const unionStart = (nodes: ReadonlyArray<Node>): O.Option<number> =>
  pipe(
    nodes,
    RA.findIndex(isText("=")),
    O.alt(() =>
      pipe(
        nodes,
        RA.findIndex(isText(":")),
        // Not the `:` of a conditional type: a `?` only marks an optional member.
        O.filter((i) =>
          nodes
            .slice(0, i)
            .every(
              (n, k) => n._tag === "Text" && (!isText("?")(n) || k === i - 1),
            ),
        ),
      ),
    ),
    O.filter((i) => {
      const rest = nodes.slice(i + 1);
      return isUnion(rest) && !isHuggedUnion(rest);
    }),
  );

const splitUnion = (
  nodes: ReadonlyArray<Node>,
): ReadonlyArray<ReadonlyArray<Node>> => {
  const members: Array<ReadonlyArray<Node>> = [];
  let current: Array<Node> = [];
  for (const node of nodes) {
    if (
      isUnionOperator(node) &&
      node._tag === "Text" &&
      node.token.text === "|"
    ) {
      members.push(normalizeRun(current));
      current = [];
    } else current.push(node);
  }
  members.push(normalizeRun(current));
  return members.filter((m) => m.length > 0);
};

// -------------------------------------------------------------------------------------
// conditional types, intersections, type aliases and heritage clauses
// -------------------------------------------------------------------------------------

/** The nodes without blanks at either end. */
const trimBlanks = (nodes: ReadonlyArray<Node>): ReadonlyArray<Node> => {
  const start = after(nodes, -1);
  return start < 0 ? [] : nodes.slice(start, before(nodes, nodes.length) + 1);
};

/** The column where text that starts at `column` ends. */
const endColumn = (column: number, text: string): number =>
  text.includes("\n") ? lastLineWidth(text) : column + text.length;

/** A line break, and the blanks that indent the next line to `level`. */
const newline = (level: number): string => `\n${" ".repeat(level)}`;

/** The width of ` extends ` in the test of a conditional type. */
const extendsWidth = " extends ".length;

/** `A extends B ? C : D`, split at its `?` and its `:`. */
interface Conditional {
  /** The check type and the extends type: `A extends B`. */
  readonly test: ReadonlyArray<Node>;
  readonly consequent: ReadonlyArray<Node>;
  readonly alternate: ReadonlyArray<Node>;
}

/** Tokens that the test of a conditional type never holds outside brackets. */
const outsideTest: ReadonlySet<string> = new Set([":", "=", ",", "implements"]);

/**
 * Tokens before parentheses that make them a part of a larger check type,
 * not the whole of it: `keyof (A extends B ? C : D) extends E`.
 */
const insideTest: ReadonlySet<string> = new Set([
  "keyof",
  "readonly",
  "unique",
  "&",
  "|",
]);

/**
 * A conditional type at the top level of the nodes. The first `?` after
 * `extends` starts the true branch. Its `:` is the first one that no nested
 * `?` claims. A function type before `extends` returns the conditional type
 * instead, so it is not one.
 */
const conditionalOf = (nodes: ReadonlyArray<Node>): O.Option<Conditional> => {
  const extendsAt = nodes.findIndex(isText("extends"));
  const question = nodes.findIndex((n, i) => i > extendsAt && isText("?")(n));
  const test = nodes.slice(0, question);
  if (
    extendsAt <= 0 ||
    question < 0 ||
    nodes.slice(0, extendsAt).some((n) => isText("=>")(n) || isText("?")(n)) ||
    test.some((n) => n._tag === "Text" && outsideTest.has(n.token.text))
  )
    return O.none;
  let open = 0;
  for (let i = question + 1; i < nodes.length; i += 1) {
    if (isText("?")(nodes[i])) open += 1;
    else if (isText(":")(nodes[i])) {
      if (open > 0) open -= 1;
      else {
        const consequent = trimBlanks(nodes.slice(question + 1, i));
        const alternate = trimBlanks(nodes.slice(i + 1));
        // A default or the next item follows a type: it is not in a branch.
        return consequent.length > 0 &&
          alternate.length > 0 &&
          !alternate.some((n) => isText("=")(n) || isText(",")(n))
          ? O.some({ test: trimBlanks(test), consequent, alternate })
          : O.none;
      }
    }
  }
  return O.none;
};

/** Tokens that join or end types other than with `&`: an intersection holds none of them. */
const outsideIntersection: ReadonlySet<string> = new Set([
  "|",
  "extends",
  "implements",
  "=>",
  "?",
  ":",
  "=",
  ",",
  "is",
  "asserts",
  "in",
  "as",
]);

/** The members of an intersection at the top level of the nodes, split at its `&`. */
const intersectionOf = (
  nodes: ReadonlyArray<Node>,
): O.Option<ReadonlyArray<ReadonlyArray<Node>>> => {
  if (
    !nodes.some(isText("&")) ||
    nodes.some(
      (n) => n._tag === "Text" && outsideIntersection.has(n.token.text),
    )
  )
    return O.none;
  const members: Array<ReadonlyArray<Node>> = [];
  let current: Array<Node> = [];
  for (const node of nodes) {
    if (isText("&")(node)) {
      members.push(trimBlanks(current));
      current = [];
    } else current.push(node);
  }
  members.push(trimBlanks(current));
  return members.every((m) => m.length > 0) ? O.some(members) : O.none;
};

/** A type that Prettier 2 breaks at its operators, not at its brackets. */
type Structure =
  | { readonly _tag: "Conditional"; readonly conditional: Conditional }
  | {
      readonly _tag: "Intersection";
      readonly members: ReadonlyArray<ReadonlyArray<Node>>;
    };

/** The conditional type or the intersection that the nodes are, if they are one. */
const structureOf = (nodes: ReadonlyArray<Node>): O.Option<Structure> => {
  const type = trimBlanks(nodes);
  return pipe(
    conditionalOf(type),
    O.map((conditional): Structure => ({ _tag: "Conditional", conditional })),
    O.alt(() =>
      pipe(
        intersectionOf(type),
        O.map((members): Structure => ({ _tag: "Intersection", members })),
      ),
    ),
  );
};

/**
 * How much of a type stays on the line where it starts: the text up to its
 * first place to break, and whether it has one.
 */
interface Lead {
  readonly width: number;
  readonly stops: boolean;
}

/** The text up to the first bracket that can break, with what that bracket keeps on the line. */
const leadSpan = (nodes: ReadonlyArray<Node>): Lead => {
  let width = 0;
  for (const node of nodes) {
    if (node._tag === "Group" && canBreak(node))
      return { width: width + leadWidth(node), stops: true };
    width += flatNode(node).length;
  }
  return { width, stops: false };
};

/**
 * The lead of a type. A conditional type can break before its `?`, and an
 * intersection before a member on a line of its own.
 */
const leadOf = (nodes: ReadonlyArray<Node>): Lead =>
  pipe(
    structureOf(nodes),
    O.match(
      () => leadSpan(nodes),
      (structure) => {
        if (structure._tag === "Conditional")
          return testLead(structure.conditional.test);
        const first = leadOf(structure.members[0] ?? []);
        if (first.stops) return first;
        const following = followingLead(structure.members, 0);
        return {
          width: first.width + following.width,
          stops: following.stops,
        };
      },
    ),
  );

/** The width of a lead, with what follows the type when the type cannot break. */
const leadWidthOf = (lead: Lead, trailing: number): number =>
  lead.stops ? lead.width : lead.width + trailing;

/** An object type or a mapped type: `{ ... }`. */
const isObjectMember = (member: ReadonlyArray<Node> | undefined): boolean =>
  isLoneGroup(member ?? [], ["{"]);

/**
 * Whether member `i` of an intersection starts a line of its own when the
 * intersection breaks: neither it nor the member before it is an object type.
 */
const startsLine = (
  members: ReadonlyArray<ReadonlyArray<Node>>,
  i: number,
): boolean => !isObjectMember(members[i - 1]) && !isObjectMember(members[i]);

/** What follows member `i` of an intersection on its line, up to where the line can break. */
const followingLead = (
  members: ReadonlyArray<ReadonlyArray<Node>>,
  i: number,
): Lead => {
  let width = 0;
  for (let j = i + 1; j < members.length; j += 1) {
    if (startsLine(members, j)) return { width: width + 2, stops: true };
    const lead = leadOf(members[j] ?? []);
    width += 3 + lead.width;
    if (lead.stops) return { width, stops: true };
  }
  return { width, stops: false };
};

/**
 * Lays out an intersection that does not fit, as Prettier 2 does. A member
 * starts a line of its own, two spaces in, when neither it nor the member
 * before it is an object type. An object type joins its neighbors with
 * ` & `, and it moves two spaces in after the second member.
 */
const layoutIntersection = (
  members: ReadonlyArray<ReadonlyArray<Node>>,
  column: number,
  indent: number,
  width: number,
  trailing: number,
): string => {
  let text = "";
  let col = column;
  let indented = false;
  members.forEach((member, i) => {
    let level = indent;
    if (i > 0 && startsLine(members, i)) {
      text += ` &${newline(indent + 2)}`;
      col = indent + 2;
      level = indent + 2;
    } else if (i > 0) {
      const mixed = isObjectMember(members[i - 1]) !== isObjectMember(member);
      if (mixed && i > 1) indented = true;
      if (mixed ? i > 1 : indented) level = indent + 2;
      text += " & ";
      col += 3;
    }
    const piece = layout(
      member,
      col,
      level,
      width,
      false,
      leadWidthOf(followingLead(members, i), trailing),
    );
    text += piece;
    col = endColumn(col, piece);
  });
  return text;
};

/**
 * A conditional type in a branch, bare or in parentheses. Prettier 2 drops
 * the parentheses of a branch when the conditional type around it breaks.
 */
const branchConditional = (
  nodes: ReadonlyArray<Node>,
): O.Option<Conditional> => {
  const only = nodes.length === 1 ? nodes[0] : undefined;
  const inner =
    only?._tag === "Group" && only.open === "(" && only.items.length === 1
      ? (only.items[0]?.nodes ?? [])
      : nodes;
  return conditionalOf(trimBlanks(inner));
};

/** The check type and the `extends` type of the test of a conditional type. */
const splitTest = (
  test: ReadonlyArray<Node>,
): {
  readonly check: ReadonlyArray<Node>;
  readonly type: ReadonlyArray<Node>;
} => {
  const extendsAt = test.findIndex(isText("extends"));
  return {
    check: trimBlanks(test.slice(0, extendsAt)),
    type: trimBlanks(test.slice(extendsAt + 1)),
  };
};

/** A union that does not hug its members: it can break before each one. */
const isBreakingUnion = (nodes: ReadonlyArray<Node>): boolean =>
  isUnion(nodes) && !isHuggedUnion(nodes);

/**
 * A union on lines of its own, two spaces in from `indent`: each member
 * starts with `| `, and breaks two spaces further in.
 */
const layoutUnionLines = (
  nodes: ReadonlyArray<Node>,
  indent: number,
  width: number,
  trailing: number,
): string => {
  const members = splitUnion(nodes);
  return members
    .map(
      (member, k) =>
        `${newline(indent + 2)}| ${layout(member, indent + 4, indent + 4, width, false, k === members.length - 1 ? trailing : 0)}`,
    )
    .join("");
};

/** The lead of a type in a test: a union can break before its first member. */
const testTypeLead = (nodes: ReadonlyArray<Node>): Lead =>
  isBreakingUnion(nodes) ? { width: 0, stops: true } : leadOf(nodes);

/**
 * The lead of the test of a conditional type. The test ends its line, so the
 * lead stops there.
 */
const testLead = (test: ReadonlyArray<Node>): Lead => {
  const { check, type } = splitTest(test);
  const first = testTypeLead(check);
  return first.stops
    ? first
    : {
        width: first.width + extendsWidth + testTypeLead(type).width,
        stops: true,
      };
};

/** Lays out a type in a test: a union that does not fit puts each member on a line of its own. */
const layoutTestType = (
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  trailing: number,
): string =>
  isBreakingUnion(nodes) && !fits(nodes, column, width - trailing)
    ? layoutUnionLines(nodes, indent, width, trailing)
    : layout(nodes, column, indent, width, false, trailing);

/** Joins two pieces of text, without the blanks before a line break. */
const glue = (head: string, text: string): string =>
  text.startsWith("\n") ? head.trimEnd() + text : head + text;

/**
 * Lays out the test of a conditional type, which ends its line. Prettier 2
 * prints its check type and its `extends` type in groups of their own. A
 * union that does not fit puts each member on a line of its own, two spaces
 * in, and an intersection breaks before its members.
 */
const layoutTest = (
  test: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
): string => {
  if (fits(test, column, width)) return flat(test);
  const { check, type } = splitTest(test);
  const head = layoutTestType(
    check,
    column,
    indent,
    width,
    leadWidthOf(testTypeLead(type), 0) + extendsWidth,
  );
  const col = endColumn(column, head);
  return glue(
    `${head} extends `,
    layoutTestType(type, col + extendsWidth, indent, width, 0),
  );
};

/**
 * Lays out a conditional type that does not fit, as Prettier 2 does: its test
 * on the first line, and each branch on a line of its own at `level`. The
 * test breaks from `testIndent`.
 */
const layoutConditional = (
  conditional: Conditional,
  column: number,
  testIndent: number,
  level: number,
  width: number,
  trailing: number,
): string =>
  layoutTest(conditional.test, column, testIndent, width) +
  layoutBranches(conditional, level, width, trailing);

/**
 * The branches of a conditional type. A conditional type in the false branch
 * continues the chain at the same level, and its test breaks two spaces in.
 */
const layoutBranches = (
  conditional: Conditional,
  level: number,
  width: number,
  trailing: number,
): string => {
  const consequent = `${newline(level)}${layoutBranch("?", conditional.consequent, level, width, 0)}`;
  return pipe(
    branchConditional(conditional.alternate),
    O.match(
      () =>
        `${consequent}${newline(level)}${layoutBranch(":", conditional.alternate, level, width, trailing)}`,
      (next) =>
        `${consequent}${newline(level)}${glue(": ", layoutTest(next.test, level + 2, level + 2, width))}${layoutBranches(next, level, width, trailing)}`,
    ),
  );
};

/**
 * Lays out a branch after its `?` or `:`. The type breaks two spaces in from
 * the mark. A conditional type in the true branch breaks with the chain, two
 * spaces further in. A union that does not fit puts each member on a line of
 * its own.
 */
const layoutBranch = (
  mark: string,
  nodes: ReadonlyArray<Node>,
  level: number,
  width: number,
  trailing: number,
): string => {
  const inner = level + 2;
  const nested = mark === "?" ? branchConditional(nodes) : O.none;
  if (O.isSome(nested))
    return glue(
      `${mark} `,
      layoutConditional(nested.value, inner, inner, inner, width, trailing),
    );
  if (isBreakingUnion(nodes) && !fits(nodes, inner, width - trailing))
    return mark + layoutUnionLines(nodes, level + 2, width, trailing);
  return `${mark} ${layout(nodes, inner, inner, width, false, trailing)}`;
};

/** Tokens of a type: the `:` of an annotation comes before all of them. */
const typeTokens: ReadonlySet<string> = new Set([
  "extends",
  "implements",
  "=",
  "=>",
  "|",
  "&",
  "is",
  ",",
]);

/**
 * The key of a mapped type, `K in A as B`, holds two types: the constraint
 * after `in`, and the name type after `as`. The key itself is not a type, so
 * neither a union nor the test of a conditional type takes in `K in`. The
 * type starts after `as` when the name type is a conditional type or an
 * intersection, and after `in` otherwise. The first node is at `first`.
 */
const mappedKeyType = (
  nodes: ReadonlyArray<Node>,
  first: number,
): O.Option<number> => {
  const inAt = after(nodes, first);
  if (!isTextOf(["identifier"])(nodes[first]) || !isText("in")(nodes[inAt]))
    return O.none;
  const asAt = nodes.findIndex((n, i) => i > inAt && isText("as")(n));
  return O.some(
    asAt >= 0 && O.isSome(structureOf(nodes.slice(asAt + 1)))
      ? asAt + 1
      : inAt + 1,
  );
};

/**
 * Where the type of a run starts: after a leading `:` or `=>`, as in what
 * follows broken parameters, or else after the `:` of an annotation. A run
 * without an annotation is a type itself. A fragment holds no other type.
 */
const typeStart = (
  nodes: ReadonlyArray<Node>,
  fragment: boolean,
): O.Option<number> => {
  const first = after(nodes, -1);
  if (isText(":")(nodes[first]) || isText("=>")(nodes[first]))
    return O.some(first + 1);
  if (fragment) return O.none;
  const key = mappedKeyType(nodes, first);
  if (O.isSome(key)) return key;
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (isText(":")(node)) return O.some(i + 1);
    if (
      node?._tag === "Text" &&
      (typeTokens.has(node.token.text) ||
        (isText("?")(node) && !isText(":")(nodes[after(nodes, i)])))
    )
      break;
  }
  return O.some(0);
};

/**
 * After the `=>` of a function type at `start`, or a constructor type: the
 * return type. Else `start` itself.
 */
const arrowType = (nodes: ReadonlyArray<Node>, start: number): number => {
  let i = after(nodes, start - 1);
  if (isText("abstract")(nodes[i])) i = after(nodes, i);
  if (isText("new")(nodes[i])) i = after(nodes, i);
  const typeParameters = nodes[i];
  if (typeParameters?._tag === "Group" && typeParameters.open === "<")
    i = after(nodes, i);
  const parameters = nodes[i];
  const arrow = after(nodes, i);
  return parameters?._tag === "Group" &&
    parameters.open === "(" &&
    isText("=>")(nodes[arrow])
    ? arrowType(nodes, arrow + 1)
    : start;
};

/** After `x is` or `asserts x is`: the type of a type predicate. */
const predicateType = (nodes: ReadonlyArray<Node>, start: number): number => {
  const first = after(nodes, start - 1);
  const name = isText("asserts")(nodes[first]) ? after(nodes, first) : first;
  const is = after(nodes, name);
  return isTextOf(["identifier", "keyword"])(nodes[name]) &&
    isText("is")(nodes[is])
    ? is + 1
    : start;
};

/**
 * Lays out a run whose type is a conditional type or an intersection. The
 * type can also be the return type of a function type. The text before the
 * type breaks only when it cannot hold the start of the type. Parameters that
 * share a group with their return type break first, as in Prettier.
 * Parameters grouped apart or hugged stay on their line when they fit with
 * the start of the type.
 */
const layoutStructure = (
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  fragment: boolean,
  trailing: number,
): O.Option<string> =>
  pipe(
    typeStart(nodes, fragment),
    O.map((start) =>
      after(nodes, predicateType(nodes, arrowType(nodes, start)) - 1),
    ),
    O.filter(
      (start) =>
        start >= 0 &&
        !nodes
          .slice(0, start)
          .some(
            (n) =>
              n._tag === "Group" &&
              n.open !== "<" &&
              !n.apart &&
              n.shape !== "hug" &&
              canBreak(n),
          ),
    ),
    O.flatMap((start) => {
      const type = nodes.slice(start);
      return pipe(
        structureOf(type),
        O.map((structure) => {
          const head = layout(
            nodes.slice(0, start),
            column,
            indent,
            width,
            true,
            leadWidthOf(leadOf(type), trailing),
          );
          const col = endColumn(column, head);
          if (fits(type, col, width - trailing)) return head + flat(type);
          return glue(
            head,
            structure._tag === "Conditional"
              ? layoutConditional(
                  structure.conditional,
                  col,
                  indent,
                  indent + 2,
                  width,
                  trailing,
                )
              : layoutIntersection(
                  structure.members,
                  col,
                  indent,
                  width,
                  trailing,
                ),
          );
        }),
      );
    }),
  );

/**
 * `type A<B> = C`: the index of its `=`, and whether Prettier 2 lays it out as
 * `break-lhs`. It does when the alias has several type parameters, and one of
 * them has a constraint or a default.
 */
const typeAliasOf = (
  nodes: ReadonlyArray<Node>,
): O.Option<{ readonly equals: number; readonly breakLhs: boolean }> => {
  const equals = nodes.findIndex(isText("="));
  const head = nodes.slice(0, Math.max(equals, 0)).filter((n) => !isBlank(n));
  const keyword = head.findIndex(isText("type"));
  const [name, parameters, ...rest] = head.slice(keyword + 1);
  if (
    equals < 0 ||
    keyword < 0 ||
    !head
      .slice(0, keyword)
      .every((n) => isText("export")(n) || isText("declare")(n)) ||
    !isTextOf(["identifier", "keyword"])(name) ||
    rest.length > 0 ||
    (parameters !== undefined &&
      (parameters._tag !== "Group" || parameters.open !== "<"))
  )
    return O.none;
  const items = parameters?._tag === "Group" ? parameters.items : [];
  return O.some({
    equals,
    breakLhs:
      items.length > 1 &&
      items.some((item) =>
        item.nodes.some((n) => isText("extends")(n) || isText("=")(n)),
      ),
  });
};

/**
 * Lays out a type alias that does not fit, as Prettier 2 does. Its type
 * parameters break only when `type A<B> =` does not fit. For `break-lhs`,
 * they break when it does not fit with the start of the right side. Else a
 * right side whose start does not fit after the `=` moves to the next line.
 */
const layoutAlias = (
  alias: { readonly equals: number; readonly breakLhs: boolean },
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  trailing: number,
): string => {
  const right = trimBlanks(nodes.slice(alias.equals + 1));
  const start = leadWidthOf(leadOf(right), trailing);
  const head = layout(
    nodes.slice(0, alias.equals + 1),
    column,
    indent,
    width,
    true,
    alias.breakLhs ? 1 + start : 0,
  );
  const col = endColumn(column, head);
  return alias.breakLhs || col + 1 + start <= width
    ? glue(`${head} `, layout(right, col + 1, indent, width, false, trailing))
    : `${head}${newline(indent + 2)}${layout(right, indent + 2, indent + 2, width, false, trailing)}`;
};

/** A heritage clause: `extends` or `implements`, and its types. */
interface Clause {
  readonly keyword: string;
  readonly types: ReadonlyArray<ReadonlyArray<Node>>;
}

/** `interface A<B> extends C, D {` or `class A<B> extends C implements D {`. */
interface Heritage {
  /** The declaration up to its name and its type parameters. */
  readonly head: ReadonlyArray<Node>;
  readonly typeParameters: boolean;
  readonly clauses: ReadonlyArray<Clause>;
  readonly body: GroupNode;
  readonly isClass: boolean;
}

/** An interface extends types, and a class extends one type and implements others. */
const validClauses = (
  clauses: ReadonlyArray<Clause>,
  isClass: boolean,
): boolean => {
  const [first, second, ...rest] = clauses;
  if (first === undefined || rest.length > 0) return false;
  if (!isClass) return second === undefined && first.keyword === "extends";
  const base = first.keyword === "implements" || first.types.length === 1;
  return second === undefined
    ? base
    : first.keyword === "extends" && base && second.keyword === "implements";
};

/**
 * The heritage of an interface or a class whose body ends the run. The
 * clauses come right after the name and its type parameters.
 */
const heritageOf = (nodes: ReadonlyArray<Node>): O.Option<Heritage> => {
  const k = nodes.length - 1;
  const body = nodes[k];
  if (body?._tag !== "Group" || body.open !== "{") return O.none;
  return pipe(
    bodyOf(nodes, k),
    O.filter((keyword) => keyword === "interface" || keyword === "class"),
    O.flatMap((keyword) => {
      const name = after(nodes, nodes.findIndex(isText(keyword)));
      const parameters = nodes[name + 1];
      const typeParameters =
        parameters?._tag === "Group" && parameters.open === "<";
      const end = typeParameters ? name + 2 : name + 1;
      const clauses: Array<{ keyword: string; types: Array<Array<Node>> }> = [];
      for (const node of nodes.slice(end, k)) {
        const current = clauses[clauses.length - 1];
        if (isText("extends")(node) || isText("implements")(node))
          clauses.push({ keyword: flatNode(node), types: [[]] });
        else if (current === undefined) {
          if (!isBlank(node)) return O.none;
        } else if (isText(",")(node)) current.types.push([]);
        else current.types[current.types.length - 1]?.push(node);
      }
      const trimmed = clauses.map((clause) => ({
        keyword: clause.keyword,
        types: clause.types.map(trimBlanks),
      }));
      const isClass = keyword === "class";
      return trimmed.every((clause) =>
        clause.types.every((t) => t.length > 0),
      ) && validClauses(trimmed, isClass)
        ? O.some({
            head: nodes.slice(0, end),
            typeParameters,
            clauses: trimmed,
            body,
            isClass,
          })
        : O.none;
    }),
  );
};

/**
 * The types of an `extends` clause of an interface. Each type after the
 * first goes on a line of its own, two spaces further in.
 */
const layoutTypes = (
  types: ReadonlyArray<ReadonlyArray<Node>>,
  column: number,
  level: number,
  width: number,
  rest: number,
): string => {
  if (types.length === 1)
    return layout(types[0] ?? [], column, level, width, false, rest);
  let text = "";
  let col = column;
  types.forEach((type, i) => {
    if (i > 0) {
      text += `,${newline(level + 2)}`;
      col = level + 2;
    }
    const last = i === types.length - 1;
    const piece = layout(type, col, level + 2, width, false, last ? rest : 1);
    text += piece;
    col = endColumn(col, piece);
  });
  return text;
};

/**
 * The types of an `implements` clause: on its line when they fit, or else
 * each on a line of its own, two spaces further in.
 */
const layoutImplements = (
  types: ReadonlyArray<ReadonlyArray<Node>>,
  column: number,
  level: number,
  width: number,
  rest: number,
): string => {
  const line = ` ${types.map(flat).join(", ")}`;
  if (!types.some(hasExpanded) && column + line.length <= width - rest)
    return line;
  return types
    .map((type, i) => {
      const last = i === types.length - 1;
      const text = layout(
        type,
        level + 2,
        level + 2,
        width,
        false,
        last ? rest : 1,
      );
      return `${newline(level + 2)}${text}${last ? "" : ","}`;
    })
    .join("");
};

/**
 * Lays out an interface or a class whose heritage clauses do not fit on the
 * line of its name, as Prettier 2 does. The clauses move to lines of their
 * own, two spaces in, after type parameters that fit on the first line. A
 * class that implements interfaces moves its `{` to a line of its own.
 * Prettier 2 does not group the `extends` clause of a class alone.
 */
const layoutHeritage = (
  heritage: Heritage,
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  trailing: number,
): O.Option<string> => {
  const { head, clauses, body } = heritage;
  const bodyLead = canBreak(body)
    ? leadWidth(body)
    : flatNode(body).length + trailing;
  const implemented = clauses.some((c) => c.keyword === "implements");
  if (
    (heritage.isClass && !implemented) ||
    fits(trimBlanks(nodes.slice(0, -1)), column, width - 1 - bodyLead)
  )
    return O.none;
  // A class body with members starts on a line of its own.
  const own = heritage.isClass && body.items.length > 0;
  const rest = own ? 1 : 1 + bodyLead;
  const layoutBody = (text: string): string => {
    const col = endColumn(column, text);
    return own
      ? `${text}${newline(indent)}${layout([body], indent, indent, width, true, trailing)}`
      : `${text} ${layout([body], col + 1, indent, width, true, trailing)}`;
  };
  // Without other clauses, only the clause breaks: the type parameters stay
  // on the first line when they fit there.
  if (clauses.length === 1 && heritage.typeParameters) {
    const flatHead = fits(head, column, width);
    const start = flatHead
      ? `${flat(head)}${newline(indent + 2)}`
      : `${layout(head, column, indent, width, true, 0)} `;
    const keyword = `${start}${clauses[0]?.keyword ?? ""}`;
    const col = endColumn(column, keyword);
    const types = clauses[0]?.types ?? [];
    return O.some(
      layoutBody(
        keyword +
          (heritage.isClass
            ? layoutImplements(types, col, indent + 2, width, rest)
            : ` ${layoutTypes(types, col + 1, indent + 2, width, rest)}`),
      ),
    );
  }
  // Else the name, its type parameters and each clause are two spaces in.
  let text = layout(head, column, indent + 2, width, true, 0);
  clauses.forEach((clause, i) => {
    const last = i === clauses.length - 1;
    const col = indent + 2 + clause.keyword.length;
    text += `${newline(indent + 2)}${clause.keyword}`;
    if (clause.keyword === "implements")
      text += layoutImplements(clause.types, col, indent + 2, width, rest);
    else if (heritage.isClass)
      text += ` ${layout(clause.types[0] ?? [], col + 1, indent + 2, width, false, last ? rest : 0)}`;
    else
      text += ` ${layoutTypes(clause.types, col + 1, indent + 2, width, rest)}`;
  });
  return O.some(layoutBody(text));
};

/** Lays out a type alias, an interface or a class by the rules of its declaration. */
const layoutDeclaration = (
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  trailing: number,
): O.Option<string> =>
  pipe(
    heritageOf(nodes),
    O.flatMap((heritage) =>
      layoutHeritage(heritage, nodes, column, indent, width, trailing),
    ),
    O.alt(() =>
      pipe(
        typeAliasOf(nodes),
        O.map((alias) =>
          layoutAlias(alias, nodes, column, indent, width, trailing),
        ),
      ),
    ),
  );

/**
 * Lays out a run of nodes that starts at `column`, indenting broken groups
 * from `indent`. A `fragment` is the text before or after a broken group: it
 * is not a whole declaration or member, so it holds no union to break. Its
 * only type is the one after a leading `:` or `=>`.
 * `trailing` is the width of what follows the run on its last line, such as
 * the bracket of the group that breaks after it. Only the last line leaves
 * room for it: the lines of a group broken earlier in the run keep the whole
 * width, so a second pass lays them out the same.
 */
const layout = (
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  fragment = false,
  trailing = 0,
  forced = false,
): string => {
  if (!forced && fits(nodes, column, width - trailing)) return flat(nodes);
  // A member written over several lines breaks the union too, as in Prettier.
  // A union that hugs its object type stays on one line.
  const union = fragment ? O.none : unionStart(nodes);
  if (O.isSome(union)) {
    const head = layout(
      normalizeRun(nodes.slice(0, union.value + 1)),
      column,
      indent,
      width,
      true,
    );
    const type = nodes.slice(union.value + 1);
    // Type parameters that break can leave room for the union after them.
    if (
      head.includes("\n") &&
      !hasExpanded(type) &&
      fits(type, lastLineWidth(head), width - trailing)
    )
      return `${head} ${flat(trimBlanks(type))}`;
    const members = splitUnion(type);
    const pad = " ".repeat(indent + 2);
    return (
      head +
      members
        .map((member, k) => {
          const after = k === members.length - 1 ? trailing : 0;
          return `\n${pad}| ${layout(member, indent + 4, indent + 4, width, false, after)}`;
        })
        .join("")
    );
  }
  return pipe(
    fragment
      ? O.none
      : layoutDeclaration(nodes, column, indent, width, trailing),
    O.alt(() =>
      layoutStructure(nodes, column, indent, width, fragment, trailing),
    ),
    O.getOrElse(() => layoutGroups(nodes, column, indent, width, trailing)),
  );
};

/** Lays out a run by breaking the group that `pickGroup` picks, and what is around it. */
const layoutGroups = (
  nodes: ReadonlyArray<Node>,
  column: number,
  indent: number,
  width: number,
  trailing: number,
): string =>
  pipe(
    pickGroup(nodes, column, width, trailing),
    O.match(
      () => flat(nodes),
      (i) => {
        const group = nodes[i] as GroupNode;
        const prefix = layout(
          nodes.slice(0, i),
          column,
          indent,
          width,
          true,
          leadWidth(group),
        );
        // When the text before the group broke, Prettier lays out the group
        // again from where that text ends, so it can stay flat. Parameters
        // that share their group with the type parameters before them break
        // with them.
        if (prefix.includes("\n") && !group.sharesTypeParameters)
          return (
            prefix +
            layout(
              nodes.slice(i),
              lastLineWidth(prefix),
              indent,
              width,
              true,
              trailing,
            )
          );
        const head = prefix + group.open;
        const startColumn = prefix.includes("\n")
          ? lastLineWidth(head)
          : column + head.length;
        const rest = trailingWidth(nodes.slice(i + 1), trailing);
        // Parameters grouped apart stay on one line when they fit there.
        const broken =
          group.apart &&
          !isExpanded(group) &&
          fits([group], startColumn - group.open.length, width - rest)
            ? flatNode(group).slice(group.open.length)
            : breakGroup(
                group,
                indent,
                width,
                rest,
                // In a function type, a hugged parameter breaks with the
                // type parameters before it.
                prefix.includes("\n") && group.sharesTypeParameters,
              )(startColumn);
        // A hugged group can stay on the line it started on.
        const endColumn = broken.includes("\n")
          ? lastLineWidth(broken)
          : startColumn + broken.length;
        const suffix = layout(
          nodes.slice(i + 1),
          endColumn,
          indent,
          width,
          true,
          trailing,
        );
        return head + broken + suffix;
      },
    ),
  );

/**
 * How much of what follows a group must stay on its closing line: the text up
 * to the next bracket that can break, where the line could break again, or
 * else to the end of the run and what follows it there.
 */
const trailingWidth = (rest: ReadonlyArray<Node>, trailing = 0): number =>
  // Brackets that cannot break stay on the line whole.
  leadWidthOf(leadSpan(rest), trailing);

/**
 * How much of a group stays on the line where it starts: its opening bracket,
 * and for a bracket that never breaks, its item up to where that can break.
 * `(o: {` stays whole.
 */
const leadWidth = (group: GroupNode): number =>
  group.open.length +
  (group.shape === "break" ? 0 : leadOf(soleItem(group.items) ?? []).width);

/** A rest element of a pattern: `...rest` takes no comma after it. */
const isRest = (item: Item): boolean => isText("...")(item.nodes[0]);

/**
 * Lays out an item on a line of its own. A union in a type argument list that
 * does not fit, or in parentheses, puts each member on a line of its own,
 * after a `|`.
 */
const layoutItem = (
  item: ReadonlyArray<Node>,
  inner: number,
  width: number,
  trailing: number,
  group: GroupNode,
): string => {
  if (
    !group.unionLines ||
    !isUnion(item) ||
    isHuggedUnion(item) ||
    (group.open !== "(" && fits(item, inner, width - trailing))
  )
    return layout(item, inner, inner, width, false, trailing);
  const members = splitUnion(item);
  return members
    .map((member, k) => {
      const after = k === members.length - 1 ? trailing : 0;
      const text = layout(member, inner + 2, inner + 2, width, false, after);
      return `${k === 0 ? "" : `\n${" ".repeat(inner)}`}| ${text}`;
    })
    .join("");
};

/** Prints a group's content, one item per line, and its closing bracket. */
const breakGroup =
  (
    group: GroupNode,
    indent: number,
    width: number,
    trailing = 0,
    forced = false,
  ) =>
  (column: number): string => {
    const items = group.items;
    if (items.length === 0) return group.close;
    const sole = soleItem(items);
    if (group.shape !== "break" && sole !== undefined)
      // The item starts on the line of the bracket, and breaks there.
      return (
        layout(
          sole,
          column,
          indent,
          width,
          false,
          group.close.length + trailing,
          forced,
        ) + group.close
      );
    const inner = indent + 2;
    const pad = " ".repeat(inner);
    const lines = items.map((item, k) => {
      // An object type or a body of members drops its separators. A hole at
      // the end of an array pattern keeps its comma, and a list that takes a
      // trailing comma has one after its last item.
      const last = k === items.length - 1;
      const comma =
        (group.open !== "{" || group.commas) &&
        (!last ||
          isHole(group, item) ||
          (group.trailingComma && !(group.pattern && isRest(item))))
          ? ","
          : "";
      return (
        pad + layoutItem(item.nodes, inner, width, comma.length, group) + comma
      );
    });
    return `\n${lines.join("\n")}\n${" ".repeat(indent)}${group.close}`;
  };

// -------------------------------------------------------------------------------------
// formatter
// -------------------------------------------------------------------------------------

/**
 * Formats a signature for display.
 *
 * @category formatters
 * @since 0.1.0
 */
export const formatSignature = (
  options: FormatOptions = defaultFormatOptions,
): ((signature: string) => string) => {
  const cache = cacheFor(options);
  return (signature) => {
    const cached = cache.get(signature);
    if (cached !== undefined) return cached;
    const formatted = format(options, signature);
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(signature, formatted);
    return formatted;
  };
};

const format = (options: FormatOptions, signature: string): string => {
  // CRLF and CR line ends become LF. In a string or template literal, the
  // value stays the same.
  const tokens = printTokens(
    pipe(tokenize(signature.replace(/\r\n?/g, "\n").trim()), I.toArray),
    options,
  );
  const keepLayout = () => trimLineEnds(dropSemicolons(tokens));
  if (tokens.some((t) => t.kind === "comment")) return keepLayout();
  return pipe(
    parseNodes(tokens),
    O.match(keepLayout, (nodes) =>
      trimText(layout(normalize(nodes), 0, 0, options.printWidth)),
    ),
  );
};

/**
 * Formatted signatures, by options and then by text: Markdown and HTML format
 * the same signatures, and formatting is a pure function of the two. Both
 * levels are bounded, so a long-lived process keeps at most a few megabytes.
 */
const caches = new Map<string, Map<string, string>>();
const MAX_CACHED = 20_000;
const MAX_OPTIONS = 8;

const cacheFor = (options: FormatOptions): Map<string, string> => {
  const key = `${options.printWidth}:${options.singleQuote}`;
  const existing = caches.get(key);
  if (existing !== undefined) return existing;
  if (caches.size >= MAX_OPTIONS) caches.clear();
  const cache = new Map<string, string>();
  caches.set(key, cache);
  return cache;
};
