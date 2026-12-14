import * as fs from "node:fs";
import * as NodePath from "node:path";
import * as TE from "fp-ts/lib/TaskEither.js";
import { describe, expect, test } from "vitest";
import {
  File,
  type FileSystem,
  isExcluded,
  nodeFileSystem,
  writeAll,
} from "../src/file-system.ts";
import { left, right, temporaryDirectory } from "./support.ts";

const files = (directory: string): ReadonlyArray<File> =>
  ["a", "b", "c", "d", "e"].map((name) =>
    File(NodePath.join(directory, `${name}.txt`), name, true),
  );

describe("writeAll", () => {
  test.each([1, 2, 8, 0, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "writes every file with a concurrency of %s",
    async (concurrency) => {
      const directory = temporaryDirectory();
      right(await writeAll(nodeFileSystem, concurrency)(files(directory))());
      expect(fs.readdirSync(directory).sort()).toEqual([
        "a.txt",
        "b.txt",
        "c.txt",
        "d.txt",
        "e.txt",
      ]);
    },
  );

  test("stops at the first failure", async () => {
    const written: Array<string> = [];
    const failing: FileSystem = {
      ...nodeFileSystem,
      writeFile: (path) =>
        path.endsWith("b.txt")
          ? TE.left(`cannot write ${path}`)
          : TE.fromIO(() => {
              written.push(NodePath.basename(path));
            }),
    };
    expect(left(await writeAll(failing, 1)(files("/nowhere"))())).toBe(
      "cannot write /nowhere/b.txt",
    );
    expect(written).toEqual(["a.txt"]);
  });
});

test("isExcluded ignores every leading ./ segment", () => {
  expect(isExcluded(["src/x.ts"])("././src/x.ts")).toBe(true);
  expect(isExcluded(["././src/**"])("src/x.ts")).toBe(true);
});
