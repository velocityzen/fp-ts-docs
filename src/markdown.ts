/**
 * docs-ts's Jekyll output: one Markdown page per module under
 * `outDir/modules`, plus `index.md`, `modules/index.md` and `_config.yml`
 * for the just-the-docs theme. The pages come out already formatted, so no
 * Prettier pass is needed.
 *
 * @since 0.1.0
 */
import * as NodePath from "node:path";
import * as O from "fp-ts/lib/Option.js";
import * as RA from "fp-ts/lib/ReadonlyArray.js";
import * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { pipe } from "fp-ts/lib/function.js";
import type { Config } from "./config.ts";
import type { Environment, Renderer } from "./environment.ts";
import { File } from "./file-system.ts";
import * as M from "./model.ts";
import * as Outline from "./outline.ts";
import { type FormatOptions, formatSignature } from "./signature.ts";
import { slugger } from "./slug.ts";

// -------------------------------------------------------------------------------------
// blocks
// -------------------------------------------------------------------------------------

/** A page is a list of blocks separated by one blank line. */
type Blocks = ReadonlyArray<string>;

interface Heading {
  readonly level: number;
  readonly text: string;
}

const fence = (code: string): string => `\`\`\`ts\n${code}\n\`\`\``;

const fromOption = <A>(oa: O.Option<A>, f: (a: A) => string): Blocks =>
  pipe(
    oa,
    O.match(
      () => [],
      (a) => [f(a)],
    ),
  );

const examples = (d: M.Documentable): Blocks =>
  pipe(
    d.examples,
    RA.flatMap((e) => ["**Example**", fence(e)]),
  );

const since = (d: M.Documentable): Blocks =>
  fromOption(d.since, (v) => `Added in v${v}`);

/** What the `@deprecated` tag says, labelled as the signature and examples are. */
const deprecation = (d: M.Documentable): Blocks =>
  pipe(
    d.deprecation,
    O.match(
      () => [],
      (text) => ["**Deprecated**", text],
    ),
  );

const signature = (
  format: (s: string) => string,
  signatures: ReadonlyArray<string>,
): Blocks => ["**Signature**", fence(signatures.map(format).join("\n"))];

const section = (
  heading: Heading,
  d: M.Documentable,
  signatures: ReadonlyArray<string>,
  format: (s: string) => string,
): { readonly headings: ReadonlyArray<Heading>; readonly blocks: Blocks } => ({
  headings: [heading],
  blocks: [
    `${"#".repeat(heading.level)} ${heading.text}`,
    ...fromOption(d.description, (s) => s),
    ...deprecation(d),
    ...signature(format, signatures),
    ...examples(d),
    ...since(d),
  ],
});

const printable = (p: M.Printable, format: (s: string) => string) => {
  const main = section(
    { level: 2, text: Outline.printableHeading(p) },
    p,
    Outline.signaturesOf(p),
    format,
  );
  if (p._tag !== "Class") return main;
  const members = Outline.classMembers(p).map(({ kind, member }) =>
    section(
      {
        level: 3,
        text: Outline.headingText(
          member.name,
          member.deprecated,
          O.some(`(${kind})`),
        ),
      },
      member,
      Outline.signaturesOf(member),
      format,
    ),
  );
  return {
    headings: [...main.headings, ...members.flatMap((m) => m.headings)],
    blocks: [...main.blocks, ...members.flatMap((m) => m.blocks)],
  };
};

/** Link text of a heading: the struck-through markers are kept, as markdown-toc did. */
const tableOfContents = (
  headings: ReadonlyArray<Heading>,
  slug: (heading: string) => string,
): Blocks => {
  const lines = headings.map(
    ({ level, text }) =>
      `${"  ".repeat(level - 1)}- [${text}](#${slug(text.replace(/~~/g, ""))})`,
  );
  return lines.length > 0 ? [lines.join("\n")] : [];
};

// -------------------------------------------------------------------------------------
// printers
// -------------------------------------------------------------------------------------

/**
 * One module page.
 *
 * @category printers
 * @since 0.1.0
 */
export const printModule = (
  module: M.Module,
  order: number,
  options: FormatOptions,
): string => {
  const format = formatSignature(options);
  const slugs = slugger();
  const overview = Outline.headingText(
    module.name,
    module.deprecated,
    O.some("overview"),
  );
  slugs.slug(overview.replace(/~~/g, ""));

  const content = Outline.categories(module).map((category) => {
    const items = category.items.map((p) => printable(p, format));
    return {
      headings: [
        { level: 1, text: category.name },
        ...items.flatMap((i) => i.headings),
      ],
      blocks: [`# ${category.name}`, ...items.flatMap((i) => i.blocks)],
    };
  });

  const blocks: Blocks = [
    [
      "---",
      `title: ${M.moduleTitle(module)}`,
      `nav_order: ${order}`,
      "parent: Modules",
      "---",
    ].join("\n"),
    `## ${overview}`,
    ...fromOption(module.description, (s) => s),
    ...deprecation(module),
    ...examples(module),
    ...since(module),
    "---",
    '<h2 class="text-delta">Table of contents</h2>',
    ...tableOfContents(
      content.flatMap((c) => c.headings),
      slugs.slug,
    ),
    "---",
    ...content.flatMap((c) => c.blocks),
  ];
  return `${blocks.join("\n\n")}\n`;
};

/**
 * Where a module's page goes.
 *
 * @category printers
 * @since 0.1.0
 */
export const modulePagePath = (config: Config, module: M.Module): string =>
  NodePath.join(
    config.outDir,
    "modules",
    `${module.path.join(NodePath.sep)}.md`,
  );

const homepageHeader = (config: Config): string =>
  config.projectHomepage.toLowerCase().includes("github")
    ? `${config.projectName} on GitHub`
    : "Homepage";

/**
 * Updates an existing `_config.yml` the way docs-ts did: the theme, search
 * and the project's GitHub link, leaving everything else alone.
 *
 * @category printers
 * @since 0.1.0
 */
export const updateConfigYml = (previous: string, config: Config): string =>
  previous
    .replace(/^remote_theme:.*$/m, `remote_theme: ${config.theme}`)
    .replace(/^search_enabled:.*$/m, `search_enabled: ${config.enableSearch}`)
    .replace(
      /^ {2}'\S* on GitHub':\n {4}- '.*'/m,
      `  '${config.projectName} on GitHub':\n    - '${config.projectHomepage}'`,
    );

/**
 * The `_config.yml` written when there is none: the theme, search, and an aux
 * link to the project's homepage.
 *
 * @category printers
 * @since 0.1.0
 */
export const newConfigYml = (config: Config): string =>
  [
    `remote_theme: ${config.theme}`,
    "",
    "# Enable or disable the site search",
    `search_enabled: ${config.enableSearch}`,
    "",
    "# Aux links for the upper right navigation",
    "aux_links:",
    `  '${homepageHeader(config)}':`,
    `    - '${config.projectHomepage}'`,
  ].join("\n");

// -------------------------------------------------------------------------------------
// renderer
// -------------------------------------------------------------------------------------

const configYml: RTE.ReaderTaskEither<Environment, string, File> = (env) => {
  const path = NodePath.resolve(env.cwd, env.config.outDir, "_config.yml");
  return pipe(
    env.fileSystem.exists(path),
    TE.chain((exists) =>
      exists
        ? pipe(
            env.fileSystem.readFile(path),
            TE.map((content) =>
              File(path, updateConfigYml(content, env.config), true),
            ),
          )
        : TE.right(File(path, newConfigYml(env.config), false)),
    ),
  );
};

/**
 * docs-ts's Jekyll site: a page per module, the index pages, and
 * `_config.yml`, created or updated.
 *
 * @category renderers
 * @since 0.1.0
 */
export const renderer: Renderer = {
  name: "markdown",
  render: (modules) =>
    pipe(
      configYml,
      RTE.chainW((yml) =>
        RTE.asks((env: Environment) => {
          const { config, cwd } = env;
          const options = {
            printWidth: config.printWidth,
            singleQuote: config.singleQuote,
          };
          return {
            clean: [NodePath.join(config.outDir, "**", "*.ts.md")],
            files: [
              File(
                NodePath.resolve(cwd, config.outDir, "index.md"),
                "---\ntitle: Home\nnav_order: 1\n---\n",
                false,
              ),
              File(
                NodePath.resolve(cwd, config.outDir, "modules", "index.md"),
                "---\ntitle: Modules\nhas_children: true\npermalink: /docs/modules\nnav_order: 2\n---",
                false,
              ),
              yml,
              ...Outline.navigation(modules).map(({ module, order }) =>
                File(
                  NodePath.resolve(cwd, modulePagePath(config, module)),
                  printModule(module, order, options),
                  true,
                ),
              ),
            ],
          };
        }),
      ),
    ),
};
