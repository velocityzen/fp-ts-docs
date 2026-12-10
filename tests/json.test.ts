import { expect, test } from "vitest";
import * as Json from "../src/json.ts";
import { environment, parseFixture } from "./support.ts";

interface Declaration {
  readonly name: string;
  readonly deprecated: boolean;
  readonly deprecation: string | null;
}

test("api.json has what each @deprecated tag says, or null", () => {
  const { config } = environment("deprecations").env;
  const api = JSON.parse(
    Json.printJson(config, parseFixture("deprecations")),
  ) as {
    readonly modules: ReadonlyArray<{
      readonly deprecation: string | null;
      readonly constants: ReadonlyArray<Declaration>;
      readonly functions: ReadonlyArray<Declaration>;
    }>;
  };
  const [module] = api.modules;
  expect(module?.deprecation).toBeNull();
  expect(module?.constants).toEqual([
    expect.objectContaining({
      name: "toArrayLimited",
      deprecated: true,
      deprecation:
        "Use [`toArrayPar`](#toarraypar). Kept as an alias, to be removed in 2.0.0.",
    }),
    expect.objectContaining({
      name: "toList",
      deprecated: true,
      deprecation: null,
    }),
  ]);
  expect(module?.functions).toEqual([
    expect.objectContaining({
      name: "toArrayPar",
      deprecated: false,
      deprecation: null,
    }),
  ]);
});
