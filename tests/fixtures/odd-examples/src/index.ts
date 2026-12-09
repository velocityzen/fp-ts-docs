/**
 * Examples that end in ways other than an error: an exit code, a thrown
 * value that is not an error, a throw after the module finished, and lots of
 * output.
 *
 * @since 1.0.0
 */

/**
 * @example
 * process.exit(3)
 *
 * @example
 * process.exitCode = 2
 *
 * @example
 * throw 42
 *
 * @example
 * setTimeout(() => {
 *   throw new RangeError('late')
 * }, 10)
 *
 * @example
 * console.log('x'.repeat(1 << 20))
 * console.error('noise')
 *
 * @since 1.0.0
 */
export const odd = 1;
