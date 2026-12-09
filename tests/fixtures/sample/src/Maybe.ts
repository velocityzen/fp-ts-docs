/**
 * An optional value: `Some` holds one, `None` does not.
 *
 * @example
 * import * as M from 'sample/lib/Maybe'
 *
 * assert.deepStrictEqual(M.some(1), { _tag: 'Some', value: 1 })
 *
 * @since 1.0.0
 */
import { pipe } from "fp-ts/function";
import { double } from "./internal.js";

/**
 * @category model
 * @since 1.0.0
 */
export interface None {
  readonly _tag: "None";
}

/**
 * @category model
 * @since 1.0.0
 */
export interface Some<A> {
  readonly _tag: "Some";
  readonly value: A;
}

/**
 * @category model
 * @since 1.0.0
 */
export type Maybe<A> = None | Some<A>;

/**
 * @category constructors
 * @since 1.0.0
 */
export const none: Maybe<never> = { _tag: "None" };

/**
 * Wraps a value.
 *
 * @example
 * import { some } from 'sample/lib/Maybe'
 *
 * assert.strictEqual(some(1)._tag, 'Some')
 *
 * @category constructors
 * @since 1.0.0
 */
export const some = <A>(value: A): Maybe<A> => ({ _tag: "Some", value });

/**
 * @example
 * import { map, some } from 'sample/Maybe'
 * import { pipe } from 'fp-ts/function'
 *
 * assert.deepStrictEqual(pipe(some(1), map((n) => n + 1)), some(2))
 *
 * @category mapping
 * @since 1.0.0
 */
export const map =
  <A, B>(f: (a: A) => B) =>
  (fa: Maybe<A>): Maybe<B> =>
    fa._tag === "None" ? fa : some(f(fa.value));

/**
 * Doubles what is inside.
 *
 * @example
 * import { doubled, some } from 'sample/Maybe'
 *
 * const result = await Promise.resolve(doubled(some(2)))
 * assert.deepStrictEqual(result, some(4))
 *
 * @category mapping
 * @since 1.1.0
 */
export function doubled(fa: Maybe<number>) {
  return pipe(fa, map(double));
}

/**
 * Reads the value or a default.
 *
 * @category destructors
 * @since 1.0.0
 */
export function getOrElse<A>(onNone: () => A): (fa: Maybe<A>) => A;
export function getOrElse<A>(fa: Maybe<A>, onNone: () => A): A;
export function getOrElse<A>(a: (() => A) | Maybe<A>, b?: () => A): A | ((fa: Maybe<A>) => A) {
  if (typeof a === "function") return (fa: Maybe<A>) => (fa._tag === "Some" ? fa.value : a());
  return a._tag === "Some" ? a.value : (b as () => A)();
}

/**
 * Use `getOrElse`.
 *
 * @category destructors
 * @since 1.0.0
 * @deprecated
 */
export const fold = getOrElse;

/**
 * A box around a `Maybe`.
 *
 * @example
 * import { Box, some } from 'sample/Maybe'
 *
 * assert.strictEqual(new Box(some(1)).isSome(), true)
 *
 * @category model
 * @since 1.0.0
 */
export class Box<A> {
  /**
   * @since 1.0.0
   */
  static empty = <A>(): Box<A> => new Box(none);

  /**
   * @example
   * import { Box } from 'sample'
   *
   * assert.strictEqual(Box.of(1).isSome(), true)
   *
   * @since 1.0.0
   */
  static of<A>(a: A): Box<A> {
    return new Box(some(a));
  }

  /**
   * @since 1.0.0
   */
  readonly kind = "Box";

  private secret = 1;

  constructor(readonly value: Maybe<A>) {}

  /**
   * @example
   * import { Box } from 'sample'
   *
   * assert.strictEqual(Box.empty().isSome(), false)
   *
   * @since 1.0.0
   */
  isSome(): boolean {
    return this.value._tag === "Some" && this.secret > 0;
  }
}
