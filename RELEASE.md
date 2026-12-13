# fp-ts-docs 1.1.0

Deprecated declarations now tell the reader what to use instead. The HTML site and the Markdown pages show the text of a `@deprecated` tag, and `api.json` includes it. Version 1.0.0 left out that text.

```ts
/**
 * Same as [`toArrayPar`](#toarraypar).
 *
 * @deprecated Use [`toArrayPar`](#toarraypar). To be removed in 2.0.0.
 * @since 1.0.0
 */
```

## New features

- Markdown pages show the text of `@deprecated` under `**Deprecated**`, between the description and `**Signature**`. A `@deprecated` tag without text changes nothing, so those pages stay as docs-ts wrote them.
- In `api.json`, every module, declaration and class member has a `deprecation` field. Its value is the text of the tag, or `null`. The `schemaVersion` stays 1.
- `Model.Documentable` has a `deprecation` field, which is `None` when the tag has no text. The `deprecated` field does not change. If you build a `Documentable` without `Model.Documentable`, add `deprecation: O.none`.

## Fixes

- The HTML site now shows the text of `@deprecated`. Before, a deprecated declaration had only a badge and a struck-through name, so readers did not learn what to use instead. Now a "Deprecated" note under the description shows the text of the tag as Markdown, with its links and paragraphs.

Full changelog: https://github.com/velocityzen/fp-ts-docs/compare/1.0.0...1.1.0
