---
title: Maybe.ts
nav_order: 3
parent: Modules
---

## Maybe overview

An optional value: `Some` holds one, `None` does not.

**Example**

```ts
import * as M from 'sample/lib/Maybe'

assert.deepStrictEqual(M.some(1), { _tag: 'Some', value: 1 })
```

Added in v1.0.0

---

<h2 class="text-delta">Table of contents</h2>

- [constructors](#constructors)
  - [none](#none)
  - [some](#some)
- [destructors](#destructors)
  - [getOrElse](#getorelse)
  - [~~fold~~](#fold)
- [mapping](#mapping)
  - [doubled](#doubled)
  - [map](#map)
- [model](#model)
  - [Box (class)](#box-class)
    - [of (static method)](#of-static-method)
    - [isSome (method)](#issome-method)
    - [kind (property)](#kind-property)
  - [Maybe (type alias)](#maybe-type-alias)
  - [None (interface)](#none-interface)
  - [Some (interface)](#some-interface)

---

# constructors

## none

**Signature**

```ts
export declare const none: Maybe<never>
```

Added in v1.0.0

## some

Wraps a value.

**Signature**

```ts
export declare const some: <A>(value: A) => Maybe<A>
```

**Example**

```ts
import { some } from 'sample/lib/Maybe'

assert.strictEqual(some(1)._tag, 'Some')
```

Added in v1.0.0

# destructors

## getOrElse

Reads the value or a default.

**Signature**

```ts
export declare function getOrElse<A>(onNone: () => A): (fa: Maybe<A>) => A
export declare function getOrElse<A>(fa: Maybe<A>, onNone: () => A): A
```

Added in v1.0.0

## ~~fold~~

Use `getOrElse`.

**Signature**

```ts
export declare const fold: typeof getOrElse
```

Added in v1.0.0

# mapping

## doubled

Doubles what is inside.

**Signature**

```ts
export declare function doubled(fa: Maybe<number>): Maybe<number>
```

**Example**

```ts
import { doubled, some } from 'sample/Maybe'

const result = await Promise.resolve(doubled(some(2)))
assert.deepStrictEqual(result, some(4))
```

Added in v1.1.0

## map

**Signature**

```ts
export declare const map: <A, B>(f: (a: A) => B) => (fa: Maybe<A>) => Maybe<B>
```

**Example**

```ts
import { map, some } from 'sample/Maybe'
import { pipe } from 'fp-ts/function'

assert.deepStrictEqual(pipe(some(1), map((n) => n + 1)), some(2))
```

Added in v1.0.0

# model

## Box (class)

A box around a `Maybe`.

**Signature**

```ts
export declare class Box<A> {
  constructor(readonly value: Maybe<A>)
}
```

**Example**

```ts
import { Box, some } from 'sample/Maybe'

assert.strictEqual(new Box(some(1)).isSome(), true)
```

Added in v1.0.0

### of (static method)

**Signature**

```ts
static of<A>(a: A): Box<A>
```

**Example**

```ts
import { Box } from 'sample'

assert.strictEqual(Box.of(1).isSome(), true)
```

Added in v1.0.0

### isSome (method)

**Signature**

```ts
isSome(): boolean
```

**Example**

```ts
import { Box } from 'sample'

assert.strictEqual(Box.empty().isSome(), false)
```

Added in v1.0.0

### kind (property)

**Signature**

```ts
readonly kind: 'Box'
```

Added in v1.0.0

## Maybe (type alias)

**Signature**

```ts
export type Maybe<A> = None | Some<A>
```

Added in v1.0.0

## None (interface)

**Signature**

```ts
export interface None {
  readonly _tag: 'None'
}
```

Added in v1.0.0

## Some (interface)

**Signature**

```ts
export interface Some<A> {
  readonly _tag: 'Some'
  readonly value: A
}
```

Added in v1.0.0
