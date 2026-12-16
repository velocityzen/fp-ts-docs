/**
 * The Jekyll site in the docs-ts format: one Markdown page for each module
 * under `outDir/modules`, plus `index.md`, `modules/index.md` and
 * `_config.yml` for the just-the-docs theme. The renderer writes the pages
 * already formatted, so they do not need a Prettier pass.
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

/**
 * A code block whose fence is at least three backticks long, and longer than
 * any run of backticks in the code. So no line of the code closes the block.
 */
const fence = (code: string): string => {
  const longest = pipe(
    code.match(/`+/g) ?? [],
    RA.reduce(0, (n, run) => Math.max(n, run.length)),
  );
  const marker = "`".repeat(Math.max(3, longest + 1));
  return `${marker}ts\n${code}\n${marker}`;
};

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
// YAML
// -------------------------------------------------------------------------------------

/**
 * The text as a UTF-8 file holds it: a lone surrogate has no UTF-8 form, so it
 * becomes U+FFFD.
 */
const wellFormed = (text: string): string =>
  text.replace(/[\u{d800}-\u{dfff}]/gu, "\u{fffd}");

/** A YAML scalar in single quotes. Inside single quotes, YAML reads `''` as one `'`. */
const singleQuoted = (text: string): string => `'${text.replace(/'/g, "''")}'`;

/** `\`, `"`, and the characters that are not printable on one line: a double-quoted scalar escapes them. */
const DOUBLE_QUOTED_ESCAPE =
  /[\\"]|[^\t\x20-\x7e\xa0-\u{2027}\u{202a}-\u{d7ff}\u{e000}-\u{fefe}\u{ff00}-\u{fffd}\u{10000}-\u{10ffff}]/gu;

/**
 * A YAML scalar in double quotes. It holds any well-formed text on one line:
 * a line break or a control character becomes an escape such as `\x0a`.
 */
const doubleQuoted = (text: string): string =>
  `"${text.replace(DOUBLE_QUOTED_ESCAPE, (c) => {
    if (c === "\\" || c === '"') return `\\${c}`;
    const code = c.charCodeAt(0);
    return code < 0x100
      ? `\\x${code.toString(16).padStart(2, "0")}`
      : `\\u${code.toString(16).padStart(4, "0")}`;
  })}"`;

/**
 * A plain scalar cannot start with an indicator or a blank. `-` and `?` can
 * start it before a character that is not blank. Ruby reads a plain `:x` as a
 * symbol, so `:` never starts it.
 */
const PLAIN_START = /^(?:[^-?:,[\]{}#&*!|>'"%@` \t]|[-?][^ \t])/;
/** `: ` starts a mapping value, ` #` starts a comment, and YAML drops a blank at the end. */
const PLAIN_BREAK = /:(?:[ \t]|$)|[ \t](?:#|$)/;
/** YAML's printable characters, without line breaks and the byte order mark. */
const PLAIN_CHARACTERS =
  /^[\t\x20-\x7e\xa0-\u{2027}\u{202a}-\u{d7ff}\u{e000}-\u{fefe}\u{ff00}-\u{fffd}\u{10000}-\u{10ffff}]*$/u;

/**
 * A quoted YAML scalar for `text` on one line. It is in single quotes, as
 * docs-ts wrote it, when the text is printable without a line break.
 * Otherwise it is in double quotes.
 */
const yamlQuoted = (text: string): string => {
  const valid = wellFormed(text);
  return PLAIN_CHARACTERS.test(valid)
    ? singleQuoted(valid)
    : doubleQuoted(valid);
};

/**
 * The YAML scalar for `text` on one line. It is plain when YAML reads the
 * plain text back unchanged. Otherwise it is quoted. The page uses it for the
 * module title, and `_config.yml` for the theme. A title ends with `.ts`, and
 * a theme names a repository as `owner/name`, so neither reads as a number, a
 * boolean or null.
 */
const yamlScalar = (text: string): string => {
  const valid = wellFormed(text);
  return PLAIN_START.test(valid) &&
    !PLAIN_BREAK.test(valid) &&
    PLAIN_CHARACTERS.test(valid)
    ? valid
    : yamlQuoted(valid);
};

// -------------------------------------------------------------------------------------
// printers
// -------------------------------------------------------------------------------------

/**
 * The Markdown page of one module.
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
      `title: ${yamlScalar(M.moduleTitle(module))}`,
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
 * The output path of the page for a module.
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

/** The two lines of the aux link to the homepage, with `lineEnd` between them. */
const auxLink = (header: string, homepage: string, lineEnd: string): string =>
  `  ${yamlQuoted(header)}:${lineEnd}    - ${yamlQuoted(homepage)}`;

/**
 * Updates an existing `_config.yml` as docs-ts did. It changes the lines for
 * the theme, for search and for the GitHub link of the project. It leaves all
 * other lines, and the line ends of the file, unchanged.
 *
 * @category printers
 * @since 0.1.0
 */
export const updateConfigYml = (previous: string, config: Config): string =>
  // Functions, not strings, give the new lines: a string makes `replace` read `$&` in a value as a pattern.
  previous
    .replace(
      /^remote_theme:.*$/m,
      () => `remote_theme: ${yamlScalar(config.theme)}`,
    )
    .replace(
      /^search_enabled:.*$/m,
      () => `search_enabled: ${config.enableSearch}`,
    )
    .replace(
      // Any project name: it can hold blanks and quotes. A name that is not
      // printable on one line is in double quotes.
      /^ {2}(?:'.* on GitHub'|".* on GitHub"):(\r\n?|\n) {4}- (?:'.*'|".*")/m,
      (_, lineEnd: string) =>
        auxLink(
          `${config.projectName} on GitHub`,
          config.projectHomepage,
          lineEnd,
        ),
    );

/**
 * The `_config.yml` that the renderer writes when there is no `_config.yml`:
 * the theme, whether search is on, and an aux link to the homepage of the
 * project.
 *
 * @category printers
 * @since 0.1.0
 */
export const newConfigYml = (config: Config): string =>
  [
    `remote_theme: ${yamlScalar(config.theme)}`,
    "",
    "# Enable or disable the site search",
    `search_enabled: ${config.enableSearch}`,
    "",
    "# Aux links for the upper right navigation",
    "aux_links:",
    auxLink(homepageHeader(config), config.projectHomepage, "\n"),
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
 * The Jekyll site in the docs-ts format: a page for each module, the index
 * pages, and `_config.yml`. The renderer creates `_config.yml`, or updates
 * the file that exists.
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
