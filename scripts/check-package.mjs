// Loads the built package the way a consumer would, through its exports map,
// then runs its command line on a copy of the sample library: every output,
// with the examples type-checked and run, in worker threads from the
// library's folder and in processes from another.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(
  fs.readFileSync(NodePath.join(root, "package.json"), "utf8"),
);

const api = await import("fp-ts-docs");
const modules = [
  "Checks",
  "Comment",
  "Config",
  "Docs",
  "Examples",
  "FileSystem",
  "Html",
  "Json",
  "Logger",
  "Markdown",
  "Model",
  "Parser",
  "Signature",
];
for (const name of modules) {
  if (Object.keys(api[name] ?? {}).length === 0) {
    throw new Error(`fp-ts-docs loaded without its ${name} module`);
  }
}

const bin = NodePath.join(root, pkg.bin["fp-ts-docs"]);
const version = execFileSync(process.execPath, [bin, "--version"], {
  encoding: "utf8",
}).trim();
if (version !== pkg.version) {
  throw new Error(`--version printed ${version}, not ${pkg.version}`);
}

const library = fs.realpathSync(
  fs.mkdtempSync(NodePath.join(os.tmpdir(), "fp-ts-docs-check-package-")),
);
const expected = [
  "index.html",
  "modules/Maybe.ts.html",
  "modules/Maybe.ts.md",
  "assets/app.js",
  "assets/style.css",
  "assets/search-index.js",
  "api.json",
];
try {
  fs.cpSync(NodePath.join(root, "tests", "fixtures", "sample"), library, {
    recursive: true,
  });
  fs.symlinkSync(
    NodePath.join(root, "node_modules"),
    NodePath.join(library, "node_modules"),
    "dir",
  );
  const runs = [
    { cwd: library, args: [] },
    { cwd: root, args: ["--cwd", library] },
  ];
  for (const { cwd, args } of runs) {
    fs.rmSync(NodePath.join(library, "docs"), { recursive: true, force: true });
    const output = execFileSync(process.execPath, [bin, ...args, "--verbose"], {
      cwd,
      encoding: "utf8",
    });
    if (!/^Running \d+ examples$/m.test(output)) {
      throw new Error(`the examples did not run:\n${output}`);
    }
    for (const file of expected) {
      if (!fs.existsSync(NodePath.join(library, "docs", file))) {
        throw new Error(`no docs/${file} after:\n${output}`);
      }
    }
  }
} finally {
  fs.rmSync(library, { recursive: true, force: true });
}

console.log(
  `loaded ${modules.length} modules through the exports map, and documented the sample from its folder and from another`,
);
