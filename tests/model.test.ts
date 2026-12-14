import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import { expect, test } from "vitest";
import * as M from "../src/model.ts";

const module = (path: ReadonlyArray<string>): M.Module =>
  M.Module(
    M.Documentable(path.join("/"), O.none, O.none, false, [], O.none),
    path,
    `src/${path.join("/")}`,
    [],
    [],
    [],
    [],
    [],
    [],
  );

test("modules whose paths differ only in case sort the same for any input order", () => {
  const upper = module(["Foo.ts"]);
  const lower = module(["foo.ts"]);
  expect(RA.sort(M.ordModule)([lower, upper])).toEqual([upper, lower]);
  expect(RA.sort(M.ordModule)([upper, lower])).toEqual([upper, lower]);
});

test("moduleName drops the extension of a declaration file for ES modules", () => {
  expect(M.moduleName({ path: ["X.d.mts"] })).toBe("X");
  expect(M.moduleName({ path: ["X.d.cts"] })).toBe("X");
  expect(M.moduleName({ path: ["X.d.ts"] })).toBe("X");
});
