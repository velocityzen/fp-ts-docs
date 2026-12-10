import * as hegel from "@hegeldev/hegel";
import * as E from "fp-ts/lib/Either.js";
import { expect, test } from "vitest";
import * as Checks from "../../src/checks.ts";
import * as Html from "../../src/html.ts";
import * as Json from "../../src/json.ts";
import * as Markdown from "../../src/markdown.ts";
import type * as M from "../../src/model.ts";
import { navigation } from "../../src/outline.ts";
import {
  documentedNames,
  environment,
  moduleSource,
  mutate,
  parseSource,
} from "./support.ts";

/** Checks and renders the modules every way; returns the rendered text. */
const renderAll = async (modules: ReadonlyArray<M.Module>): Promise<string> => {
  const env = environment({ outputs: ["markdown", "html", "json"] });
  Checks.check(env.config)(modules);
  const markdown = navigation(modules).map(({ module, order }) =>
    Markdown.printModule(module, order, {
      printWidth: env.config.printWidth,
      singleQuote: env.config.singleQuote,
    }),
  );
  const html = await Html.renderer.render(modules)(env)();
  if (E.isLeft(html)) throw new Error(html.left);
  JSON.parse(Json.printJson(env.config, modules));
  return [...markdown, ...html.right.files.map((f) => f.content)].join("\n");
};

test("generated modules parse, check and render, and every declaration is on the pages", () =>
  hegel.testAsync(async (tc) => {
    const source = moduleSource(tc);
    tc.note(source);
    const parsed = parseSource(source);
    if (E.isLeft(parsed))
      throw new Error(
        `a valid module did not parse: ${parsed.left.join("; ")}`,
      );
    const pages = await renderAll(parsed.right);
    for (const module of parsed.right) {
      for (const name of documentedNames(module)) {
        expect(source).toContain(name.split(".").pop());
        expect(pages).toContain(name.split(".").pop());
      }
    }
  }));

test("broken modules never throw: they parse, or are reported", () =>
  hegel.testAsync(async (tc) => {
    const source = mutate(tc, moduleSource(tc));
    tc.note(source);
    const parsed = parseSource(source);
    if (E.isRight(parsed)) await renderAll(parsed.right);
    else for (const error of parsed.left) expect(typeof error).toBe("string");
  }));
