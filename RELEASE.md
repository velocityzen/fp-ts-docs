# fp-ts-docs 1.1.0

Deprecated declarations now say what to use instead. The text of a
`@deprecated` tag is shown on the HTML site and the Markdown pages, and
`api.json` includes it. In 1.0.0 that text was left out.

```ts
/**
 * Same as [`toArrayPar`](#toarraypar).
 *
 * @deprecated Use [`toArrayPar`](#toarraypar). To be removed in 2.0.0.
 * @since 1.0.0
 */
```

## ✨ New Features

- **Markdown pages show what `@deprecated` says**, under **Deprecated**,
  between the description and **Signature**. A `@deprecated` tag with no text
  changes nothing, so those pages stay as docs-ts wrote them.
- **`api.json` and the documentation model include the text.** Every module,
  declaration and class member in `api.json` has `deprecation`: the tag's text,
  or `null`. Its `schemaVersion` stays 1. `Model.Documentable` has
  `deprecation`, which is `None` when the tag has no text, and `deprecated` is
  unchanged. If you build a `Documentable` by hand rather than with
  `Model.Documentable`, add `deprecation: O.none`.

## 🐛 Fixes

- **The HTML site left out what `@deprecated` says.** A deprecated
  declaration had a badge and a struck-through name, so readers never learned
  what to use instead. Now a "Deprecated" note under the description shows the
  tag's text as Markdown, with its links and paragraphs.

**Full changelog:**
https://github.com/velocityzen/fp-ts-docs/compare/1.0.0...1.1.0
