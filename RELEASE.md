# fp-ts-docs 1.2.1

This release fixes a mapped type that fp-ts-docs printed as invalid TypeScript. It also fixes unusual input that made version 1.2.0 very slow or stopped it. The public API does not change.

If you commit the generated docs, expect a change only in the mapped types that the first fix describes.

## Signatures

- The key of a mapped type stays together when it holds a union and a conditional type. Before, if the key did not fit on the line, fp-ts-docs put a `|` before `K in`, which is not valid TypeScript:

  ```ts
  // 1.2.0
  export type Getters = {
    [
      | K in keyof AVeryLongTypeName
      | AnotherLongTypeName as K extends string
      ? `get${K}`
      : never]: A
  }

  // 1.2.1
  export type Getters = {
    [K in keyof AVeryLongTypeName | AnotherLongTypeName as K extends string
      ? `get${K}`
      : never]: A
  }
  ```

- A signature with more than 500 conditional types prints as you wrote it, as a signature with more than 500 brackets already did. Before, 2,000 conditional types inside each other took about 1 GB of memory.

## Speed

- A curried function type such as `(a: A) => (b: B) => C` no longer takes twice as long for each parameter list. A type with 20 parameter lists took about 1 second, and now takes about 1 ms.
- Three kinds of text no longer slow fp-ts-docs down: a long run of blanks inside a doc comment, many backticks that do not close a code span, and a long line of code with many `/` and `[` characters. Each took 180 to 460 ms for 20,000 characters, and now takes less than 20 ms.

## Errors

- A template literal with thousands of templates inside each other no longer stops fp-ts-docs with `Maximum call stack size exceeded`.
- On Node 22 and 24, a configuration file or a `package.json` with an invalid value that nests thousands of levels deep stopped fp-ts-docs in the same way. Now you get an error message that says that the value nests too deep to show.

Full changelog: https://github.com/velocityzen/fp-ts-docs/compare/1.2.0...1.2.1
