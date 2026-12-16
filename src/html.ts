/**
 * A static documentation site that does not need Jekyll. It has one page for
 * each module, at the same URL and with the same anchors as the Jekyll site
 * of docs-ts (`modules/Iterable.ts.html`). It also has a home page from
 * `docs/index.md` or the README, a module index, and a search index for the
 * browser. The search also works from `file://`.
 *
 * The renderer highlights signatures and examples when it builds the site.
 * Type names in signatures link to their documentation.
 *
 * @since 0.1.0
 */
import * as NodePath from "node:path";
import { fileURLToPath } from "node:url";
import * as O from "fp-ts/lib/Option.js";
import * as RTE from "fp-ts/lib/ReaderTaskEither.js";
import * as TE from "fp-ts/lib/TaskEither.js";
import { pipe } from "fp-ts/lib/function.js";
import type { Config } from "./config.ts";
import type { Environment, Renderer } from "./environment.ts";
import { File } from "./file-system.ts";
import { escapeHtml, highlight } from "./highlight.ts";
import { markdownToHtml } from "./markup.ts";
import * as M from "./model.ts";
import * as Outline from "./outline.ts";
import { formatSignature } from "./signature.ts";
import { slugger } from "./slug.ts";

// -------------------------------------------------------------------------------------
// site model
// -------------------------------------------------------------------------------------

type Member = M.Method | M.Property;

/** The anchors of a module page, as docs-ts's Markdown pages had them. */
interface Anchors {
  readonly overview: string;
  readonly categories: ReadonlyMap<string, string>;
  readonly items: ReadonlyMap<M.Printable | Member, string>;
}

interface ModulePage {
  readonly module: M.Module;
  readonly title: string;
  /** Relative to `outDir`, with `/`. */
  readonly path: string;
  readonly anchors: Anchors;
}

/** Where a type is documented. */
interface Target {
  readonly page: ModulePage;
  readonly anchor: string;
}

interface Site {
  readonly config: Config;
  readonly pages: ReadonlyArray<ModulePage>;
  /** Type names to the pages and anchors that document them. */
  readonly types: ReadonlyMap<string, ReadonlyArray<Target>>;
}

const stripStrike = (heading: string): string => heading.replace(/~~/g, "");

const anchors = (module: M.Module): Anchors => {
  const slugs = slugger();
  const overview = slugs.slug(
    stripStrike(
      Outline.headingText(module.name, module.deprecated, O.some("overview")),
    ),
  );
  const categories = new Map<string, string>();
  const items = new Map<M.Printable | Member, string>();
  for (const category of Outline.categories(module)) {
    categories.set(category.name, slugs.slug(category.name));
    for (const p of category.items) {
      items.set(p, slugs.slug(stripStrike(Outline.printableHeading(p))));
      if (p._tag === "Class") {
        for (const { kind, member } of Outline.classMembers(p)) {
          items.set(
            member,
            slugs.slug(
              stripStrike(
                Outline.headingText(
                  member.name,
                  member.deprecated,
                  O.some(`(${kind})`),
                ),
              ),
            ),
          );
        }
      }
    }
  }
  return { overview, categories, items };
};

const pageTitle = (module: M.Module): string =>
  module.path.join("/").replace(/\.d\.[cm]?ts$|\.[cm]?tsx?$/, "");

const site = (config: Config, modules: ReadonlyArray<M.Module>): Site => {
  const pages = Outline.navigation(modules).map(({ module }) => ({
    module,
    title: pageTitle(module),
    path: `modules/${module.path.join("/")}.html`,
    anchors: anchors(module),
  }));
  const types = new Map<string, Array<Target>>();
  for (const page of pages) {
    for (const p of [
      ...page.module.interfaces,
      ...page.module.typeAliases,
      ...page.module.classes,
    ]) {
      const anchor = page.anchors.items.get(p);
      if (anchor !== undefined)
        types.set(p.name, [...(types.get(p.name) ?? []), { page, anchor }]);
    }
  }
  return { config, pages, types };
};

/** A link from one page of the site to another, relative. */
const relative = (from: string, to: string): string => {
  const path = NodePath.posix.relative(NodePath.posix.dirname(from), to);
  return path === "" ? NodePath.posix.basename(to) : path;
};

const rootOf = (path: string): string =>
  "../".repeat(path.split("/").length - 1);

/**
 * Where a type name links to. `qualifier` is the namespace the name is written
 * under: `M` in `M.Module`.
 */
type Link = (name: string, qualifier?: string) => O.Option<string>;

const findTarget = (
  targets: ReadonlyArray<Target>,
  from: ModulePage,
  qualifier: string | undefined,
): Target | undefined => {
  if (qualifier === undefined)
    return (
      targets.find((t) => t.page === from) ??
      (targets.length === 1 ? targets[0] : undefined)
    );
  // Only a namespace of the library's own: `O.Option` from a package stays
  // unlinked, whatever the library calls its own types.
  const module = from.module.namespaces
    .find((n) => n.name === qualifier)
    ?.target.join("/");
  return module === undefined
    ? undefined
    : targets.find((t) => t.page.module.path.join("/") === module);
};

const typeLink =
  (s: Site, from: ModulePage): Link =>
  (name, qualifier) => {
    const target = findTarget(s.types.get(name) ?? [], from, qualifier);
    return target === undefined
      ? O.none
      : O.some(
          target.page === from
            ? `#${target.anchor}`
            : `${relative(from.path, target.page.path)}#${target.anchor}`,
        );
  };

// -------------------------------------------------------------------------------------
// fragments
// -------------------------------------------------------------------------------------

const isTypeScript = (language: string): boolean =>
  [
    "",
    "ts",
    "typescript",
    "tsx",
    "js",
    "javascript",
    "jsx",
    "mjs",
    "cjs",
  ].includes(language);

/**
 * Examples, and code in descriptions, import modules under names of their
 * own, so a qualified name there is not looked up in the module's namespaces.
 */
const unqualified =
  (link: Link): Link =>
  (name, qualifier) =>
    qualifier === undefined ? link(name) : O.none;

/** Where the relative targets of links and images in the Markdown of a page point. */
interface Targets {
  readonly link: (url: string) => string;
  readonly image: (url: string) => string;
}

/** A `.md` page of the site is the `.html` page next to it. */
const sitePage = (url: string): string => url.replace(/\.md(#|$)/, ".html$1");

/** The targets of a page of the site. */
const SITE: Targets = { link: sitePage, image: sitePage };

/**
 * Where a host serves the files under a source URL as they are, not in a
 * viewer page. The rules: on GitHub, `user/repo/blob/` becomes
 * `user/repo/raw/`. On Bitbucket, `user/repo/src/` becomes `user/repo/raw/`.
 * On GitLab, on any host, `/-/blob/` becomes `/-/raw/`.
 */
const RAW: ReadonlyArray<RegExp> = [
  /^(https?:\/\/github\.com\/[^/?#]+\/[^/?#]+\/)blob(?=\/)/i,
  /^(https?:\/\/bitbucket\.org\/[^/?#]+\/[^/?#]+\/)src(?=\/)/i,
  /^(https?:\/\/[^/?#]+\/(?:[^/?#]+\/)+?-\/)blob(?=\/)/i,
];

/** The raw file address of a source URL, by the first rule of `RAW` that matches. Any other source URL stays as it is. */
const rawUrl = (sourceUrl: string): string => {
  const rule = RAW.find((r) => r.test(sourceUrl));
  return rule === undefined ? sourceUrl : sourceUrl.replace(rule, "$1raw");
};

/** A URL with a scheme, a `#fragment`, or a path from the root. */
const NOT_RELATIVE = /^[a-z][a-z\d+.-]*:|^#|^\//i;

/**
 * Markdown as HTML. Each relative target of a link or an image goes through
 * `targets`. A link in code is text, so it stays as it is.
 */
const prose = (
  markdown: string,
  headingOffset: number,
  link?: Link,
  targets: Targets = SITE,
): string =>
  `<div class="prose">${markdownToHtml(markdown, {
    headingOffset,
    code: (source, language) =>
      isTypeScript(language)
        ? highlight(source, link === undefined ? {} : { link })
        : escapeHtml(source),
    href: (url) => (NOT_RELATIVE.test(url) ? url : targets.link(url)),
    src: (url) => (NOT_RELATIVE.test(url) ? url : targets.image(url)),
  })}</div>`;

const codeBlock = (code: string, className: string, link?: Link): string =>
  `<pre class="code ${className}"><code>${highlight(code, link === undefined ? {} : { link })}</code></pre>`;

const sourceLink = (config: Config, location: O.Option<M.Location>): string =>
  pipe(
    O.Do,
    O.apS("base", config.sourceUrl),
    O.apS("location", location),
    O.match(
      () => "",
      ({ base, location }) =>
        `<a class="source" href="${escapeHtml(`${base}${location.file}#L${location.line}`)}" title="View source">source</a>`,
    ),
  );

const since = (d: M.Documentable): string =>
  pipe(
    d.since,
    O.match(
      () => "",
      (version) =>
        `<span class="since" title="Added in v${escapeHtml(version)}">v${escapeHtml(version)}</span>`,
    ),
  );

const deprecatedBadge = (d: M.Documentable): string =>
  d.deprecated ? '<span class="badge deprecated">deprecated</span>' : "";

/** What the `@deprecated` tag says, as a note under the description. */
const deprecationNote = (
  d: M.Documentable,
  headingOffset: number,
  link: Link,
): string =>
  pipe(
    d.deprecation,
    O.match(
      () => "",
      (text) =>
        `<div class="deprecation" role="note"><div class="deprecation-title">Deprecated</div>${prose(text, headingOffset, link)}</div>`,
    ),
  );

const exampleBlocks = (d: M.Documentable, link: Link): string =>
  d.examples.length === 0
    ? ""
    : `<div class="examples">${d.examples
        .map(
          (example, i) =>
            `<figure class="example"><figcaption>Example${d.examples.length > 1 ? ` ${i + 1}` : ""}</figcaption>${codeBlock(example, "example-code", link)}</figure>`,
        )
        .join("")}</div>`;

const kindLabel = (p: M.Printable): string => {
  switch (p._tag) {
    case "Class":
      return "class";
    case "Constant":
      return "constant";
    case "Export":
      return "export";
    case "Function":
      return "function";
    case "Interface":
      return "interface";
    case "TypeAlias":
      return "type";
  }
};

interface Rendering {
  readonly site: Site;
  readonly page: ModulePage;
  readonly format: (signature: string) => string;
  readonly link: Link;
}

const declaration = (
  r: Rendering,
  d: M.Printable | Member,
  kind: string,
  level: 3 | 4,
  members: string,
): string => {
  const id = r.page.anchors.items.get(d) ?? "";
  const name = escapeHtml(d.name);
  return [
    `<article class="decl${d.deprecated ? " is-deprecated" : ""}" id="${escapeHtml(id)}" data-kind="${escapeHtml(kind)}">`,
    `<header class="decl-header">`,
    `<h${level} class="decl-name"><a class="anchor" href="#${escapeHtml(id)}" aria-label="Link to ${name}">#</a><code>${name}</code></h${level}>`,
    `<span class="kind kind-${escapeHtml(kind.replace(/ /g, "-"))}">${escapeHtml(kind)}</span>`,
    deprecatedBadge(d),
    `<span class="spacer"></span>`,
    since(d),
    sourceLink(r.site.config, d.location),
    `</header>`,
    pipe(
      d.description,
      O.match(
        () => "",
        (description) => prose(description, level + 1, unqualified(r.link)),
      ),
    ),
    deprecationNote(d, level + 1, unqualified(r.link)),
    codeBlock(
      Outline.signaturesOf(d).map(r.format).join("\n"),
      "signature",
      r.link,
    ),
    exampleBlocks(d, unqualified(r.link)),
    members,
    `</article>`,
  ].join("");
};

const printable = (r: Rendering, p: M.Printable): string => {
  const members =
    p._tag === "Class" && Outline.classMembers(p).length > 0
      ? `<div class="members">${Outline.classMembers(p)
          .map(({ kind, member }) => declaration(r, member, kind, 4, ""))
          .join("")}</div>`
      : "";
  return declaration(r, p, kindLabel(p), 3, members);
};

// -------------------------------------------------------------------------------------
// pages
// -------------------------------------------------------------------------------------

interface Layout {
  readonly title: string;
  readonly description: string;
  /** Relative to `outDir`. */
  readonly path: string;
  readonly current: O.Option<ModulePage>;
  readonly content: string;
  readonly toc: string;
}

const sidebar = (s: Site, layout: Layout): string => {
  const root = rootOf(layout.path);
  const items = s.pages
    .map((page) => {
      const current = O.exists((c: ModulePage) => c === page)(layout.current);
      return `<li><a href="${escapeHtml(root + page.path)}"${current ? ' aria-current="page"' : ""}>${escapeHtml(page.title)}</a></li>`;
    })
    .join("");
  const link = (path: string, text: string) =>
    `<a class="nav-link" href="${escapeHtml(root + path)}"${layout.path === path ? ' aria-current="page"' : ""}>${text}</a>`;
  return `<nav class="sidebar-nav" aria-label="Modules">${link("index.html", "Home")}${link("modules/index.html", "Modules")}<ul class="module-list">${items}</ul></nav>`;
};

const homepageLink = (config: Config): string =>
  config.projectHomepage === ""
    ? ""
    : `<a class="topbar-link" href="${escapeHtml(config.projectHomepage)}">${
        /github\.com/i.test(config.projectHomepage) ? "GitHub" : "Homepage"
      }</a>`;

const layout = (s: Site, l: Layout): string => {
  const root = rootOf(l.path);
  const { config } = s;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="fp-ts-docs">
<title>${escapeHtml(l.title === config.projectName ? l.title : `${l.title} · ${config.projectName}`)}</title>
<meta name="description" content="${escapeHtml(l.description)}">
<link rel="stylesheet" href="${root}assets/style.css">
<script>try{var t=localStorage.getItem("fp-ts-docs-theme");if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
${config.enableSearch ? `<script defer src="${root}assets/search-index.js"></script>\n` : ""}<script defer src="${root}assets/app.js"></script>
</head>
<body data-root="${escapeHtml(root)}">
<a class="skip-link" href="#content">Skip to content</a>
<header class="topbar">
<button class="icon-button menu-toggle" type="button" aria-label="Toggle navigation" aria-expanded="false"><span></span></button>
<a class="brand" href="${root}index.html">${escapeHtml(config.projectName)}</a>
${config.enableSearch ? '<button class="search-trigger" type="button" aria-label="Search"><span>Search</span><kbd>/</kbd></button>' : '<span class="topbar-space"></span>'}
<nav class="topbar-links">${homepageLink(config)}<button class="icon-button theme-toggle" type="button" aria-label="Toggle color theme" title="Toggle color theme"></button></nav>
</header>
<div class="layout">
<aside class="sidebar">${sidebar(s, l)}</aside>
<main id="content" class="content">${l.content}</main>
<aside class="toc">${l.toc}</aside>
</div>
${
  config.enableSearch
    ? `<div class="search" hidden><div class="search-backdrop"></div><div class="search-panel" role="dialog" aria-modal="true" aria-label="Search">
<input class="search-input" type="search" placeholder="Search the API" autocomplete="off" spellcheck="false" aria-label="Search the API">
<ul class="search-results" role="listbox"></ul>
<div class="search-help"><kbd>↑</kbd><kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</div>
</div></div>\n`
    : ""
}<footer class="footer">Generated by <a href="https://github.com/velocityzen/fp-ts-docs">fp-ts-docs</a></footer>
</body>
</html>
`;
};

const firstSentence = (markdown: string): string => {
  const text = markdown
    .split(/\n\s*\n/)[0]
    ?.replace(/```[\s\S]*?```/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text === undefined
    ? ""
    : (/^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text);
};

const tocList = (page: ModulePage): string => {
  const categories = Outline.categories(page.module);
  if (categories.length === 0) return "";
  const items = categories
    .map((category) => {
      const id = page.anchors.categories.get(category.name) ?? "";
      const children = category.items
        .map((p) => {
          const anchor = page.anchors.items.get(p) ?? "";
          return `<li><a href="#${escapeHtml(anchor)}"${p.deprecated ? ' class="is-deprecated"' : ""}>${escapeHtml(p.name)}</a></li>`;
        })
        .join("");
      return `<li><a class="toc-category" href="#${escapeHtml(id)}">${escapeHtml(category.name)}</a><ul>${children}</ul></li>`;
    })
    .join("");
  return `<nav class="toc-nav" aria-label="On this page"><div class="toc-title">On this page</div><ul>${items}</ul></nav>`;
};

const modulePage = (s: Site, page: ModulePage): string => {
  const { module } = page;
  const link = typeLink(s, page);
  const r: Rendering = {
    site: s,
    page,
    format: formatSignature({
      printWidth: s.config.printWidth,
      singleQuote: s.config.singleQuote,
    }),
    link,
  };
  const categories = Outline.categories(module)
    .map((category) => {
      const id = page.anchors.categories.get(category.name) ?? "";
      return `<section class="category" id="${escapeHtml(id)}"><h2 class="category-title"><a href="#${escapeHtml(id)}">${escapeHtml(category.name)}</a></h2>${category.items
        .map((p) => printable(r, p))
        .join("")}</section>`;
    })
    .join("");
  const content = [
    `<article class="module">`,
    `<header class="module-header">`,
    `<div class="eyebrow">Module</div>`,
    `<h1 id="${escapeHtml(page.anchors.overview)}">${escapeHtml(page.title)}</h1>`,
    `<div class="module-meta">${since(module)}${deprecatedBadge(module)}${sourceLink(s.config, module.location)}</div>`,
    pipe(
      module.description,
      O.match(
        () => "",
        (description) => prose(description, 2, unqualified(link)),
      ),
    ),
    deprecationNote(module, 2, unqualified(link)),
    exampleBlocks(module, unqualified(link)),
    `</header>`,
    categories,
    `</article>`,
  ].join("");
  const description = pipe(
    module.description,
    O.map(firstSentence),
    O.getOrElse(() => `${page.title} module`),
  );
  return layout(s, {
    title: page.title,
    description,
    path: page.path,
    current: O.some(page),
    content,
    toc: tocList(page),
  });
};

const modulesIndex = (s: Site): string => {
  const rows = s.pages
    .map((page) => {
      const description = pipe(
        page.module.description,
        O.map(firstSentence),
        O.getOrElse(() => ""),
      );
      return `<li class="module-card"><a href="${escapeHtml(relative("modules/index.html", page.path))}"><span class="module-card-title">${escapeHtml(page.title)}</span>${since(page.module)}</a>${
        description === "" ? "" : `<p>${escapeHtml(description)}</p>`
      }</li>`;
    })
    .join("");
  return layout(s, {
    title: "Modules",
    description: `The modules of ${s.config.projectName}`,
    path: "modules/index.html",
    current: O.none,
    content: `<header class="module-header"><h1>Modules</h1></header><ul class="module-cards">${rows}</ul>`,
    toc: "",
  });
};

/**
 * The Markdown after Jekyll's front matter: a `---` line at the start, up to
 * the next `---` line. Empty front matter is two `---` lines.
 */
const stripFrontMatter = (markdown: string): string =>
  markdown.replace(
    /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)??---[ \t]*(?:\r?\n|$)/,
    "",
  );

/** The Markdown of the home page, and where its relative links and images point. */
interface Home {
  readonly markdown: string;
  readonly targets: Targets;
}

const homePage = (s: Site, home: O.Option<Home>): string =>
  layout(s, {
    title: s.config.projectName,
    description: pipe(
      home,
      O.map(({ markdown }) => firstSentence(markdown)),
      O.getOrElse(() => `${s.config.projectName} documentation`),
    ),
    path: "index.html",
    current: O.none,
    content: pipe(
      home,
      O.match(
        () =>
          `<header class="module-header"><h1>${escapeHtml(s.config.projectName)}</h1></header>`,
        ({ markdown, targets }) => prose(markdown, 1, undefined, targets),
      ),
    ),
    toc: "",
  });

// -------------------------------------------------------------------------------------
// search
// -------------------------------------------------------------------------------------

/**
 * One item that the search can find: a module or a declaration.
 *
 * @category model
 * @since 0.1.0
 */
export interface SearchEntry {
  /** The name. */
  readonly n: string;
  /** The kind. */
  readonly k: string;
  /** The title of the module. */
  readonly m: string;
  /** The URL, relative to the site root. */
  readonly u: string;
  /** The first sentence of the description. */
  readonly d: string;
  /** Marks a deprecated item. */
  readonly x?: 1;
}

const searchEntries = (s: Site): ReadonlyArray<SearchEntry> =>
  s.pages.flatMap((page) => {
    const describe = (d: M.Documentable) =>
      pipe(
        d.description,
        O.map(firstSentence),
        O.getOrElse(() => ""),
      );
    const entry = (
      d: M.Documentable,
      name: string,
      kind: string,
      anchor: string,
    ): SearchEntry => ({
      n: name,
      k: kind,
      m: page.title,
      u: `${page.path}#${anchor}`,
      d: describe(d),
      ...(d.deprecated ? { x: 1 as const } : {}),
    });
    return [
      {
        n: page.title,
        k: "module",
        m: page.title,
        u: page.path,
        d: describe(page.module),
      },
      ...M.printables(page.module).flatMap((p) => [
        entry(p, p.name, kindLabel(p), page.anchors.items.get(p) ?? ""),
        ...(p._tag === "Class"
          ? Outline.classMembers(p).map(({ kind, member }) =>
              entry(
                member,
                `${p.name}.${member.name}`,
                kind,
                page.anchors.items.get(member) ?? "",
              ),
            )
          : []),
      ]),
    ];
  });

/**
 * The search index as a script, so that the search also works from `file://`.
 *
 * @category printers
 * @since 0.1.0
 */
export const searchIndexScript = (
  entries: ReadonlyArray<SearchEntry>,
): string =>
  `window.FP_TS_DOCS_SEARCH=${JSON.stringify(entries).replace(/</g, "\\u003c")};\n`;

// -------------------------------------------------------------------------------------
// renderer
// -------------------------------------------------------------------------------------

/** The theme's files, shipped next to `dist`. */
const themeDirectory = fileURLToPath(new URL("../theme/", import.meta.url));

const THEME_FILES = ["style.css", "app.js"] as const;

const readOptional =
  (path: string): RTE.ReaderTaskEither<Environment, string, O.Option<string>> =>
  ({ fileSystem }) =>
    pipe(
      fileSystem.exists(path),
      TE.chain((exists) =>
        exists
          ? pipe(fileSystem.readFile(path), TE.map(O.some))
          : TE.right(O.none),
      ),
    );

/**
 * The home page: `docs/index.md` when it says more than its front matter,
 * else the README. The links and images of the README are relative to the
 * package in the repository. With a source URL, a link points there, and an
 * image points at the raw file.
 */
const homeSource: RTE.ReaderTaskEither<Environment, string, O.Option<Home>> = (
  env,
) =>
  pipe(
    readOptional(NodePath.resolve(env.cwd, env.config.outDir, "index.md"))(env),
    TE.map(O.map(stripFrontMatter)),
    TE.map(O.filter((text) => text.trim() !== "")),
    TE.chain(
      O.match(
        () =>
          pipe(
            readOptional(NodePath.join(env.cwd, "README.md"))(env),
            TE.map(
              O.map((markdown): Home => ({
                markdown,
                targets: pipe(
                  env.config.sourceUrl,
                  O.match(
                    () => SITE,
                    (base): Targets => {
                      const under = (prefix: string) => (url: string) =>
                        `${prefix}${url.replace(/^\.\//, "")}`;
                      return { link: under(base), image: under(rawUrl(base)) };
                    },
                  ),
                ),
              })),
            ),
          ),
        (markdown) => TE.right(O.some<Home>({ markdown, targets: SITE })),
      ),
    ),
  );

/**
 * The HTML site: the module pages, the home page, the module index, the search
 * index and the assets of the theme.
 *
 * @category renderers
 * @since 0.1.0
 */
export const renderer: Renderer = {
  name: "html",
  render: (modules) => (env) => {
    const { config, cwd, fileSystem } = env;
    const out = (path: string) =>
      NodePath.resolve(cwd, config.outDir, ...path.split("/"));
    const s = site(config, modules);
    return pipe(
      THEME_FILES,
      TE.traverseArray((name) =>
        pipe(
          fileSystem.readFile(NodePath.join(themeDirectory, name)),
          TE.map((content) => File(out(`assets/${name}`), content, true)),
        ),
      ),
      TE.bindTo("assets"),
      TE.bind("home", () => homeSource(env)),
      TE.map(({ assets, home }) => ({
        clean: [
          NodePath.posix.join(
            config.outDir.replace(/\\/g, "/"),
            "modules",
            "**",
            "*.html",
          ),
        ],
        files: [
          ...assets,
          File(out("index.html"), homePage(s, home), true),
          File(out("modules/index.html"), modulesIndex(s), true),
          ...s.pages.map((page) =>
            File(out(page.path), modulePage(s, page), true),
          ),
          ...(config.enableSearch
            ? [
                File(
                  out("assets/search-index.js"),
                  searchIndexScript(searchEntries(s)),
                  true,
                ),
              ]
            : []),
          ...(config.outputs.includes("markdown")
            ? []
            : [File(out(".nojekyll"), "", true)]),
        ],
      })),
    );
  },
};
