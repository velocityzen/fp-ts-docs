import * as hegel from "@hegeldev/hegel";
import { expect, test } from "vitest";
import { moduleName, moduleTitle, ordModule } from "../../src/model.ts";
import { modules } from "./modules.ts";
import { count, pick, soup } from "./support.ts";

test("modules with different paths never compare equal", () => {
  hegel.test((tc) => {
    const all = modules(tc);
    for (const a of all) {
      for (const b of all) {
        if (moduleTitle(a) !== moduleTitle(b))
          expect(ordModule.compare(a, b)).not.toBe(0);
      }
    }
  });
});

test("moduleName drops exactly one TypeScript extension", () => {
  hegel.test((tc) => {
    // Any name, the empty one included, but no `/`, which separates segments.
    const base = soup(tc, 4).replace(/\//g, "");
    const directories = Array.from({ length: count(tc, 0, 2) }, () =>
      pick(tc, ["data", "a.ts", "x.d"]),
    );
    const extension = pick(tc, [
      ".ts",
      ".tsx",
      ".mts",
      ".cts",
      ".d.ts",
      ".d.mts",
      ".d.cts",
    ]);
    // `x.d` and `.ts` make `x.d.ts`, the declaration file of the module `x`.
    tc.assume(!(base.endsWith(".d") && /^\.[cm]?ts$/.test(extension)));
    expect(moduleName({ path: [...directories, base + extension] })).toBe(base);
  });
});
