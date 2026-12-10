/**
 * The text processors, each over every input of its kind in a synthetic
 * library the size of fp-ts. Run with `npm run bench`.
 */
import * as fs from "node:fs";
import * as NodePath from "node:path";
import { afterAll, describe, test } from "vitest";
import { parseComment } from "../src/comment.ts";
import { escapeHtml, highlight } from "../src/highlight.ts";
import { markdownToHtml } from "../src/markup.ts";
import { formatSignature } from "../src/signature.ts";
import { slugger } from "../src/slug.ts";
import { tokens } from "../src/tokens.ts";
import { removeLibrary } from "./library.ts";
import { descriptions, prepare, SIZES, signatures } from "./support.ts";

describe(`text processors on a library of ${SIZES.large.modules} modules`, async () => {
  const library = await prepare(SIZES.large);
  afterAll(() => {
    removeLibrary(library.root);
  });

  const sources = library.files.map((file) =>
    fs.readFileSync(NodePath.resolve(library.root, file), "utf8"),
  );
  const comments = sources.flatMap(
    (source) => source.match(/\/\*\*[\s\S]*?\*\//g) ?? [],
  );
  const allSignatures = signatures(library.modules);
  const allDescriptions = descriptions(library.modules);
  const names = library.modules.flatMap((m) =>
    [...m.functions, ...m.constants, ...m.interfaces, ...m.typeAliases].map(
      (d) => d.name,
    ),
  );
  // Called through locals: a module export is a getter under vitest, which would be timed too.
  const format = formatSignature({ printWidth: 120, singleQuote: true });
  // The modules of the synthetic library repeat each other's signatures, and
  // formatted signatures are cached by options, for at most 8 sets of them: the
  // cold rounds format each distinct signature, with 10 sets of options in turn.
  const distinctSignatures = [...new Set(allSignatures)];
  const optionSets = Array.from({ length: 10 }, (_, i) => ({
    printWidth: 120 + (i >> 1),
    singleQuote: i % 2 === 0,
  }));
  let round = 0;
  const [tokenize, toHtml, parse, markdown] = [
    tokens,
    highlight,
    parseComment,
    markdownToHtml,
  ];
  const markdownOptions = { code: escapeHtml };
  const characters = (texts: ReadonlyArray<string>) =>
    texts.reduce((n, t) => n + t.length, 0).toLocaleString("en");

  test("text processors", async ({ bench }) => {
    await bench.compare(
      bench(
        `tokenize ${sources.length} sources, ${characters(sources)} characters`,
        () => {
          for (const source of sources) tokenize(source);
        },
      ),
      bench(`highlight ${sources.length} sources`, () => {
        for (const source of sources) toHtml(source);
      }),
      bench(
        `parseComment ${comments.length} doc comments, ${characters(comments)} characters`,
        () => {
          for (const comment of comments) parse(comment);
        },
      ),
      bench(
        `formatSignature ${distinctSignatures.length} distinct signatures, ${characters(distinctSignatures)} characters`,
        () => {
          const cold = formatSignature(optionSets[round++ % optionSets.length]);
          for (const signature of distinctSignatures) cold(signature);
        },
      ),
      bench(
        `formatSignature ${allSignatures.length} signatures again (cached)`,
        () => {
          for (const signature of allSignatures) format(signature);
        },
      ),
      bench(`markdownToHtml ${allDescriptions.length} descriptions`, () => {
        for (const description of allDescriptions)
          markdown(description, markdownOptions);
      }),
      bench(`slug ${names.length} names`, () => {
        const s = slugger();
        for (const name of names) s.slug(name);
      }),
    );
  });
});
