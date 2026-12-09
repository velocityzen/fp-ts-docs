/**
 * Heading anchors, as GitHub and Jekyll's kramdown make them, so links into
 * the old docs-ts pages keep working.
 *
 * @since 0.1.0
 */

/**
 * The anchor for a heading: lower case, punctuation removed, spaces turned
 * into `-`.
 *
 * @category slugs
 * @since 0.1.0
 */
export const slug = (heading: string): string =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");

/**
 * Makes anchors unique within a page: the second `apply` becomes `apply-1`.
 *
 * @category model
 * @since 0.1.0
 */
export interface Slugger {
  readonly slug: (heading: string) => string;
}

/**
 * @category constructors
 * @since 0.1.0
 */
export const slugger = (): Slugger => {
  const seen = new Map<string, number>();
  return {
    slug: (heading) => {
      const base = slug(heading);
      let candidate = base;
      let n = seen.get(base) ?? 0;
      while (seen.has(candidate)) {
        n += 1;
        candidate = `${base}-${n}`;
      }
      seen.set(base, n);
      seen.set(candidate, 0);
      return candidate;
    },
  };
};
