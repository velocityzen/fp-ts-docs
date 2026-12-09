/**
 * @since 1.0.0
 */

/**
 * @example
 * import { inc } from 'failing-examples'
 *
 * assert.strictEqual(inc(1), 3)
 *
 * @since 1.0.0
 */
export const inc = (n: number): number => n + 1;

/**
 * @example
 * await new Promise(() => setInterval(() => {}, 1000))
 *
 * @example
 * import { inc } from 'failing-examples'
 *
 * Promise.resolve(inc(1)).then((n) => assert.strictEqual(n, 5))
 *
 * @since 1.0.0
 */
export const slow = 1;
