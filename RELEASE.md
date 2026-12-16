# fp-ts-docs 1.2.0

The generated pages are now closer to what docs-ts and GitHub show. Signatures have the same layout as in Prettier 2, which docs-ts uses. When the HTML site uses your README as its home page, the links and images of the README now work. New tests found more bugs, and this release fixes them. The public API does not change.

If you commit the generated docs, expect changes in the signatures when you next run fp-ts-docs.

## Signatures

fp-ts-docs now breaks a long signature over lines as Prettier 2.8.8 does with the options of docs-ts. At width 120, version 1.1.0 gave the Prettier 2 layout to 3086 of 3304 real signatures. Now all 3301 signatures that Prettier 2 can parse match it at widths 120, 80 and 60.

- A conditional type puts each `?` and `:` branch on a line of its own.
- An intersection breaks after each `&` before a member that is not an object type.
- If `type A<B> =` fits on the first line, a type alias keeps it there. A right side that does not fit after `=` moves to the next line.
- An interface puts `extends` on a line of its own. A class puts each `implements` clause on a line of its own.
- If an object, a tuple, an array, a pattern or a union in parentheses fits on one line, it stays on one line.
- A lone object type argument starts on the line of its `<`, as in `Option<{`.
- If the body of an interface, a class, a namespace or an enum is not empty, it always breaks.
- Numbers print in lower case without extra zeros. Property names lose the quotes that they do not need.
- Broken patterns, object literals, array literals and enum bodies keep a trailing comma.

## README home page

If `docs/index.md` does not exist or holds only front matter, the HTML site uses your README as `index.html`. When `sourceUrl` is set, fp-ts-docs points the relative links and images of the README to your repository. A GitHub or GitLab repository in `package.json` sets `sourceUrl` by default.

- The Markdown renderer now rewrites the links, so links in code stay as written. Reference links and links in angle brackets now work. A blank in the source URL no longer breaks a link.
- Relative images load from the raw file address, not from the file viewer page. On GitHub `blob/` becomes `raw/`, on Bitbucket `src/` becomes `raw/`, and on GitLab `/-/blob/` becomes `/-/raw/`.
- HTML in the README gets the same rewrite: the `href` of `a` tags, and the `src` and `srcset` of `img` and `source` tags. So a centered logo or a `<picture>` for dark mode now loads.
- A `docs/index.md` that holds only empty front matter, two `---` lines, now shows the README. Before, it hid the README.

## Repository addresses

fp-ts-docs reads the `repository` field of `package.json` for the default `projectHomepage` and `sourceUrl`. It now reads more forms of address.

- The address of a page names its repository. `https://github.com/a/b/tree/x` names `a/b`. Before, the source links went to `https://github.com/a/b/tree/x/blob/HEAD/`, which does not exist.
- On GitHub and Bitbucket the repository is `user/repo`. On GitLab the repository can be in subgroups, and its path ends before a `-` segment.
- An address with a port, `git+ssh://git@github.com:user/repo.git` as npm writes it, and an IPv6 host now work. The host name can be in any letter case.
- An address with a blank, a backslash, or a `.` or `..` segment names no repository. A `repository.directory` outside the repository gives no source links.

## Fixes

- Nested emphasis and links in doc comments render as on GitHub. Before, the HTML site showed the asterisks of `` **`partition` splits one read in two.** `` and of `*a **b** c*`.
- Text with many brackets rendered slowly. Inputs of 20,000 characters took 150 to 460 ms, and now take 1 to 4 ms.
- An index signature without a type, such as `{ [k: string] }`, made TypeScript throw and stopped fp-ts-docs. Now fp-ts-docs reports the declaration with the other errors of the module, for example: `Unable to print the type of src/Module.ts#map (line 7): TypeScript failed with "Debug Failure."`
- If an example reads the variable `assert` and does not declare it, fp-ts-docs imports `node:assert` into the example. In other cases, it adds no import. The word `assert` in a comment, a string or a property name does not count. A `var assert` in a block counts as a declaration.
- In examples, fp-ts-docs changes only module names to point to `srcDir`: in imports, exports, `import()`, import types and `require()`. Text in comments and in other strings stays as written.
- A value and a type with the same name can both have examples. Error messages now give each example its own label.
- A signature or an example that holds three backticks no longer ends its code block early in a Markdown page.
- A file, project or theme name with a line break or a control character now goes in double quotes with escapes. Before, a file named `a\n---\nb.ts` ended the front matter of its page early.
- A module title that YAML reads in a different way now goes in single quotes, so the front matter stays valid YAML.
- A declaration in a category named `__proto__` no longer disappears from the pages.
- In `_config.yml`, a `$` in a value stays as written. fp-ts-docs keeps CRLF line ends, and updates the project link for any project name, also one with blanks and quotes.
- Modules whose paths differ only in letter case, such as `Foo.ts` and `foo.ts`, have a fixed order. Before, the order depended on the order in which fp-ts-docs read the files.
- Module names drop `.d.mts` and `.d.cts` in full. Before, `index.d.mts` became `index.d`.
- `exclude` ignores every leading `./` on a path and a glob, as in `././src/internal.ts`. Before, it ignored only the first one.
- Formatted signatures stay valid TypeScript. They keep commas in patterns and enum bodies, holes in array patterns and a `;` before a comment. Line ends are LF.
- In the library API, a configuration key set to `undefined` is the same as a missing key. For example, an `overrides` key of `Docs.generate` set to `undefined` keeps the value of the configuration file.

## Documentation

- The README, the release notes and the API reference now use plain English, based on ASD-STE100.
- Two doc comments now match the code. If fp-ts-docs runs in the project directory, examples run in worker threads. In other cases, each example runs in a Node process. If `enforceExamples` is `false`, the examples rule does not apply.

Full changelog: https://github.com/velocityzen/fp-ts-docs/compare/1.1.0...1.2.0
