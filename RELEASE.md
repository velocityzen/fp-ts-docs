# fp-ts-docs 1.2.2

This release fixes how the HTML site reads code blocks that start with `~~~`. The public API, the Markdown pages and `api.json` do not change.

## Fixes

- A code block that starts with `~~~` can now have a backtick after the language, as in CommonMark. For example, this block now shows as TypeScript code:

  ```text
  ~~~ts title=`demo`
  const x = 1;
  ~~~
  ```

  Before, the HTML site showed the first line and the code as a paragraph. The last `~~~` then started a new code block, which took all the text after it.

- A long line of `~` characters with a backtick after them no longer makes fp-ts-docs very slow. A line of 3,875 characters took about 13 seconds, and now takes less than 1 ms.

Full changelog: https://github.com/velocityzen/fp-ts-docs/compare/1.2.1...1.2.2
