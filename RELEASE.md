fp-ts-docs 0.1.1 fixes signatures that broke a line that fit, and ships its
license file.

It is also fp-ts-docs' first release on GitHub. fp-ts-docs generates
documentation for TypeScript libraries, and is a maintained successor to
[docs-ts](https://github.com/gcanti/docs-ts): it reads the same
`docs-ts.json`, understands the same tags and writes Markdown at the same
URLs, so switching is a change to one `devDependency`. The
[migration guide](https://github.com/velocityzen/fp-ts-docs#migrating-from-docs-ts)
lists what changes in your pages.

## Fixed

- **Signatures broke lines that fit.** When the text before a broken bracket
  broke a group of its own, every line of that group left room for the
  bracket, and lost a column for each bracket or comma that came after it.
  Now only the line the bracket follows leaves room for it.

## Changed

- The package ships its MIT `LICENSE`, and `package.json` links the
  repository, the issues and the README.
- The README installs fp-ts-docs from npm.

## Development

- CI type-checks, lints, checks the formatting, builds and tests on Node.js
  22, 24 and 26. It checks the package with publint and Are the Types Wrong,
  then runs the built command line on a sample library. The property tests
  and fuzzers also run nightly, with more cases.
- `npm run release` publishes with release-it, and creates the GitHub
  release from `RELEASE.md`.

**Full changelog:**
https://github.com/velocityzen/fp-ts-docs/compare/a8151c1...0.1.1
