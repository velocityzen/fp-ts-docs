import * as hegel from "@hegeldev/hegel";
import * as gs from "@hegeldev/hegel/generators";
import * as O from "fp-ts/lib/Option.js";
import { expect, test } from "vitest";
import * as Config from "../../src/config.ts";
import { printJson } from "../../src/json.ts";
import { moduleTitle } from "../../src/model.ts";
import { modules } from "./modules.ts";
import { anyText, chance } from "./support.ts";

/** A configuration with any project name, homepage and source URL. */
const config = (tc: hegel.TestCase): Config.Config => ({
  ...Config.getDefaultConfig({ name: "x" }),
  projectName: anyText(tc, 40),
  projectHomepage: anyText(tc, 40),
  sourceUrl: chance(tc) ? O.some(anyText(tc, 40)) : O.none,
});

test("the JSON is the same for any order of the input modules", () => {
  hegel.test((tc) => {
    const c = config(tc);
    const all = modules(tc);
    const shuffled = tc.draw(gs.permutations([...all]));
    expect(printJson(c, shuffled)).toBe(printJson(c, all));
  });
});

test("the JSON holds no Option at any depth", () => {
  hegel.test((tc) => {
    const options: Array<unknown> = [];
    const walk = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      if ("_tag" in value && (value._tag === "Some" || value._tag === "None"))
        options.push(value);
      Object.values(value).forEach(walk);
    };
    walk(JSON.parse(printJson(config(tc), modules(tc))));
    expect(options).toEqual([]);
  });
});

test("an Option in the model is its value in the JSON, or null", () => {
  hegel.test((tc) => {
    const c = config(tc);
    const all = modules(tc);
    const json = JSON.parse(printJson(c, all)) as {
      readonly project: { readonly sourceUrl: unknown };
      readonly modules: ReadonlyArray<{
        readonly path: ReadonlyArray<string>;
        readonly description: unknown;
        readonly since: unknown;
      }>;
    };
    expect(json.project.sourceUrl).toBe(O.toNullable(c.sourceUrl));
    for (const module of all) {
      const written = json.modules.find(
        (m) => m.path.join("/") === moduleTitle(module),
      );
      expect(written?.description).toBe(O.toNullable(module.description));
      expect(written?.since).toBe(O.toNullable(module.since));
    }
  });
});
