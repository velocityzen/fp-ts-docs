/**
 * Generators of documentation models: modules whose paths differ only in case
 * or in extension, and declarations and class members whose names clash.
 */
import type * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as O from "fp-ts/lib/Option.js";
import * as M from "../../src/model.ts";
import { chance, count, pick } from "./support.ts";

/** Names that real modules share, and names that are keys of every object. */
const NAMES = ["URI", "map", "constructor", "__proto__"];

/** An identifier from few letters, so that two declarations often share it. */
const identifier = (tc: hegel.TestCase): string =>
  tc.draw(gs.text({ alphabet: "aAbB_$", minSize: 1, maxSize: 3 }));

/**
 * A relative path of a TypeScript file. Its segments come from few letters in
 * both cases, so that two paths often differ only in case.
 */
const path = (tc: hegel.TestCase): ReadonlyArray<string> => [
  ...Array.from({ length: count(tc, 0, 2) }, () =>
    tc.draw(gs.text({ alphabet: "aAbB.-", minSize: 1, maxSize: 3 })),
  ),
  identifier(tc) +
    pick(tc, [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".d.mts", ".d.cts"]),
];

/**
 * Modules with distinct paths. Each example's code is unique in the run, so a
 * test can find every example again.
 */
export const modules = (tc: hegel.TestCase): ReadonlyArray<M.Module> => {
  let next = 0;
  const examples = () =>
    Array.from({ length: count(tc, 0, 2) }, () => {
      next += 1;
      return `example ${String(next)}`;
    });
  const doc = (name: string) =>
    M.Documentable(
      name,
      chance(tc) ? O.some(`About ${name}.`) : O.none,
      chance(tc) ? O.some("1.0.0") : O.none,
      chance(tc),
      examples(),
      chance(tc) ? O.some("utils") : O.none,
    );
  const named = () => doc(chance(tc) ? pick(tc, NAMES) : identifier(tc));
  const members = () =>
    Array.from({ length: count(tc, 0, 2) }, () =>
      M.Method(named(), ["(): void"]),
    );
  const module = (path: ReadonlyArray<string>): M.Module => {
    const declarations = Array.from({ length: count(tc, 0, 5) }, () => {
      switch (count(tc, 0, 5)) {
        case 0:
          return M.Constant(named(), "export declare const x: number");
        case 1:
          return M.TypeAlias(named(), "export type X = number");
        case 2:
          return M.Interface(named(), "export interface X {}");
        case 3:
          return M.Function(named(), ["export declare function f(): void"]);
        case 4:
          return M.Export(
            named(),
            "export declare const x: number",
            chance(tc) ? O.some(["Other.ts"]) : O.none,
          );
        default:
          return M.Class(
            named(),
            "export declare class C",
            members(),
            members(),
            Array.from({ length: count(tc, 0, 2) }, () =>
              M.Property(named(), "readonly p: number"),
            ),
          );
      }
    });
    const of = <T extends M.Printable["_tag"]>(tag: T) =>
      declarations.filter(
        (d): d is Extract<M.Printable, { readonly _tag: T }> => d._tag === tag,
      );
    return M.Module(
      doc(path[path.length - 1] ?? ""),
      path,
      `src/${path.join("/")}`,
      of("Class"),
      of("Interface"),
      of("Function"),
      of("TypeAlias"),
      of("Constant"),
      of("Export"),
    );
  };
  // Some paths are an earlier path with the case of each letter drawn again.
  const drawn: Array<ReadonlyArray<string>> = [];
  for (let i = count(tc, 0, 6); i > 0; i--) {
    const earlier = drawn.length > 0 && chance(tc) ? pick(tc, drawn) : null;
    drawn.push(
      earlier === null
        ? path(tc)
        : earlier.map((segment) =>
            segment.replace(/[a-z]/gi, (c) =>
              chance(tc) ? c.toUpperCase() : c.toLowerCase(),
            ),
          ),
    );
  }
  const paths = new Map(drawn.map((p) => [p.join("/"), p] as const));
  return [...paths.values()].map(module);
};
