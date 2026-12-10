/**
 * Profiles a whole run on a synthetic library and says where the time goes:
 * by area (each file of this project, TypeScript, fp-ts, Node, the garbage
 * collector) and by function, by the time spent in the function itself and
 * by the time spent in it and what it calls.
 *
 * npm run profile -- --modules 60 --declarations 42 --examples 0 --runs 3
 *
 * Examples run in child processes, which the profile does not see: with
 * `--examples` above 0 it shows the time spent preparing and waiting for them.
 */
import * as fs from "node:fs";
import { Session } from "node:inspector/promises";
import * as os from "node:os";
import * as NodePath from "node:path";
import { parseArgs } from "node:util";
import * as Docs from "../src/docs.ts";
import { nodeFileSystem } from "../src/file-system.ts";
import { removeLibrary, writeLibrary } from "./library.ts";
import { run, silent } from "./support.ts";

interface CallFrame {
  readonly functionName: string;
  readonly url: string;
  readonly lineNumber: number;
}

interface ProfileNode {
  readonly id: number;
  readonly callFrame: CallFrame;
  readonly children?: ReadonlyArray<number>;
}

interface Profile {
  readonly nodes: ReadonlyArray<ProfileNode>;
  readonly samples: ReadonlyArray<number>;
  readonly timeDeltas: ReadonlyArray<number>;
}

const { values } = parseArgs({
  options: {
    modules: { type: "string", default: "60" },
    declarations: { type: "string", default: "42" },
    examples: { type: "string", default: "0" },
    runs: { type: "string", default: "3" },
    top: { type: "string", default: "25" },
  },
});

const root = NodePath.resolve(import.meta.dirname, "..");

/** Where a frame's code lives: a file of this project, a package, Node, or the engine. */
const area = (frame: CallFrame): string => {
  const { url, functionName } = frame;
  if (url === "")
    return functionName.startsWith("(") ? functionName : "(native)";
  if (url.startsWith("node:")) return "node";
  const path = url.startsWith("file://")
    ? decodeURIComponent(new URL(url).pathname)
    : url;
  const pkg = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path);
  if (pkg !== null) return pkg[1] ?? path;
  if (path.startsWith(root)) return NodePath.relative(root, path);
  return "(other)";
};

const label = (frame: CallFrame): string => {
  const where = area(frame);
  const name = frame.functionName === "" ? "(anonymous)" : frame.functionName;
  return frame.url === "" ? name : `${name}  ${where}:${frame.lineNumber + 1}`;
};

/** The profiler's own work: talking to the inspector, which is not part of a run. */
const isProfiler = (frame: CallFrame): boolean =>
  frame.url.startsWith("node:inspector");

/**
 * Self time per key, and inclusive time: each sample counts once for every
 * distinct key on its stack. Samples taken in the profiler are left out.
 */
const summarize = (profile: Profile, key: (frame: CallFrame) => string) => {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = new Map<number, number>();
  for (const node of profile.nodes)
    for (const child of node.children ?? []) parent.set(child, node.id);
  const stack = (id: number): ReadonlyArray<CallFrame> => {
    const frames: Array<CallFrame> = [];
    for (
      let at: number | undefined = id;
      at !== undefined;
      at = parent.get(at)
    ) {
      const node = byId.get(at);
      if (node !== undefined) frames.push(node.callFrame);
    }
    return frames;
  };
  const self = new Map<string, number>();
  const total = new Map<string, number>();
  let whole = 0;
  profile.samples.forEach((id, i) => {
    const frames = stack(id);
    const leaf = frames[0];
    if (leaf === undefined || frames.some(isProfiler)) return;
    const delta = profile.timeDeltas[i] ?? 0;
    whole += delta;
    const leafKey = key(leaf);
    self.set(leafKey, (self.get(leafKey) ?? 0) + delta);
    for (const k of new Set(frames.map(key)))
      total.set(k, (total.get(k) ?? 0) + delta);
  });
  return { self, total, whole };
};

/** Times are per run: the profile covers several. */
const ms = (microseconds: number): string =>
  `${(microseconds / 1000 / Number(values.runs)).toFixed(1).padStart(7)} ms`;
const share = (part: number, whole: number): string =>
  `${((100 * part) / whole).toFixed(1).padStart(5)}%`;

const table = (
  title: string,
  entries: Map<string, number>,
  whole: number,
  limit: number,
  filter = (_: string) => true,
) => {
  console.log(`\n${title}`);
  [...entries]
    .filter(([key]) => filter(key))
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .forEach(([key, time]) => {
      console.log(`${ms(time)} ${share(time, whole)}  ${key}`);
    });
};

const library = writeLibrary({
  modules: Number(values.modules),
  declarations: Number(values.declarations),
  examples: Number(values.examples),
});
// Run from the library's folder, as the command line runs: examples then run in worker threads.
const previousDirectory = process.cwd();
process.chdir(library);
try {
  const capabilities = {
    cwd: library,
    fileSystem: nodeFileSystem,
    logger: silent,
  };
  const generate = Docs.generate({
    overrides: {
      outputs: ["html", "markdown", "json"],
      runExamples: Number(values.examples) > 0,
    },
  });
  // One run to warm up: the profile is of a run as the JIT leaves it.
  await run(generate(capabilities));

  const session = new Session();
  session.connect();
  await session.post("Profiler.enable");
  await session.post("Profiler.setSamplingInterval", { interval: 100 });
  await session.post("Profiler.start");
  const start = performance.now();
  for (let i = 0; i < Number(values.runs); i++)
    await run(generate(capabilities));
  const elapsed = performance.now() - start;
  const { profile } = (await session.post("Profiler.stop")) as unknown as {
    profile: Profile;
  };
  session.disconnect();

  const file = NodePath.join(
    os.tmpdir(),
    `fp-ts-docs-${Date.now()}.cpuprofile`,
  );
  fs.writeFileSync(file, JSON.stringify(profile));

  const top = Number(values.top);
  console.log(
    `${values.runs} runs on ${values.modules} modules of ${values.declarations} declarations: ${(elapsed / Number(values.runs)).toFixed(0)} ms a run`,
  );
  console.log(`Profile: ${file} (open it in Chrome DevTools, Performance)`);
  console.log("Times are per run.");
  if (Number(values.examples) > 0)
    console.log(
      "Examples run in worker threads: their time is in the total, not in the tables.",
    );

  const areas = summarize(profile, area);
  table("Self time by area", areas.self, areas.whole, top);
  const functions = summarize(profile, label);
  table("Self time by function", functions.self, functions.whole, top);
  table(
    "Time in this project's functions and what they call",
    functions.total,
    functions.whole,
    top,
    (key) => /\ssrc\//.test(key),
  );
} finally {
  process.chdir(previousDirectory);
  removeLibrary(library);
}
