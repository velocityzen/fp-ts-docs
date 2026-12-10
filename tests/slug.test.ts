import { describe, expect, test } from "vitest";
import { slug, slugger } from "../src/slug.ts";

describe("slug", () => {
  test("lower-cases and joins words with dashes, as GitHub and kramdown do", () => {
    expect(slug("Box (class)")).toBe("box-class");
    expect(slug("isSome (method)")).toBe("issome-method");
    expect(slug("AsyncIterable overview")).toBe("asynciterable-overview");
  });

  test("keeps letters of any script, digits, dashes and underscores", () => {
    expect(slug("Café_1 -x")).toBe("café_1--x");
    expect(slug("a.b/c?")).toBe("abc");
  });
});

describe("slugger", () => {
  test("numbers repeated headings", () => {
    const s = slugger();
    expect(["apply", "Apply", "apply", "apply-1"].map(s.slug)).toEqual([
      "apply",
      "apply-1",
      "apply-2",
      "apply-1-1",
    ]);
  });
});
