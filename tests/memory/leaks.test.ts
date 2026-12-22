import { setImmediate } from "node:timers/promises";
import { expect, test } from "vitest";
import { format, processors, run } from "./support.ts";

/** The size of the live heap, in bytes. The `memory` project exposes `gc`. */
const heap = async (): Promise<number> => {
  const { gc } = globalThis;
  if (gc === undefined) throw new Error("run node with --expose-gc");
  // Some objects go only after Node ends the current task, or one collection
  // later than what held them.
  for (let i = 0; i < 4; i += 1) {
    await setImmediate();
    gc();
  }
  return process.memoryUsage().heapUsed;
};

/**
 * Checks that the live heap grows by less than `limit` bytes for each call.
 * The first round fills caches and lets Node compile the code. After it, a
 * leak grows in every round and a late one-time allocation in only one, so
 * the smallest growth of three rounds decides.
 */
const expectNoLeak = async (
  calls: number,
  limit: number,
  f: (call: number) => unknown,
): Promise<void> => {
  let call = 0;
  const round = async (): Promise<number> => {
    for (let i = 0; i < calls; i += 1) await f((call += 1));
    return heap();
  };
  let before = await round();
  let growth = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const after = await round();
    growth = Math.min(growth, (after - before) / calls);
    before = after;
  }
  expect(growth, `each call keeps ${growth.toFixed(0)} bytes`).toBeLessThan(
    limit,
  );
};

/**
 * Text with a part of every kind that the functions look for. The comment is
 * new on each call. The declaration has the number `id`.
 */
const text = (call: number, id = call): string =>
  [
    `/** Adds ${call}, as \`add\` *does* in [the guide](https://a.dev/${call}).`,
    " * @since 1.0.0",
    " * @example",
    ` * import { add } from 'fp-ts/lib/Add'`,
    ` * assert.deepStrictEqual(add(${call}), \`\${{ a: "${call}" }}\`)`,
    " */",
    `export declare function add${id}(a: import("fp-ts").Add<"a${id}">): A;`,
  ].join("\n");

for (const [name, f] of processors)
  test(`${name}: keeps nothing between calls`, () =>
    expectNoLeak(3000, 50, (call) => f(text(call))));

test("formatSignature: keeps a bounded number of results", () =>
  // It keeps up to 20,000 results and then drops them all. A round of as many
  // calls ends with as many results as the round before it.
  expectNoLeak(20_000, 10, (call) =>
    format(`declare const f: (a: A) => ${call}`),
  ));

test("a run: keeps nothing after it ends", async () => {
  // The same declarations each time, because `formatSignature` keeps results.
  const module = (call: number) =>
    Array.from({ length: 100 }, (_, id) => text(call, id)).join("\n");
  expect(await run(module(0))).toHaveLength(100);
  // The model of one module takes several times the limit.
  await expectNoLeak(20, 10_000, (call) => run(module(call)));
});
