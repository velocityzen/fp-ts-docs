/**
 * Synthetic libraries for benchmarks and profiling: fp-ts-style modules of any
 * size, with every kind of declaration docs-ts reads, cross-module types and,
 * optionally, examples that pass.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as NodePath from "node:path";

export interface LibraryOptions {
  /** How many modules, besides `index.ts`. */
  readonly modules: number;
  /** Declarations in each module. */
  readonly declarations: number;
  /** The share of declarations with an `@example`, from 0 to 1. */
  readonly examples: number;
}

const NAME = "synthetic";

const doc = (lines: ReadonlyArray<string>): string =>
  `/**\n${lines.map((l) => (l === "" ? " *" : ` * ${l}`)).join("\n")}\n */`;

const description = (i: number, j: number): ReadonlyArray<string> => [
  `Declaration ${j} of module ${i}: maps a \`Box\` with **care**, see [the guide](https://example.com/${i}/${j}).`,
  "",
  "- keeps the structure",
  "- is _lazy_ where it can be",
];

const example = (
  i: number,
  j: number,
  code: ReadonlyArray<string>,
): ReadonlyArray<string> => [
  "@example",
  `import * as M from '${NAME}/Module${i}'`,
  "",
  ...code,
  "",
  `// example ${j}`,
];

/** Declaration `j` of module `i`, with its documentation. */
const declaration = (i: number, j: number, withExample: boolean): string => {
  const category =
    ["model", "constructors", "mapping", "utils", "instances"][j % 5] ??
    "utils";
  const tags = (code: ReadonlyArray<string>) => [
    ...description(i, j),
    "",
    ...(withExample ? [...example(i, j, code), ""] : []),
    `@category ${category}`,
    "@since 1.0.0",
  ];
  switch (j % 7) {
    case 0:
      return `${doc(tags([`assert.strictEqual(M.box${j}(1).value, 1)`]))}
export interface Box${j}<A> {
  readonly _tag: 'Box'
  readonly value: A
  readonly previous: ${i > 0 ? `Previous.Box0<A>` : "undefined"}
}

${doc(tags([`assert.strictEqual(M.box${j}(1)._tag, 'Box')`]))}
export const box${j} = <A>(value: A): Box${j}<A> => ({ _tag: 'Box', value, previous: undefined as any })`;
    case 1:
      return `${doc(tags([`const r: M.Result${j}<string, number> = { _tag: 'Right', right: 1 }`, "assert.ok(r)"]))}
export type Result${j}<E, A> = { readonly _tag: 'Left'; readonly left: E } | { readonly _tag: 'Right'; readonly right: A } | { readonly _tag: 'Both'; readonly left: E; readonly right: A }`;
    case 2:
      return `${doc(tags([`assert.deepStrictEqual(M.map${j}((n: number) => n + 1)([1, 2]), [2, 3])`]))}
export const map${j} = <A, B>(f: (a: A) => B) => (fa: ReadonlyArray<A>): ReadonlyArray<B> => fa.map(f)`;
    case 3:
      return `${doc(tags([`assert.deepStrictEqual(M.zip${j}([1], ['a']), [[1, 'a']])`]))}
export const zip${j} = <A, B>(as: ReadonlyArray<A>, bs: ReadonlyArray<B>) => as.map((a, k) => [a, bs[k]] as const)`;
    case 4:
      return `${doc(tags([`assert.strictEqual(M.fold${j}(1, (n: number) => n * 2), 2)`]))}
export function fold${j}<A, B>(f: (a: A) => B): (a: A) => B
export function fold${j}<A, B>(a: A, f: (a: A) => B): B
export function fold${j}(...args: Array<any>): any {
  return args.length === 1 ? (a: unknown) => args[0](a) : args[1](args[0])
}`;
    case 5:
      return `${doc(tags([`assert.strictEqual(M.Store${j}.of(1).get(), 1)`]))}
export class Store${j}<A> {
  ${doc(["Makes a store.", "", "@since 1.0.0"])}
  static of<A>(a: A): Store${j}<A> {
    return new Store${j}(a)
  }
  ${doc(["The kind.", "", "@since 1.0.0"])}
  readonly kind = 'Store'
  private secret = ${j}
  constructor(readonly value: A) {}
  ${doc(["Reads the value.", "", "@since 1.0.0"])}
  get(): A {
    return this.value
  }
}`;
    default:
      return `${doc(tags([`assert.strictEqual(M.limit${j}, ${j})`]))}
export const limit${j}: ${j} = ${j}`;
  }
};

const moduleSource = (i: number, options: LibraryOptions): string => {
  const imports =
    i > 0 ? `import type * as Previous from './Module${i - 1}.js'\n\n` : "";
  const header = doc([
    `Module ${i} of the synthetic library.`,
    "",
    "@since 1.0.0",
  ]);
  const declarations = Array.from({ length: options.declarations }, (_, j) =>
    declaration(i, j, (j * 7919 + i * 104729) % 1000 < options.examples * 1000),
  );
  return `${header}\n${imports}${declarations.join("\n\n")}\n`;
};

/** Writes a library into a new temporary directory and returns its path. */
export const writeLibrary = (options: LibraryOptions): string => {
  const root = fs.realpathSync(
    fs.mkdtempSync(NodePath.join(os.tmpdir(), "fp-ts-docs-synthetic-")),
  );
  const write = (path: string, text: string) => {
    fs.mkdirSync(NodePath.dirname(NodePath.join(root, path)), {
      recursive: true,
    });
    fs.writeFileSync(NodePath.join(root, path), text);
  };
  write(
    "package.json",
    JSON.stringify({
      name: NAME,
      version: "1.0.0",
      type: "module",
      repository: "acme/synthetic",
    }),
  );
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: "es2022",
        module: "esnext",
        moduleResolution: "bundler",
        types: ["node"],
        noEmit: true,
      },
      include: ["src"],
    }),
  );
  for (let i = 0; i < options.modules; i++)
    write(`src/Module${i}.ts`, moduleSource(i, options));
  write(
    "src/index.ts",
    `${doc(["The synthetic library.", "", "@since 1.0.0"])}\n\n${Array.from(
      { length: options.modules },
      (_, i) =>
        `${doc(["@since 1.0.0"])}\nexport * as Module${i} from './Module${i}.js'`,
    ).join("\n\n")}\n`,
  );
  // Examples import node:assert, so they need @types/node: share this project's packages.
  fs.symlinkSync(
    NodePath.join(import.meta.dirname, "..", "node_modules"),
    NodePath.join(root, "node_modules"),
    "dir",
  );
  return root;
};

export const removeLibrary = (root: string): void => {
  fs.rmSync(root, { recursive: true, force: true });
};
