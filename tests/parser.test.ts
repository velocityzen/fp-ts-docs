import * as O from "fp-ts/lib/Option.js";
import { describe, expect, test } from "vitest";
import { moduleNamed, parseFixture } from "./support.ts";

const modules = parseFixture("sample", ["src/internal.ts"]);
const maybe = moduleNamed(modules, "Maybe");
const byName = <A extends { readonly name: string }>(
  items: ReadonlyArray<A>,
  name: string,
): A => {
  const item = items.find((i) => i.name === name);
  if (item === undefined) throw new Error(`no ${name}`);
  return item;
};

describe("modules", () => {
  test("are sorted by path, with paths relative to srcDir", () => {
    expect(modules.map((m) => m.path)).toEqual([
      ["index.ts"],
      ["math.ts"],
      ["Maybe.ts"],
    ]);
    expect(maybe.file).toBe("src/Maybe.ts");
  });

  test("take their documentation from the first statement's first comment", () => {
    expect(maybe.description).toEqual(
      O.some("An optional value: `Some` holds one, `None` does not."),
    );
    expect(maybe.since).toEqual(O.some("1.0.0"));
    expect(maybe.examples).toHaveLength(1);
  });
});

describe("declarations", () => {
  test("interfaces and type aliases keep their source text", () => {
    expect(byName(maybe.interfaces, "Some").signature).toBe(
      'export interface Some<A> {\n  readonly _tag: "Some";\n  readonly value: A;\n}',
    );
    expect(byName(maybe.typeAliases, "Maybe").signature).toBe(
      "export type Maybe<A> = None | Some<A>;",
    );
  });

  test("arrow function constants are functions, typed by the checker", () => {
    const map = byName(maybe.functions, "map");
    expect(map.signatures).toEqual([
      "export declare const map: <A, B>(f: (a: A) => B) => (fa: Maybe<A>) => Maybe<B>",
    ]);
    expect(map.category).toEqual(O.some("mapping"));
    expect(map.location).toEqual(O.some({ file: "src/Maybe.ts", line: 66 }));
  });

  test("an unannotated function gets its inferred return type", () => {
    expect(byName(maybe.functions, "doubled").signatures).toEqual([
      "export declare function doubled(fa: Maybe<number>): Maybe<number>",
    ]);
  });

  test("overloads are listed, the implementation is not", () => {
    expect(byName(maybe.functions, "getOrElse").signatures).toEqual([
      "export declare function getOrElse<A>(onNone: () => A): (fa: Maybe<A>) => A;",
      "export declare function getOrElse<A>(fa: Maybe<A>, onNone: () => A): A;",
    ]);
  });

  test("other constants, deprecated ones flagged", () => {
    expect(byName(maybe.constants, "none").signature).toBe(
      "export declare const none: Maybe<never>",
    );
    expect(byName(maybe.constants, "fold").deprecated).toBe(true);
  });

  test("deprecated ones keep what their tag says", () => {
    const [deprecations] = parseFixture("deprecations");
    if (deprecations === undefined) throw new Error("no module");
    expect(byName(deprecations.constants, "toArrayLimited")).toMatchObject({
      deprecated: true,
      deprecation: O.some(
        "Use [`toArrayPar`](#toarraypar). Kept as an alias, to be removed in 2.0.0.",
      ),
    });
    expect(byName(deprecations.constants, "toList")).toMatchObject({
      deprecated: true,
      deprecation: O.none,
    });
    expect(byName(deprecations.functions, "toArrayPar").deprecation).toEqual(
      O.none,
    );
    expect(
      byName(byName(deprecations.classes, "Fold").methods, "all").deprecation,
    ).toEqual(O.some("Read `values` instead.\n\nIt goes in 2.0.0."));
  });

  test("classes: constructor, static methods, methods and public properties", () => {
    const box = byName(maybe.classes, "Box");
    expect(box.signature).toBe(
      "export declare class Box<A> { constructor(readonly value: Maybe<A>) }",
    );
    expect(box.staticMethods.map((m) => m.signatures)).toEqual([
      ["static of<A>(a: A): Box<A>"],
    ]);
    expect(box.methods.map((m) => m.signatures)).toEqual([
      ["isSome(): boolean"],
    ]);
    expect(box.properties.map((p) => p.signature)).toEqual([
      'readonly kind: "Box"',
    ]);
  });
});

describe("namespaces", () => {
  test("record the names a module imports other source modules under, and not packages", () => {
    const things = moduleNamed(parseFixture("namespaces"), "things");
    expect(things.namespaces).toEqual([
      { name: "S", target: ["shapes.ts"] },
      { name: "Shapes", target: ["shapes.ts"] },
    ]);
  });

  test("a module that imports none has none", () => {
    expect(maybe.namespaces).toEqual([]);
  });
});

describe("exports", () => {
  const index = moduleNamed(modules, "index");

  test("documented namespace re-exports point at their module", () => {
    const namespace = byName(index.exports, "Maybe");
    expect(namespace.signature).toBe('export * as Maybe from "./Maybe.js";');
    expect(namespace.target).toEqual(O.some(["Maybe.ts"]));
  });

  test("re-exported values are typed, with the specifier's own documentation", () => {
    const add = byName(index.exports, "add");
    expect(add.signature).toBe(
      "export declare const add: (a: number, b: number) => number",
    );
    expect(add.category).toEqual(O.some("math"));
  });
});
