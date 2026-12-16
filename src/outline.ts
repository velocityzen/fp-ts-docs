/**
 * How a module page is organized, shared by every renderer: categories and
 * their items in docs-ts's order, and the headings docs-ts gave them.
 *
 * @since 0.1.0
 */
import * as O from "fp-ts/lib/Option.js";
import * as Ord from "fp-ts/lib/Ord.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import * as RNEA from "fp-ts/lib/ReadonlyNonEmptyArray.js";
import { pipe } from "fp-ts/lib/function.js";
import * as S from "fp-ts/lib/string.js";
import * as M from "./model.ts";

/**
 * @category constants
 * @since 0.1.0
 */
export const DEFAULT_CATEGORY = "utils";

/**
 * @category model
 * @since 0.1.0
 */
export interface Category {
  readonly name: string;
  readonly items: RNEA.ReadonlyNonEmptyArray<M.Printable>;
}

/**
 * The kind docs-ts wrote after a name: `URI (type alias)`.
 *
 * @category utils
 * @since 0.1.0
 */
export const kindSuffix = (p: M.Printable): O.Option<string> => {
  switch (p._tag) {
    case "Class":
      return O.some("(class)");
    case "Interface":
      return O.some("(interface)");
    case "TypeAlias":
      return O.some("(type alias)");
    default:
      return O.none;
  }
};

/**
 * A heading as docs-ts printed it: struck through when deprecated, with
 * `hasOwnProperty` renamed so Jekyll does not choke on it.
 *
 * @category utils
 * @since 0.1.0
 */
export const headingText = (
  name: string,
  deprecated: boolean,
  suffix: O.Option<string> = O.none,
): string => {
  const title = name.trim() === "hasOwnProperty" ? `${name} (function)` : name;
  const shown = deprecated ? `~~${title}~~` : title;
  return pipe(
    suffix,
    O.match(
      () => shown,
      (s) => `${shown} ${s}`,
    ),
  );
};

/**
 * @category utils
 * @since 0.1.0
 */
export const printableHeading = (p: M.Printable): string =>
  headingText(p.name, p.deprecated, kindSuffix(p));

// docs-ts sorted the printed sections, which start with the heading line.
const ordPrintable: Ord.Ord<M.Printable> = pipe(
  S.Ord,
  Ord.contramap((p: M.Printable) => `${printableHeading(p)}\n`),
);

/**
 * The module's items grouped by `@category` (default `utils`), categories by
 * name, items in docs-ts's order.
 *
 * @category utils
 * @since 0.1.0
 */
export const categories = (module: M.Module): ReadonlyArray<Category> => {
  // A Map, not a record: in an object, a category named `__proto__` would set
  // the prototype, and its items would disappear.
  const groups = new Map<string, RNEA.ReadonlyNonEmptyArray<M.Printable>>();
  for (const p of M.printables(module)) {
    const name = pipe(
      p.category,
      O.getOrElse(() => DEFAULT_CATEGORY),
    );
    const group = groups.get(name);
    groups.set(name, group === undefined ? [p] : pipe(group, RA.append(p)));
  }
  return pipe(
    Array.from(groups, ([name, items]) => ({
      name,
      items: pipe(items, RNEA.sort(ordPrintable)),
    })),
    RA.sort(ordCategory),
  );
};

const ordCategory: Ord.Ord<Category> = pipe(
  S.Ord,
  Ord.contramap((c: Category) => c.name),
);

/**
 * Class members in docs-ts's order, with the kind it printed after them.
 *
 * @category utils
 * @since 0.1.0
 */
export const classMembers = (
  c: M.Class,
): ReadonlyArray<{
  readonly kind: "static method" | "method" | "property";
  readonly member: M.Method | M.Property;
}> => [
  ...c.staticMethods.map((member) => ({
    kind: "static method" as const,
    member,
  })),
  ...c.methods.map((member) => ({ kind: "method" as const, member })),
  ...c.properties.map((member) => ({ kind: "property" as const, member })),
];

/**
 * @category utils
 * @since 0.1.0
 */
export const signaturesOf = (
  d: M.Printable | M.Method | M.Property,
): ReadonlyArray<string> => ("signatures" in d ? d.signatures : [d.signature]);

/**
 * The modules in navigation order with their 1-based `nav_order`.
 *
 * @category utils
 * @since 0.1.0
 */
export const navigation = (
  modules: ReadonlyArray<M.Module>,
): ReadonlyArray<{ module: M.Module; order: number }> =>
  pipe(
    modules,
    RA.sort(M.ordModule),
    RA.mapWithIndex((i, module) => ({ module, order: i + 1 })),
  );
