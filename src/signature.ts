/**
 * Lays out declaration signatures as the Prettier pass of docs-ts did. The
 * formatter drops the semicolons that end statements, and it prefers single
 * quotes for string literals. It lays out `( )`, `< >` and `[ ]` again to fit
 * the print width. A `{ }` body stays expanded when the author wrote it
 * expanded. A destructuring pattern, an object literal or an enum body keeps
 * its commas when it breaks. When a signature has comments, the formatter
 * keeps the layout of the author. The output has LF line ends and no blanks at
 * the end of a line.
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

const requoteTokens = (
  tokens: ReadonlyArray<Token>,
  options: FormatOptions,
): ReadonlyArray<Token> =>
  tokens.map((t) =>
    t.kind === "string"
      ? { ...t, text: requote(t.text, options.singleQuote) }
      : t,
  );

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

/** Removes the blanks of the tokenizer at the end of each line. */
const trimLineEnds = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.replace(/[ \t\v\f\u00a0\ufeff]+$/, ""))
    .join("\n");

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
  /**
   * A `{ }` that keeps the commas between its items when it breaks: a
   * destructuring pattern, an object literal or an enum body. An object type
   * or a body of members loses its separators.
   */
  readonly commas: boolean;
}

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

const parseNodes = (
  tokens: ReadonlyArray<Token>,
): O.Option<ReadonlyArray<Node>> => {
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
    let first = true;
    for (let t = tokens[index]; t !== undefined; t = tokens[index]) {
      index += 1;
      if (first && !isBlankToken(t)) first = false;
      if (first && t.kind === "newline" && open === "{") expanded = true;
      if (isClose(t)) {
        if (t.text !== closing[open]) return O.none;
        items.push({ nodes: current, separator: O.none });
        return O.some({
          _tag: "Group",
          open,
          close: t.text,
          items,
          expanded,
          commas: false,
        });
      }
      if (isSeparator(t)) {
        items.push({ nodes: current, separator: O.some(t.text) });
        current = [];
      } else if (isOpen(t)) {
        const group = parseGroup(t.text, depth + 1);
        if (O.isNone(group)) return O.none;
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
  const run = normalizeRun(nodes);
  return markRun(
    isTopLevelSemicolon(run[run.length - 1])
      ? normalizeRun(run.slice(0, -1))
      : run,
    () => false,
  );
};

// -------------------------------------------------------------------------------------
// lists: `{ }` that keep their commas
// -------------------------------------------------------------------------------------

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
    (k) => (pattern && k === head) || (equals >= 0 && k > equals),
  );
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
  commas: boolean,
  mark: (nodes: ReadonlyArray<Node>) => ReadonlyArray<Node>,
): GroupNode => ({
  ...group,
  commas,
  items: group.items.map((item) => ({ ...item, nodes: mark(item.nodes) })),
});

/**
 * Marks the `{ }` of a run that keep their commas. `value` tells which nodes
 * are a pattern or an expression, not a type. In these, every `{ }` is a
 * pattern or an object literal, and only type arguments hold types again.
 */
const markRun = (
  run: ReadonlyArray<Node>,
  value: (k: number) => boolean,
): ReadonlyArray<Node> =>
  run.map((node, k) => {
    if (node._tag === "Text") return node;
    if (value(k))
      return markItems(node, node.open === "{", (nodes) =>
        markRun(nodes, () => node.open !== "<"),
      );
    if (node.open === "(") {
      const parameters = holdsParameters(run, k, node);
      return markItems(node, false, (nodes) =>
        markParameter(nodes, parameters),
      );
    }
    const members = node.open === "{" && isEnumBody(run, k);
    return markItems(node, members, (nodes) => markRun(nodes, () => members));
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
 * parameter and argument lists (`<...>`) break only when nothing else can.
 */
const pickGroup = (nodes: ReadonlyArray<Node>): O.Option<number> => {
  const candidates = pipe(
    nodes,
    RA.filterMapWithIndex((i, node) =>
      node._tag === "Group" && node.items.length > 0
        ? O.some({ i, node })
        : O.none,
    ),
  );
  const first = (p: (node: GroupNode) => boolean) =>
    pipe(
      candidates,
      RA.findFirst(({ node }) => p(node)),
      O.map(({ i }) => i),
    );
  return pipe(
    first((node) => hasExpanded([node])),
    O.alt(() => first((node) => node.open !== "<")),
    O.alt(() => first(() => true)),
  );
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
    O.filter((i) => isUnion(nodes.slice(i + 1))),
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

/**
 * Lays out a run of nodes that starts at `column`, indenting broken groups
 * from `indent`. A `fragment` is the text before or after a broken group: it
 * is not a whole declaration or member, so it holds no union to break.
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
): string => {
  if (fits(nodes, column, width - trailing)) return flat(nodes);
  // A member written over several lines breaks the union too, as in Prettier.
  const union = fragment ? O.none : unionStart(nodes);
  if (O.isSome(union)) {
    const head = layout(
      normalizeRun(nodes.slice(0, union.value + 1)),
      column,
      indent,
      width,
      true,
    );
    const members = splitUnion(nodes.slice(union.value + 1));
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
    pickGroup(nodes),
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
          group.open.length,
        );
        const head = prefix + group.open;
        const startColumn = prefix.includes("\n")
          ? lastLineWidth(head)
          : column + head.length;
        const broken = breakGroup(
          group,
          indent,
          width,
          trailingWidth(nodes.slice(i + 1), trailing),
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
};

/**
 * How much of what follows a group must stay on its closing line: the text up
 * to the next bracket, where the line could break again, or else to the end
 * of the run and what follows it there.
 */
const trailingWidth = (rest: ReadonlyArray<Node>, trailing = 0): number => {
  let total = 0;
  for (const node of rest) {
    if (node._tag === "Group") return total + node.open.length;
    total += node.token.text.length;
  }
  return total + trailing;
};

/** Prints a group's content, one item per line, and its closing bracket. */
const breakGroup =
  (group: GroupNode, indent: number, width: number, trailing = 0) =>
  (column: number): string => {
    const items = group.items;
    const only = items.length === 1 ? items[0] : undefined;
    const sole = only?.nodes.length === 1 ? only.nodes[0] : undefined;
    if (items.length === 0) return group.close;
    if (
      sole?._tag === "Group" &&
      (sole.open === "{" || sole.open === "[") &&
      sole.items.length > 0 &&
      !group.expanded
    ) {
      // Prettier hugs a lone object or tuple: `Readonly<{` ... `}>`.
      const text = fits([sole], column, width - group.close.length - trailing)
        ? flatNode(sole)
        : sole.open +
          breakGroup(
            sole,
            indent,
            width,
            group.close.length + trailing,
          )(column + 1);
      return text + group.close;
    }
    const inner = indent + 2;
    const pad = " ".repeat(inner);
    const lines = items.map((item, k) => {
      // An object type or a body of members drops its separators. A hole at
      // the end of an array pattern keeps its comma.
      const comma =
        (group.open !== "{" || group.commas) &&
        (k < items.length - 1 || isHole(group, item))
          ? ","
          : "";
      return (
        pad +
        layout(item.nodes, inner, inner, width, false, comma.length) +
        comma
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
  const tokens = requoteTokens(
    pipe(tokenize(signature.replace(/\r\n?/g, "\n").trim()), I.toArray),
    options,
  );
  const keepLayout = () =>
    trimLineEnds(
      dropSemicolons(tokens)
        .map((t) => t.text)
        .join(""),
    );
  if (tokens.some((t) => t.kind === "comment")) return keepLayout();
  return pipe(
    parseNodes(tokens),
    O.match(keepLayout, (nodes) =>
      trimLineEnds(layout(normalize(nodes), 0, 0, options.printWidth)),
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
