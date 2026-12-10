/**
 * Folds, old and new.
 *
 * @since 1.0.0
 */

/**
 * Collects the values, `limit` at a time.
 *
 * @category folding
 * @since 1.0.0
 */
export const toArrayPar = (limit: number): ReadonlyArray<number> => [limit];

/**
 * Same as [`toArrayPar`](#toarraypar).
 *
 * @deprecated Use [`toArrayPar`](#toarraypar). Kept as an alias, to be removed in 2.0.0.
 * @category folding
 * @since 1.0.0
 */
export const toArrayLimited = toArrayPar;

/**
 * Says nothing about what replaces it.
 *
 * @deprecated
 * @category folding
 * @since 1.0.0
 */
export const toList = toArrayPar;

/**
 * A fold you can keep.
 *
 * @category model
 * @since 1.0.0
 */
export class Fold {
  /**
   * The values, in order.
   *
   * @deprecated Read `values` instead.
   *
   * It goes in 2.0.0.
   * @since 1.0.0
   */
  all(): ReadonlyArray<number> {
    return this.values;
  }

  /**
   * @since 1.0.0
   */
  readonly values: ReadonlyArray<number> = [];
}
