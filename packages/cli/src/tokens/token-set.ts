/**
 * Token sets, all converted to one internal shape (spike plan T1). Two
 * adapters in the spike's T0 slice:
 *  - PIE: `@justeat/pie-design-tokens` (tiers from tokens.json, links from
 *    jet.css, deprecation from metadata/tokensMetadata.json)
 *  - plain CSS variables: the repo's own custom property definitions
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import type { Definition } from "./extract-styles.js";
import { parseColor, parseDimension, parseDuration, type Rgba } from "./values.js";

export type Tier = "primitive" | "semantic" | "component";

export interface Token {
  name: string;
  value: string;
  aliasOf?: string;
  /** The system's own tier name (PIE: global, alias). */
  systemTier?: string;
  /** Scout's tier, when known or detected. */
  tier?: Tier;
  deprecated?: { replacement?: string };
  /** Resolved values in the set's other modes (PIE: highcontrast, dark, highcontrast-dark). */
  modes?: Record<string, string>;
  file?: string;
  resolved?: { color?: Rgba; px?: number; ms?: number; literal: string };
}

export interface TokenSet {
  name: string;
  adapter: "pie" | "css-vars" | "dtcg";
  version?: string;
  tiersSource: "declared" | "known" | "detected" | "none";
  package?: string;
  tokens: Map<string, Token>;
}

const firstVar = (v: string) => /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(v.trim())?.[1];

/** Follows alias links to a literal and parses it. */
export function resolveAll(set: TokenSet, remBase: number, unitlessPx: (name: string) => boolean = () => false): void {
  for (const t of set.tokens.values()) {
    let cur: Token | undefined = t;
    const seen = new Set<string>();
    while (cur?.aliasOf && !seen.has(cur.name)) {
      seen.add(cur.name);
      cur = set.tokens.get(cur.aliasOf);
    }
    if (!cur || cur.aliasOf) continue;
    const lit = cur.value.trim();
    const color = parseColor(lit);
    const px = color ? undefined : parseDimension(lit, remBase, unitlessPx(cur.name));
    const ms = color || px !== undefined ? undefined : parseDuration(lit);
    t.resolved = { literal: lit, ...(color ? { color } : {}), ...(px !== undefined ? { px } : {}), ...(ms !== undefined ? { ms } : {}) };
  }
}

/** PIE's tokens, read from an unpacked `@justeat/pie-design-tokens` package. */
export function loadPie(dir: string): TokenSet {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version: string };
  const css = readFileSync(join(dir, "dist/jet.css"), "utf8");
  const tokens = new Map<string, Token>();
  const root = postcss.parse(css);
  // Default mode only: the first :root block.
  root.walkRules((rule) => {
    if (rule.selector.trim() !== ":root") return;
    if (rule.parent?.type !== "root") return;
    rule.walkDecls((d) => {
      if (!d.prop.startsWith("--") || tokens.has(d.prop)) return;
      const aliasOf = firstVar(d.value);
      tokens.set(d.prop, { name: d.prop, value: d.value, ...(aliasOf ? { aliasOf } : {}) });
    });
  });
  // Ground-truth tiers from tokens.json positions.
  const json = JSON.parse(readFileSync(join(dir, "dist/tokens.json"), "utf8")) as { theme: { jet: Record<string, Record<string, unknown>> } };
  const tierOf = new Map<string, string>();
  const MODES = new Set(["default", "highcontrast", "dark", "highcontrast-dark", "wide", "narrow"]);
  for (const [group, tiers] of Object.entries(json.theme.jet)) {
    for (const [tier, body] of Object.entries(tiers)) {
      if (tier !== "global" && tier !== "alias") continue;
      const walk = (o: unknown, path: string[]) => {
        if (o && typeof o === "object" && !Array.isArray(o)) {
          for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
            const isMode = path.length === 0 && MODES.has(k);
            walk(v, isMode ? path : [...path, k]);
          }
          return;
        }
        if (path.length === 0) return;
        for (let i = 1; i <= path.length; i++) {
          const name = `--dt-${group}-${path.slice(0, i).join("-")}`;
          if (!tierOf.has(name)) tierOf.set(name, tier);
        }
        tierOf.set(`--dt-${group}-${path.join("--")}`, tier);
      };
      walk(body, []);
    }
  }
  for (const t of tokens.values()) {
    let sys = tierOf.get(t.name);
    if (!sys) {
      // Composite names (`--dt-font-heading-xl-size--wide`): longest known prefix.
      const parts = t.name.split("-");
      for (let i = parts.length - 1; i > 3 && !sys; i--) sys = tierOf.get(parts.slice(0, i).join("-"));
    }
    if (sys) {
      t.systemTier = sys;
      t.tier = sys === "global" ? "primitive" : "semantic";
    }
  }
  // Other modes: PIE's tokens.json holds each alias's resolved value per mode
  // (`#000|0.76` is a colour with an alpha).
  const pieColor = (v: string) => {
    const [hexPart = "", alpha] = v.split("|");
    if (alpha === undefined) return hexPart;
    const h = hexPart.replace("#", "");
    const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
    const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16);
    return `rgba(${n(0)}, ${n(2)}, ${n(4)}, ${alpha})`;
  };
  for (const [group, tiers] of Object.entries(json.theme.jet)) {
    const alias = (tiers as { alias?: Record<string, Record<string, unknown>> & { dark?: unknown } }).alias;
    if (!alias?.dark) continue;
    for (const [mode, entries] of Object.entries(alias)) {
      if (mode === "default" || !entries || typeof entries !== "object") continue;
      for (const [key, value] of Object.entries(entries)) {
        if (typeof value !== "string") continue;
        const tok = tokens.get(`--dt-${group}-${key}`);
        if (!tok) continue;
        tok.modes = { ...(tok.modes ?? {}), [mode]: group === "color" ? pieColor(value) : value };
      }
    }
  }
  // Deprecation from the metadata file.
  const meta = JSON.parse(readFileSync(join(dir, "metadata/tokensMetadata.json"), "utf8")) as Record<string, unknown>;
  const walkMeta = (o: unknown, path: string[]) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) return;
    const rec = o as Record<string, unknown>;
    const status = (rec as { status?: { name?: string; replacementToken?: string } }).status;
    if (status?.name === "deprecated") {
      const [group, , ...rest] = path;
      const keyPath = rest.filter((p) => !MODES.has(p));
      const name = `--dt-${group}-${keyPath.join("-")}`;
      const tok = tokens.get(name);
      if (tok) tok.deprecated = status.replacementToken ? { replacement: `--dt-${group}-${status.replacementToken}` } : {};
    }
    for (const [k, v] of Object.entries(rec)) if (k !== "status") walkMeta(v, [...path, k]);
  };
  walkMeta(meta, []);
  const set: TokenSet = { name: "PIE", adapter: "pie", version: pkg.version, tiersSource: "known", tokens };
  // PIE font sizes and line heights are bare numbers meant as px.
  resolveAll(set, 16, (n) => /^--dt-font-(size|line-height)/.test(n) || /^--dt-font-.*-(size|line-height)/.test(n));
  return set;
}

/** The repo's own custom properties as a token set (no tiers claimed). */
export function setFromDefinitions(name: string, defs: Definition[], remBase: number): TokenSet {
  const tokens = new Map<string, Token>();
  // Prefer :root / html / @theme definitions; dark-mode overrides come later.
  const rank = (d: Definition) => (/^(:root|html|:host)$/.test(d.selector.trim()) || d.selector === "" ? 0 : 1);
  const sorted = defs.filter((d) => d.syntax === "css-var").sort((a, b) => rank(a) - rank(b));
  for (const d of sorted) {
    if (tokens.has(d.name)) continue;
    const aliasOf = firstVar(d.value) ?? /var\(\s*(--[\w-]+)/.exec(d.value)?.[1];
    tokens.set(d.name, { name: d.name, value: d.value, file: d.file, ...(aliasOf ? { aliasOf } : {}) });
  }
  const set: TokenSet = { name, adapter: "css-vars", tiersSource: "none", tokens };
  resolveAll(set, remBase);
  return set;
}
