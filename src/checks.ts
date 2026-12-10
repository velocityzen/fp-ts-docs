/**
 * Documentation rules. Each rule looks at one documented item and returns
 * the problems it finds, with docs-ts's messages; every problem of every
 * module is reported at once. A new rule is one more function in `rules`.
 *
 * @since 0.1.0
 */
import * as E from "fp-ts/lib/Either.js";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import * as RNEA from "fp-ts/lib/ReadonlyNonEmptyArray.js";
import { pipe } from "fp-ts/lib/function.js";
import { getTag } from "./comment.ts";
import type { Config } from "./config.ts";
import * as M from "./model.ts";

/**
 * What a rule sees: the item, the module it belongs to, and how the item is
 * named in messages.
 *
 * @category model
 * @since 0.1.0
 */
export interface Subject {
  readonly module: M.Module;
  readonly documentable: M.Documentable;
  /** `name`, or `Class.member` for class members. */
  readonly name: string;
  readonly kind: "module" | "declaration" | "member" | "export";
}

/**
 * A documentation rule: given the configuration, the problems it finds in one
 * item, as messages. An empty array means the item passes.
 *
 * @category model
 * @since 0.1.0
 */
export type Rule = (
  config: Config,
) => (subject: Subject) => ReadonlyArray<string>;

const where = (s: Subject): string =>
  s.kind === "module" ? s.module.file : `${s.module.file}#${s.name}`;

const undocumented = (s: Subject): boolean =>
  O.isNone(s.documentable.comment) &&
  (s.kind === "module" || s.kind === "export");

/**
 * A module needs a doc comment when versions or descriptions are enforced.
 *
 * @category rules
 * @since 0.1.0
 */
export const moduleDocumentation: Rule = (config) => (s) =>
  s.kind === "module" &&
  O.isNone(s.documentable.comment) &&
  (config.enforceVersion || config.enforceDescriptions)
    ? [`Missing documentation in ${s.module.file} module`]
    : [];

/**
 * A re-export needs a doc comment.
 *
 * @category rules
 * @since 0.1.0
 */
export const exportDocumentation: Rule = () => (s) =>
  s.kind === "export" && O.isNone(s.documentable.comment)
    ? [`Missing ${s.documentable.name} documentation in ${s.module.file}`]
    : [];

/**
 * Every declaration needs a `@since` tag when `enforceVersion` is on. A module
 * or re-export without a doc comment is left to `moduleDocumentation` and
 * `exportDocumentation`.
 *
 * @category rules
 * @since 0.1.0
 */
export const since: Rule = (config) => (s) =>
  config.enforceVersion && !undocumented(s) && O.isNone(s.documentable.since)
    ? [`Missing @since tag in ${where(s)} documentation`]
    : [];

/**
 * `@category` must have a value.
 *
 * @category rules
 * @since 0.1.0
 */
export const category: Rule = () => (s) =>
  pipe(s.documentable.comment, O.chain(getTag("category")), O.exists(O.isNone))
    ? [`Missing @category value in ${where(s)} documentation`]
    : [];

/**
 * Every declaration needs a description when `enforceDescriptions` is on. A
 * module or re-export without a doc comment is left to `moduleDocumentation`
 * and `exportDocumentation`.
 *
 * @category rules
 * @since 0.1.0
 */
export const description: Rule = (config) => (s) =>
  config.enforceDescriptions &&
  !undocumented(s) &&
  O.isNone(s.documentable.description)
    ? [`Missing description in ${where(s)} documentation`]
    : [];

/**
 * Modules are not required to have examples, as in docs-ts.
 *
 * @category rules
 * @since 0.1.0
 */
export const examples: Rule = (config) => (s) =>
  config.enforceExamples &&
  s.kind !== "module" &&
  !undocumented(s) &&
  s.documentable.examples.length === 0
    ? [`Missing examples in ${where(s)} documentation`]
    : [];

/**
 * The rules docs-ts applied, in its order.
 *
 * @category rules
 * @since 0.1.0
 */
export const rules: ReadonlyArray<Rule> = [
  moduleDocumentation,
  exportDocumentation,
  since,
  category,
  description,
  examples,
];

/**
 * Every documented item of a module, the module first.
 *
 * @category utils
 * @since 0.1.0
 */
export const subjects = (module: M.Module): ReadonlyArray<Subject> => [
  { module, documentable: module, name: module.name, kind: "module" },
  ...pipe(
    M.printables(module),
    RA.flatMap((p): ReadonlyArray<Subject> => [
      {
        module,
        documentable: p,
        name: p.name,
        kind: p._tag === "Export" ? "export" : "declaration",
      },
      ...(p._tag === "Class"
        ? [...p.staticMethods, ...p.methods, ...p.properties].map(
            (member): Subject => ({
              module,
              documentable: member,
              name: `${p.name}.${member.name}`,
              kind: "member",
            }),
          )
        : []),
    ]),
  ),
];

/**
 * Applies the rules to every module.
 *
 * @category checks
 * @since 0.1.0
 */
export const check =
  (config: Config, ruleset: ReadonlyArray<Rule> = rules) =>
  (
    modules: ReadonlyArray<M.Module>,
  ): E.Either<RNEA.ReadonlyNonEmptyArray<string>, ReadonlyArray<M.Module>> => {
    const applied = ruleset.map((rule) => rule(config));
    return pipe(
      modules,
      RA.flatMap(subjects),
      RA.flatMap((subject) =>
        pipe(
          applied,
          RA.flatMap((rule) => rule(subject)),
        ),
      ),
      RNEA.fromReadonlyArray,
      O.match(
        () => E.right(modules),
        (errors) => E.left(errors),
      ),
    );
  };
