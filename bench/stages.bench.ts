/**
 * Each stage of a run on synthetic libraries of two sizes, and the whole run.
 * Run with `npm run bench`.
 */
import * as NodePath from "node:path";
import { afterAll, describe, test } from "vitest";
import * as Docs from "../src/docs.ts";
import type { Environment } from "../src/environment.ts";
import { checkExamples } from "../src/examples.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import { sourceFiles } from "../src/typescript.ts";
import { removeLibrary, writeLibrary } from "./library.ts";
import { type Prepared, prepare, run, SIZES, silent } from "./support.ts";

/** For stages that take seconds: a few timed runs after one to warm up. */
const slow = { time: 0, iterations: 5, warmupTime: 0, warmupIterations: 1 };

const only = (
  env: Environment,
  output: "html" | "markdown" | "json",
): Environment => ({
  ...env,
  config: { ...env.config, outputs: [output] },
});

const libraries: Array<Prepared> = [];
afterAll(() => {
  libraries.forEach((library) => {
    removeLibrary(library.root);
  });
});

for (const [size, options] of Object.entries(SIZES)) {
  describe(`${size} library: ${options.modules} modules, ${options.modules * options.declarations} declarations`, async () => {
    const library = await prepare(options);
    libraries.push(library);
    const { capabilities, env, files, modules, rendered } = library;

    test("the quick stages", async ({ bench }) => {
      await bench.compare(
        bench("read the configuration and find the modules", async () => {
          const config = await run(Docs.readConfig()(capabilities));
          await run(Docs.discover({ ...capabilities, config }));
        }),
        bench("check", async () => {
          await run(Docs.check(modules)(env));
        }),
        bench("render html", async () => {
          await run(Docs.render(modules)(only(env, "html")));
        }),
        bench("render markdown", async () => {
          await run(Docs.render(modules)(only(env, "markdown")));
        }),
        bench("render json", async () => {
          await run(Docs.render(modules)(only(env, "json")));
        }),
      );
    });

    test("parse", async ({ bench }) => {
      await bench("parse", async () => {
        await run(Docs.parse(files)(env));
      }).run(slow);
    });

    test("write", async ({ bench }) => {
      await bench("write every output", async () => {
        await run(Docs.write(rendered)(env));
      }).run(slow);
    });

    test("generate", async ({ bench }) => {
      const generate = Docs.generate({
        overrides: {
          outputs: ["html", "markdown", "json"],
          runExamples: false,
        },
      });
      await bench("generate: every stage but the examples", async () => {
        await run(generate(capabilities));
      }).run(slow);
    });
  });
}

describe("examples: 8 modules, about a fifth of 112 declarations with one", async () => {
  const root = writeLibrary({ modules: 8, declarations: 14, examples: 0.2 });
  afterAll(() => {
    removeLibrary(root);
  });
  const capabilities = {
    cwd: root,
    fileSystem: nodeFileSystem,
    logger: silent,
  };
  const config = await run(
    Docs.readConfig({ overrides: { outDir: NodePath.join(root, "docs") } })(
      capabilities,
    ),
  );
  // As in `generate`: the examples reuse the declaration files parsing read.
  const env: Environment = {
    ...capabilities,
    config,
    sourceFiles: sourceFiles(),
  };
  const modules = await run(Docs.parse(await run(Docs.discover(env)))(env));
  const examples = async () => {
    await run(checkExamples(modules)(env));
  };
  const few = { time: 0, iterations: 3, warmupTime: 0, warmupIterations: 1 };

  test("examples", async ({ bench }) => {
    // From the project's folder, as the command line runs, examples run in worker threads; from elsewhere, in processes.
    await bench(
      "type-check and run the examples, in worker threads",
      async () => {
        const previous = process.cwd();
        process.chdir(root);
        try {
          await examples();
        } finally {
          process.chdir(previous);
        }
      },
    ).run(few);
    await bench("type-check and run the examples, in processes", examples).run(
      few,
    );
  });
});
