import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as NodePath from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import * as Docs from "../src/docs.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import { memoryLogger } from "../src/logger.ts";
import { fixture, left, right, temporaryDirectory } from "./support.ts";

const capabilities = (cwd: string) => {
  const logger = memoryLogger();
  return { capabilities: { cwd, fileSystem: nodeFileSystem, logger }, logger };
};

/** A copy of a fixture, to change its files, with this project's packages. */
const copyFixture = (name: string): string => {
  const directory = temporaryDirectory();
  fs.cpSync(fixture(name), directory, { recursive: true });
  fs.symlinkSync(
    NodePath.join(import.meta.dirname, "..", "node_modules"),
    NodePath.join(directory, "node_modules"),
    "dir",
  );
  return directory;
};

describe("readConfig", () => {
  test("reads docs-ts.json over the package.json defaults", async () => {
    const { capabilities: c } = capabilities(fixture("sample"));
    const config = right(await Docs.readConfig()(c)());
    expect(config.exclude).toEqual(["src/internal.ts"]);
    expect(config.outputs).toEqual(["markdown", "html", "json"]);
    expect(config.projectHomepage).toBe("https://github.com/acme/sample");
  });

  test("prefers fp-ts-docs.json, warns about unknown keys and applies overrides last", async () => {
    const cwd = copyFixture("sample");
    fs.writeFileSync(
      NodePath.join(cwd, "fp-ts-docs.json"),
      JSON.stringify({ srcdir: "lib", outputs: ["json"] }),
    );
    const { capabilities: c, logger } = capabilities(cwd);
    const config = right(
      await Docs.readConfig({ overrides: { outDir: "site" } })(c)(),
    );
    expect(config.outputs).toEqual(["json"]);
    expect(config.outDir).toBe("site");
    expect(logger.messages).toContainEqual([
      "warn",
      "Unknown keys in fp-ts-docs.json, ignored: srcdir",
    ]);
  });

  test("reads a configuration file by an absolute path", async () => {
    const elsewhere = NodePath.join(temporaryDirectory(), "strict.json");
    fs.writeFileSync(elsewhere, JSON.stringify({ outputs: ["json"] }));
    const { capabilities: c } = capabilities(fixture("sample"));
    const config = right(await Docs.readConfig({ config: elsewhere })(c)());
    expect(config.outputs).toEqual(["json"]);
  });

  test("explains an invalid configuration", async () => {
    const cwd = copyFixture("sample");
    fs.writeFileSync(
      NodePath.join(cwd, "docs-ts.json"),
      JSON.stringify({ outputs: "html" }),
    );
    const { capabilities: c } = capabilities(cwd);
    expect(left(await Docs.readConfig()(c)())).toMatch(
      /^Invalid docs-ts\.json:\n/,
    );
  });
});

describe("generate", () => {
  test("writes every output, and leaves pages it must not overwrite", async () => {
    const cwd = copyFixture("sample");
    fs.mkdirSync(NodePath.join(cwd, "docs"));
    fs.writeFileSync(
      NodePath.join(cwd, "docs", "index.md"),
      "---\ntitle: Home\n---\n\n# Welcome\n",
    );
    fs.mkdirSync(NodePath.join(cwd, "docs", "modules"));
    fs.writeFileSync(NodePath.join(cwd, "docs", "modules", "Stale.ts.md"), "");
    const { capabilities: c } = capabilities(cwd);
    const summary = right(await Docs.generate()(c)());
    expect(summary.modules.map((m) => m.name)).toEqual([
      "index",
      "math",
      "Maybe",
    ]);
    expect(summary.written).toContain(
      NodePath.join("docs", "modules", "Maybe.ts.md"),
    );
    expect(summary.written).toContain(
      NodePath.join("docs", "modules", "Maybe.ts.html"),
    );
    expect(summary.written).toContain(NodePath.join("docs", "api.json"));
    expect(summary.written).not.toContain(NodePath.join("docs", "index.md"));
    expect(
      fs.existsSync(NodePath.join(cwd, "docs", "modules", "Stale.ts.md")),
    ).toBe(false);
    expect(
      fs.readFileSync(NodePath.join(cwd, "docs", "index.html"), "utf8"),
    ).toContain('<h1 id="welcome">Welcome</h1>');
  });

  test("stops at the first failing stage", async () => {
    const { capabilities: c } = capabilities(fixture("failing-examples"));
    expect(
      left(await Docs.generate({ overrides: { exampleTimeout: 2000 } })(c)()),
    ).toContain("failed:");
  });
});

describe("command line", () => {
  const run = promisify(execFile);
  const bin = NodePath.join(import.meta.dirname, "..", "src", "bin.ts");

  test("--help", async () => {
    const { stdout } = await run(process.execPath, [bin, "--help"]);
    expect(stdout).toContain("Usage: fp-ts-docs [options]");
  });

  test("generates into --out-dir and exits 0", async () => {
    const outDir = temporaryDirectory();
    const { stdout } = await run(process.execPath, [
      bin,
      "--cwd",
      fixture("sample"),
      "--out-dir",
      outDir,
      "-o",
      "json",
      "--no-examples",
    ]);
    expect(stdout).toContain(`Documented 3 modules in ${outDir}`);
    const api = JSON.parse(
      fs.readFileSync(NodePath.join(outDir, "api.json"), "utf8"),
    ) as { readonly modules: ReadonlyArray<unknown> };
    expect(api.modules).toHaveLength(3);
  });

  test("rejects a bad output and exits 1", async () => {
    await expect(
      run(process.execPath, [bin, "--cwd", fixture("sample"), "-o", "pdf"]),
    ).rejects.toMatchObject({ code: 1 });
  });
});
