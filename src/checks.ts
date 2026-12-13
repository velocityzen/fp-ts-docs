/**
 * The documentation rules. Each rule looks at one documented item and returns
 * the problems that it finds, with the same messages as docs-ts. The check
 * reports all problems of all modules together. A new rule is one more
 * function in `rules`.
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
 * What a rule sees: the item, the module that contains it, and the name of the
 * item in messages.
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
 * A documentation rule. It takes the configuration and one item, and returns
 * the problems that it finds in the item, as messages. An empty array means
 * that the item passes.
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
 * A module needs a doc comment when the configuration enforces versions or
 * descriptions.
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
 * When `enforceVersion` is on, every declaration needs a `@since` tag. This
 * rule skips a module or a re-export that has no doc comment.
 * `moduleDocumentation` and `exportDocumentation` handle those.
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
 * When `enforceDescriptions` is on, every declaration needs a description. This
 * rule skips a module or a re-export that has no doc comment.
 * `moduleDocumentation` and `exportDocumentation` handle those.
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
 * When `enforceExamples` is `true`, each documented declaration must have an
 * example. Modules do not need examples, as in docs-ts.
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
 * The rules that docs-ts applied, in the same order.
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
 * Every documented item of a module, with the module first.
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
