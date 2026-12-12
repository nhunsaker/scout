/** Close matches for hard-coded sizes: the nearest step inside the token scale, a small gap outside it. */
import { describe, expect, it } from "vitest";
import { makeMatcher } from "../../../src/tokens/match.js";
import type { TokenSet } from "../../../src/tokens/token-set.js";

const set = (tokens: [string, number][]): TokenSet => ({
  name: "Example", adapter: "css-vars", tiersSource: "none",
  tokens: new Map(tokens.map(([name, px]) => [name, { name, value: `${px}px`, resolved: { literal: `${px}px`, px } }])),
});

describe("matching a hard-coded size", () => {
  const radii = makeMatcher(set([["--radius-sm", 4], ["--radius-md", 10], ["--radius-lg", 16]]));

  it("suggests the nearest radius step for a value between two steps (12px → 10px, not 16px)", () => {
    expect(radii.match("dimension", "12px", "border-radius")).toEqual({ kind: "close", token: "--radius-md", distance: 2, alternatives: 3 });
  });

  it("calls an equal value exact", () => {
    expect(radii.match("dimension", "16px", "border-radius")).toMatchObject({ kind: "exact", token: "--radius-lg" });
  });

  it("only allows a small gap past the ends of the scale", () => {
    expect(radii.match("dimension", "17px", "border-radius")).toMatchObject({ kind: "close", token: "--radius-lg" });
    expect(radii.match("dimension", "40px", "border-radius")).toEqual({ kind: "none", alternatives: 0 });
  });

  it("only suggests tokens of the property's kind", () => {
    const mixed = makeMatcher(set([["--spacing-2", 8], ["--spacing-4", 16], ["--radius-md", 12]]));
    expect(mixed.match("dimension", "12px", "padding")).toMatchObject({ kind: "close", token: "--spacing-2" });
  });
});
