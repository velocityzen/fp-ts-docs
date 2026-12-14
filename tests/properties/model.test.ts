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
    // A name that does not end in `.d`, which would make `.ts` a declaration file's.
    const base = `${soup(tc, 4).replace(/[/\n\r]/g, "")}x`;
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
    expect(moduleName({ path: [...directories, base + extension] })).toBe(base);
  });
});
