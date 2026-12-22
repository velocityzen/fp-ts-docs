import * as Config from "../../src/config.ts";
import { parseComment, unwrap } from "../../src/comment.ts";
import { addAssertImport, rewriteImports } from "../../src/examples.ts";
import { escapeHtml, highlight } from "../../src/highlight.ts";
import * as Html from "../../src/html.ts";
import * as Json from "../../src/json.ts";
import * as Markdown from "../../src/markdown.ts";
import { markdownToHtml } from "../../src/markup.ts";
import { formatSignature, requote } from "../../src/signature.ts";
import { tokens } from "../../src/tokens.ts";
import { stripImportTypes } from "../../src/typescript.ts";
import { documentedNames, environment, parseSource } from "../fuzz/support.ts";
import { right } from "../support.ts";

/** Formats a signature. Unlike the others, it keeps its results on purpose. */
export const format = formatSignature({ printWidth: 80, singleQuote: false });

/** Every other function that reads text of any shape, with its options set. */
export const processors: ReadonlyArray<
  readonly [name: string, f: (text: string) => unknown]
> = [
  ["tokens", tokens],
  ["highlight", (s) => highlight(s)],
  ["markdownToHtml", (s) => markdownToHtml(s, { code: escapeHtml })],
  ["parseComment", parseComment],
  ["unwrap", unwrap],
  ["requote", (s) => requote(s, true)],
  ["addAssertImport", addAssertImport],
  ["rewriteImports", rewriteImports("fp-ts", "../src")],
  ["stripImportTypes", stripImportTypes],
];

const env = environment();

/**
 * Parses one module and renders it in every format, as a run of the tool does.
 * Returns the names of what it documented.
 */
export const run = async (source: string): Promise<ReadonlyArray<string>> => {
  const modules = right(parseSource(source));
  right(await Markdown.renderer.render(modules)(env)());
  right(await Html.renderer.render(modules)(env)());
  Json.printJson(env.config, modules);
  return modules.flatMap(documentedNames);
};

/** Reads a text as a configuration file and as a `package.json`. */
export const decode = (json: string): unknown => {
  const input = JSON.parse(json) as unknown;
  return [Config.decode(input), Config.decodePackageJson(input)];
};
