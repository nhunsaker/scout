/**
 * Design tokens preview: the token pass reads a DTCG token set, counts token
 * uses, and lists raw values in properties a token type covers, matched to
 * the token that gives the value meaning. A scan without a `tokens` block or
 * `--tokens` has no tokens section at all.
 */
import { describe, expect, it } from "vitest";
import { scanFixture } from "../helpers/stage-fixture.js";

describe("integration: token-raw-values fixture, design tokens preview", () => {
  it("reads the DTCG set with its tiers, and matches raw values to the semantic token first", async () => {
    const { artifact: out } = await scanFixture("token-raw-values", { args: ["--quiet"] });
    const tokens = out.tokens;
    expect(tokens?.sets.map((s) => ({ name: s.name, adapter: s.adapter, tiers: s.tiers, tokenCount: s.tokenCount }))).toEqual([
      { name: "Example", adapter: "dtcg", tiers: "known", tokenCount: 7 },
    ]);

    const raw = new Map(tokens?.raw.map((r) => [`${r.type} ${r.value}`, r.match]));
    // #ff8000 is the orange primitive; the semantic text-brand token points at it, so it's suggested first.
    expect(raw.get("color #ff8000")).toEqual({ kind: "exact", token: "--color-text-brand", distance: 0 });
    expect(raw.get("color #f0f0f0")).toEqual({ kind: "exact", token: "--color-bg-subtle", distance: 0 });
    expect(raw.get("dimension 12px")).toEqual({ kind: "exact", token: "--spacing-12", distance: 0 });
    expect(raw.get("dimension 13px")).toEqual({ kind: "close", token: "--spacing-12", distance: 1 });
    expect(raw.get("dimension 6px")).toEqual({ kind: "exact", token: "--radius-6", distance: 0 });

    // Skipped: a property no token type covers, a var() fallback, a definition, 1px, and Tailwind's own scale.
    for (const key of ["dimension 320px", "dimension 48px", "color #123456", "color #00ff00", "dimension 1px", "dimension 16px"]) {
      expect(raw.has(key), key).toBe(false);
    }
    expect(tokens?.uses.find((u) => u.token === "--color-text-brand")).toEqual({ token: "--color-text-brand", kind: "var", set: "Example", count: 1, files: 1 });
    // A primitive used directly is flagged with the semantic token that points at it; the semantic use isn't.
    expect(tokens?.flags).toEqual([
      { kind: "primitive-direct", token: "--color-orange", count: 1, files: 1, suggest: ["--color-text-brand"], places: [{ file: "src/styles.css", lines: [35] }] },
    ]);

    // Each place names the component it belongs to: a Vue style block, Tailwind classes in a
    // component file, a CSS module the component imports. A stylesheet nothing imports has none.
    const owner = (key: string) => tokens?.components?.find((c) => c.key === key)?.name;
    const ownersOf = (type: string, value: string) => tokens?.raw.find((r) => r.type === type && r.value === value)?.places.flatMap((p) => (p.components ?? []).map(owner));
    expect(ownersOf("dimension", "10px")).toEqual(["Card"]);
    expect(ownersOf("dimension", "7px")).toEqual(["Button"]);
    expect(ownersOf("dimension", "20px")).toEqual(["Tag"]);
    expect(ownersOf("color", "#ff8000")).toEqual([]);
  }, 30_000);

  it("leaves the tokens section out of a scan that didn't ask for it", async () => {
    const { artifact: out } = await scanFixture("baseurl-imports", { args: ["--quiet"] });
    expect(out.tokens).toBeUndefined();
  }, 30_000);
});
