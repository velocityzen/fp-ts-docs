import * as O from "fp-ts/lib/Option.js";
import { describe, expect, test } from "vitest";
import * as Checks from "../src/checks.ts";
import { parseComment } from "../src/comment.ts";
import * as M from "../src/model.ts";
import { environment, left, parseFixture, right } from "./support.ts";

const modules = parseFixture("sample", ["src/internal.ts"]);
const { config } = environment("sample").env;

const documented = (text: string, name = "x") => {
  const comment = parseComment(text);
  return M.Documentable(
    name,
    comment.description,
    O.none,
    false,
    [],
    O.none,
    O.some(comment),
  );
};

const moduleWith = (constant: M.Constant, comment = "/** @since 1.0.0 */") =>
  M.Module(
    { ...documented(comment, "Mod"), since: O.some("1.0.0") },
    ["Mod.ts"],
    "src/Mod.ts",
    [],
    [],
    [],
    [],
    [constant],
    [],
  );

describe("check", () => {
  test("the sample is fully documented", () => {
    expect(right(Checks.check(config)(modules))).toBe(modules);
  });

  test("enforceExamples lists every declaration without one, not modules", () => {
    const errors = left(
      Checks.check({ ...config, enforceExamples: true })(modules),
    );
    expect(errors).toContain(
      "Missing examples in src/Maybe.ts#none documentation",
    );
    expect(errors).toContain(
      "Missing examples in src/Maybe.ts#Box.kind documentation",
    );
    expect(errors.some((e) => e.includes("src/Maybe.ts documentation"))).toBe(
      false,
    );
  });

  test("a missing @since and an empty @category", () => {
    const constant = M.Constant(
      documented("/**\n * A constant.\n *\n * @category\n */"),
      "export declare const x: 1",
    );
    expect(left(Checks.check(config)([moduleWith(constant)]))).toEqual([
      "Missing @since tag in src/Mod.ts#x documentation",
      "Missing @category value in src/Mod.ts#x documentation",
    ]);
  });

  test("descriptions, when enforced", () => {
    const constant = M.Constant(
      { ...documented("/** @since 1.0.0 */"), since: O.some("1.0.0") },
      "export declare const x: 1",
    );
    expect(
      left(
        Checks.check({ ...config, enforceDescriptions: true })([
          moduleWith(constant),
        ]),
      ),
    ).toEqual([
      "Missing description in src/Mod.ts documentation",
      "Missing description in src/Mod.ts#x documentation",
    ]);
  });

  test("an undocumented module", () => {
    const module = {
      ...moduleWith(M.Constant(documented("/** @since 1 */"), "c")),
      comment: O.none,
    };
    expect(left(Checks.check(config)([module]))).toContain(
      "Missing documentation in src/Mod.ts module",
    );
  });
});
