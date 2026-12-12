/**
 * A DTCG token file (`$value`, `$type`, aliases written `{group.token}`) as a
 * token set. CSS names follow the common convention: the path joined with
 * dashes, so `color.bg.default` is `--color-bg-default`.
 */
import { readFileSync } from "node:fs";
import { resolveAll, type Token, type TokenSet } from "./token-set.js";

const TIER_GROUPS: Record<string, "primitive" | "semantic" | "component"> = {
  primitive: "primitive",
  primitives: "primitive",
  core: "primitive",
  global: "primitive",
  base: "primitive",
  semantic: "semantic",
  alias: "semantic",
  system: "semantic",
  component: "component",
  components: "component",
};

export function loadDtcg(file: string, name: string, remBase: number): TokenSet {
  const json = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  const tokens = new Map<string, Token>();
  let tiered = false;
  const walk = (node: unknown, path: string[], tier: Token["tier"]) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const rec = node as Record<string, unknown> & { $value?: unknown; $deprecated?: unknown };
    if ("$value" in rec) {
      const cssName = `--${path.join("-")}`;
      const raw = rec.$value;
      const value = typeof raw === "string" ? raw : JSON.stringify(raw);
      const alias = /^\{([^}]+)\}$/.exec(value)?.[1];
      const ext = rec.$deprecated;
      tokens.set(cssName, {
        name: cssName,
        value: alias ? `var(--${alias.replace(/\./g, "-")})` : value,
        ...(alias ? { aliasOf: `--${alias.replace(/\./g, "-")}` } : {}),
        ...(tier ? { tier } : {}),
        ...(ext ? { deprecated: {} } : {}),
        file,
      });
      return;
    }
    for (const [k, v] of Object.entries(rec)) {
      if (k.startsWith("$")) continue;
      const groupTier = path.length === 0 ? TIER_GROUPS[k.toLowerCase()] : undefined;
      if (groupTier) tiered = true;
      // A top-level tier group names the tier; it isn't part of the CSS name.
      walk(v, groupTier ? path : [...path, k], groupTier ?? tier);
    }
  };
  walk(json, [], undefined);
  const set: TokenSet = { name, adapter: "dtcg", tiersSource: tiered ? "known" : "none", tokens };
  resolveAll(set, remBase);
  return set;
}
