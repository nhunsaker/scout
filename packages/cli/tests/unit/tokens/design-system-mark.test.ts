/**
 * `tokens.isDesignSystem`: a design system's own repo uses its primitives by
 * design, so the scan doesn't flag them, and the section says why.
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scanTokens } from "../../../src/tokens/scan-tokens.js";

const fixture = resolve(import.meta.dirname, "../../../../../test/fixtures/token-raw-values");
const options = (isDesignSystem: boolean) => ({
  configDir: fixture,
  outputRoot: fixture,
  exclude: [],
  gitignore: false,
  tokens: { include: ["src/**/*.{css,scss,vue,tsx}"], sets: [{ name: "Example", source: "tokens/example.tokens.json" }], isDesignSystem },
});

describe("tokens.isDesignSystem", () => {
  it("flags a primitive used directly in a product repo", async () => {
    const section = await scanTokens(options(false));
    expect(section.flags.map((f) => f.token)).toEqual(["--color-orange"]);
    expect(section.isDesignSystem).toBeUndefined();
  });

  it("doesn't flag it in the design system's own repo, and marks the section", async () => {
    const section = await scanTokens(options(true));
    expect(section.flags).toEqual([]);
    expect(section.isDesignSystem).toBe(true);
  });
});
