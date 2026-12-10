/**
 * Things, with shapes under two namespaces and fp-ts under a third.
 *
 * @since 1.0.0
 */
import type * as O from "fp-ts/lib/Option.js";
import type * as S from "./shapes.js";
import type { Shapes } from "./index.js";

/**
 * A thing of this module, named like the shape.
 *
 * @category model
 * @since 1.0.0
 */
export interface Thing {
  readonly name: string;
}

/**
 * Not fp-ts's `Option`.
 *
 * @category model
 * @since 1.0.0
 */
export interface Option {
  readonly enabled: boolean;
}

/**
 * A shape, a thing, and the shape again.
 *
 * @example
 * import type * as S from 'namespaces/things'
 *
 * declare const thing: S.Thing
 *
 * @category utils
 * @since 1.0.0
 */
export function pair(
  shape: S.Thing,
  thing: Thing,
  again: Shapes.Thing,
): O.Option<Option> {
  return shape.sides > 0 && thing.name !== "" && again.sides > 0
    ? { _tag: "Some", value: { enabled: true } }
    : { _tag: "None" };
}
