import * as vm from "node:vm";
import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import { expect, test } from "vitest";
import { type SearchEntry, searchIndexScript } from "../../src/html.ts";
import { anyText, chance } from "./support.ts";

const entry = (tc: hegel.TestCase): SearchEntry => ({
  n: anyText(tc, 40),
  k: anyText(tc, 10),
  m: anyText(tc, 40),
  u: anyText(tc, 40),
  d: anyText(tc, 80),
  ...(chance(tc) ? { x: 1 as const } : {}),
});

const entries = (tc: hegel.TestCase): ReadonlyArray<SearchEntry> =>
  Array.from(
    { length: tc.draw(gs.integers({ minValue: 0, maxValue: 4 })) },
    () => entry(tc),
  );

test("the search index script gives back the entries it was made from", () => {
  hegel.test((tc) => {
    const index = entries(tc);
    const window: { FP_TS_DOCS_SEARCH?: unknown } = {};
    vm.runInNewContext(searchIndexScript(index), { window });
    // The script's arrays and objects come from another realm: compare them as JSON.
    expect(JSON.stringify(window.FP_TS_DOCS_SEARCH)).toBe(
      JSON.stringify(index),
    );
  });
});

test("the search index script holds no `<`, so no `</script>` or `<!--` in an entry ends or hides it", () => {
  hegel.test((tc) => {
    expect(searchIndexScript(entries(tc))).not.toContain("<");
  });
});
