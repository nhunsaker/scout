/**
 * The token pass of `scout scan` (design tokens preview). Runs only when the
 * config has a `tokens` block (and `enabled` isn't false) or the scan runs
 * with `--tokens`, so a default scan is unchanged.
 *
 * Reads token definitions from the whole repository (a monorepo's theme
 * often lives in a shared package), and token uses and raw values from the
 * files `tokens.include` matches under the config's folder.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { TokensSection } from "@scoutui/scan-format";
import type { TokensConfig } from "../config/schema.js";
import { walkFiles } from "../walker/files.js";
import { detectTiers } from "./detect-tiers.js";
import { loadDtcg } from "./dtcg.js";
import { emptyFacts, extractStylesheet, type StyleFacts, vueStyleBlocks } from "./extract-styles.js";
import { makeMatcher } from "./match.js";
import { extractTailwind, type TailwindHit } from "./tailwind.js";
import { OwnerIndex, type ScannedComponent } from "./owners.js";
import { loadPie, setFromDefinitions, type Tier, type TokenSet } from "./token-set.js";

export const DEFAULT_TOKEN_INCLUDE = ["**/*.{css,scss,vue,tsx,jsx}"];
export const DEFAULT_SKIP_FOLDERS = ["debug", "demo", "demos", "example", "examples", "playground", "sandbox"];
const DEFINITION_INCLUDE = ["**/*.{css,scss}"];
const MAX_PLACES = 20;
const MAX_LINES = 5;

export interface ScanTokensOptions {
  /** The config's folder: `tokens.include` and set sources are relative to it. */
  configDir: string;
  /** Scan-file paths are relative to this folder. */
  outputRoot: string;
  exclude: string[];
  gitignore: boolean;
  tokens: TokensConfig;
  /** The scan's components (repository declarations), to attribute uses to. */
  components?: ScannedComponent[];
}

const posix = (p: string) => p.split(sep).join("/");

function globToRegExp(glob: string): RegExp {
  const body = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${body}$`, "i");
}

function readSet(opts: ScanTokensOptions, remBase: number): TokenSet | undefined {
  const configured = opts.tokens.sets?.[0];
  if (configured) {
    const source = resolve(opts.configDir, configured.source);
    const adapter = configured.adapter ?? (source.endsWith(".json") ? "dtcg" : existsSync(join(source, "dist/jet.css")) ? "pie" : "css-vars");
    if (adapter === "pie") return { ...loadPie(source), name: configured.name ?? "PIE" };
    if (adapter === "dtcg") return loadDtcg(source, configured.name ?? "Tokens", remBase);
    const facts = emptyFacts();
    extractStylesheet(readFileSync(source, "utf8"), posix(relative(opts.outputRoot, source)), source.endsWith(".scss") ? "scss" : "css", facts, remBase);
    return setFromDefinitions(configured.name ?? "Tokens", facts.definitions, remBase);
  }
  // A known installed package: PIE, read from the installed copy so the
  // version is the one the repo uses.
  try {
    const req = createRequire(join(opts.configDir, "package.json"));
    const pkgJson = req.resolve("@justeat/pie-design-tokens/package.json");
    const set = loadPie(dirname(pkgJson));
    return { ...set, package: "@justeat/pie-design-tokens" };
  } catch {
    return undefined;
  }
}

async function readFacts(files: string[], root: string, remBase: number, sourceOf?: Map<object, string>): Promise<StyleFacts> {
  const facts = emptyFacts();
  for (const rel of files) {
    if (!/\.(css|scss|vue)$/.test(rel)) continue;
    const abs = resolve(root, rel);
    const src = readFileSync(abs, "utf8");
    const before = facts.raw.length;
    if (rel.endsWith(".vue")) for (const b of vueStyleBlocks(src)) extractStylesheet(b.content, rel, b.lang, facts, remBase, b.line);
    else extractStylesheet(src, rel, rel.endsWith(".scss") ? "scss" : "css", facts, remBase);
    if (sourceOf) for (const r of facts.raw.slice(before)) sourceOf.set(r, rel.endsWith(".vue") ? "component style" : "style file");
  }
  return facts;
}

function applyTierMap(set: TokenSet, tiers: NonNullable<TokensConfig["tiers"]>): void {
  const rules = (["primitive", "semantic", "component"] as Tier[]).flatMap((tier) => (tiers[tier] ?? []).map((g) => ({ tier, re: globToRegExp(g) })));
  for (const t of set.tokens.values()) {
    const hit = rules.find((r) => r.re.test(t.name));
    if (hit) t.tier = hit.tier;
  }
  set.tiersSource = "declared";
}

/** The CSS property a Tailwind utility sets, so a class is matched like the declaration it stands for. */
const TW_PROPERTY: Record<string, string> = {
  p: "padding", px: "padding", py: "padding", pt: "padding", pr: "padding", pb: "padding", pl: "padding", ps: "padding", pe: "padding",
  m: "margin", mx: "margin", my: "margin", mt: "margin", mr: "margin", mb: "margin", ml: "margin", ms: "margin", me: "margin",
  gap: "gap", "gap-x": "gap", "gap-y": "gap", "space-x": "margin", "space-y": "margin",
  rounded: "border-radius", "rounded-t": "border-radius", "rounded-b": "border-radius", "rounded-l": "border-radius", "rounded-r": "border-radius",
  "rounded-tl": "border-radius", "rounded-tr": "border-radius", "rounded-bl": "border-radius", "rounded-br": "border-radius",
  leading: "line-height", bg: "background-color", border: "border-color", ring: "outline-color", fill: "fill", stroke: "stroke", outline: "outline-color",
};
function cssPropertyOf(property: string, type: string): string {
  if (!property.startsWith("tw:")) return property;
  const utility = property.slice(3);
  // `text-[14px]` is a font size; `text-[#333]` a colour.
  if (utility === "text") return type === "color" ? "color" : "font-size";
  return TW_PROPERTY[utility] ?? utility;
}

export async function scanTokens(opts: ScanTokensOptions): Promise<TokensSection> {
  const remBase = opts.tokens.remBase ?? 16;
  const skip = (opts.tokens.skipFolders ?? DEFAULT_SKIP_FOLDERS).map(globToRegExp);
  const ignoredFiles = (opts.tokens.ignore?.files ?? []).map(globToRegExp);
  const ignoredValues = new Set((opts.tokens.ignore?.values ?? []).map((v) => v.toLowerCase()));

  // Files for uses and raw values, as outputRoot-relative paths.
  const scanned = (await walkFiles({ root: opts.configDir, include: opts.tokens.include ?? DEFAULT_TOKEN_INCLUDE, exclude: opts.exclude, gitignore: opts.gitignore }))
    .map((f) => posix(relative(opts.outputRoot, resolve(opts.configDir, f))))
    .filter((f) => !f.split("/").slice(0, -1).some((seg) => skip.some((re) => re.test(seg))))
    .filter((f) => !ignoredFiles.some((re) => re.test(f)));
  const sourceOf = new Map<object, string>();
  const facts = await readFacts(scanned, opts.outputRoot, remBase, sourceOf);
  const owners = new OwnerIndex(opts.outputRoot, scanned, opts.components ?? []);
  const usedOwners = new Set<string>();
  const ownerKeys = (file: string) => {
    const keys = owners.ownersOf(file).map((o) => o.key);
    for (const k of keys) usedOwners.add(k);
    return keys;
  };

  // Definitions from the whole repository.
  const defFiles = (await walkFiles({ root: opts.outputRoot, include: DEFINITION_INCLUDE, exclude: [], gitignore: opts.gitignore })).map(posix);
  const defFacts = await readFacts(defFiles, opts.outputRoot, remBase);
  const local = setFromDefinitions("Repository variables", defFacts.definitions, remBase);
  const set = readSet(opts, remBase) ?? local;

  // Tiers: declared, else known, else detected, else none.
  let tiersReason: string | undefined;
  if (opts.tokens.tiers) applyTierMap(set, opts.tokens.tiers);
  else if (set.tiersSource !== "known") {
    const componentDirs = new Set(scanned.filter((f) => /\.(tsx|jsx|vue)$|\.component\.ts$/.test(f)).map((f) => f.split("/").slice(0, -1).join("/")));
    const componentNames = new Set(
      [...componentDirs].map((d) => (d.split("/").pop() ?? "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()).filter((n) => n.length > 2),
    );
    const det = detectTiers(set, componentNames, undefined, componentDirs);
    if (det.tiered) {
      for (const [n, tier] of det.assigned) {
        const t = set.tokens.get(n);
        if (t) t.tier = tier;
      }
      set.tiersSource = "detected";
    } else tiersReason = det.reason;
  }

  // Tailwind classes in markup.
  const themeNames = new Set<string>();
  for (const n of set.tokens.keys()) {
    const bare = n.replace(/^--/, "");
    themeNames.add(bare);
    const m = /^(color|radius|spacing|font|text|shadow)-(.+)$/.exec(bare);
    if (m?.[2]) themeNames.add(m[2]);
  }
  const tw: TailwindHit[] = [];
  for (const rel of scanned) if (/\.(tsx|jsx|vue)$/.test(rel)) tw.push(...extractTailwind(readFileSync(resolve(opts.outputRoot, rel), "utf8"), rel, themeNames, remBase));

  // Uses, grouped per token, with the components they belong to. Flags keep
  // their places (file and lines) so each can be fixed.
  type Places = Map<string, number[]>;
  const addPlace = (places: Places, file: string, line: number) => {
    const lines = places.get(file) ?? [];
    if (lines.length < MAX_LINES && !lines.includes(line)) lines.push(line);
    places.set(file, lines);
  };
  const uses = new Map<string, { token: string; kind: string; set?: string; count: number; files: Set<string>; byOwner: Map<string, number> }>();
  const flags = new Map<string, { kind: string; token: string; count: number; files: Set<string>; suggest: string[]; places: Places }>();
  const addUse = (token: string, kind: string, file: string, line: number) => {
    const inSet = set.tokens.has(token);
    const u = uses.get(`${kind}|${token}`) ?? { token, kind, ...(inSet ? { set: set.name } : {}), count: 0, files: new Set<string>(), byOwner: new Map() };
    u.count++;
    u.files.add(file);
    for (const k of ownerKeys(file)) u.byOwner.set(k, (u.byOwner.get(k) ?? 0) + 1);
    uses.set(`${kind}|${token}`, u);
    const tok = set.tokens.get(token);
    if (!tok) return;
    const flag = (kind: string, suggest: string[]) => {
      const f = flags.get(`${kind}|${token}`) ?? { kind, token, count: 0, files: new Set<string>(), suggest, places: new Map() };
      f.count++;
      f.files.add(file);
      addPlace(f.places, file, line);
      flags.set(`${kind}|${token}`, f);
    };
    // A primitive used directly, when a semantic token points at it: the rule PIE
    // writes as "don't use global tokens directly", for any set with tiers. A
    // design system's own repo uses its primitives by design, so it's skipped.
    if (tok.tier === "primitive" && set.tiersSource !== "none" && !opts.tokens.isDesignSystem) {
      const aliases = [...set.tokens.values()].filter((a) => a.aliasOf === token && a.tier === "semantic").map((a) => a.name);
      if (aliases.length) flag(tok.systemTier === "global" ? "global-direct" : "primitive-direct", aliases.slice(0, 5));
    }
    if (tok.deprecated) flag("deprecated", tok.deprecated.replacement ? [tok.deprecated.replacement] : []);
  };
  for (const r of facts.references) addUse(r.name, r.kind, r.file, r.line);
  for (const h of tw) if (h.bucket === "theme") addUse(h.name, "tailwind", h.file, h.line);
  // A repo's own variable that points at a token in the set uses that token
  // (`--delivery-border: var(--dt-color-border-default)`). The set's own
  // definitions don't count: they're how the set is built.
  for (const d of facts.definitions) {
    if (d.syntax !== "css-var" || set.tokens.has(d.name)) continue;
    for (const m of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) if (m[1] && set.tokens.has(m[1])) addUse(m[1], "var", d.file, d.line);
  }

  // Raw values, grouped per type and value.
  const matcher = makeMatcher(set);
  const literalTokens = new Map<string, string>();
  for (const t of set.tokens.values()) if (t.resolved?.literal) literalTokens.set(t.resolved.literal.replace(/\s+/g, " ").toLowerCase(), t.name);
  type RawRow = { file: string; line: number; property: string; type: string; normalized: string; source: string };
  const rows: RawRow[] = facts.raw.map((r) => ({ file: r.file, line: r.line, property: r.property, type: r.type, normalized: r.normalized, source: sourceOf.get(r) ?? "style file" }));
  for (const h of tw) {
    if (h.bucket === "arbitrary" && h.type && h.normalized) rows.push({ file: h.file, line: h.line, property: `tw:${h.utility}`, type: h.type, normalized: h.normalized, source: "tailwind" });
  }
  const raw = new Map<string, TokensSection["raw"][number] & { placeMap: Map<string, number[]>; sourceSet: Set<string> }>();
  for (const r of rows) {
    if (ignoredValues.has(r.normalized.toLowerCase())) continue;
    const key = `${r.type}|${r.normalized}`;
    let g = raw.get(key);
    if (!g) {
      const m =
        r.type === "shadow"
          ? literalTokens.has(r.normalized)
            ? { kind: "exact" as const, token: literalTokens.get(r.normalized) ?? "", alternatives: 1 }
            : { kind: "none" as const, alternatives: 0 }
          : matcher.match(r.type, r.normalized, cssPropertyOf(r.property, r.type));
      g = {
        type: r.type,
        value: r.normalized,
        count: 0,
        places: [],
        sources: [],
        match: { kind: m.kind, ...(m.token ? { token: m.token } : {}), ...(m.distance !== undefined ? { distance: m.distance } : {}) },
        placeMap: new Map(),
        sourceSet: new Set(),
      };
      raw.set(key, g);
    }
    g.count++;
    g.sourceSet.add(r.source);
    const lines = g.placeMap.get(r.file) ?? [];
    if (lines.length < MAX_LINES && !lines.includes(r.line)) lines.push(r.line);
    g.placeMap.set(r.file, lines);
  }

  const withOwners = (file: string, lines: number[]) => {
    const keys = ownerKeys(file);
    return { file, lines, ...(keys.length ? { components: keys } : {}) };
  };

  // Keep only the definitions this repository touches, and what they point at.
  const keep = new Set<string>();
  const keepWithChain = (n: string | undefined) => {
    let cur = n ? set.tokens.get(n) : undefined;
    while (cur && !keep.has(cur.name)) {
      keep.add(cur.name);
      cur = cur.aliasOf ? set.tokens.get(cur.aliasOf) : undefined;
    }
  };
  for (const u of uses.values()) keepWithChain(u.token);
  for (const g of raw.values()) keepWithChain(g.match.token);
  for (const f of flags.values()) for (const n of [f.token, ...f.suggest]) keepWithChain(n);

  return {
    sets: [
      {
        name: set.name,
        adapter: set.adapter,
        ...(set.package ? { package: set.package } : {}),
        ...(set.version ? { version: set.version } : {}),
        tiers: set.tiersSource,
        ...(tiersReason ? { tiersReason } : {}),
        tokenCount: set.tokens.size,
        tokens: [...set.tokens.values()].filter((t) => keep.has(t.name)).map((t) => ({
          name: t.name,
          value: t.value,
          ...(t.aliasOf ? { aliasOf: t.aliasOf } : {}),
          ...(t.tier ? { tier: t.tier } : {}),
          ...(t.systemTier ? { systemTier: t.systemTier } : {}),
          ...(t.deprecated ? { deprecated: t.deprecated.replacement ? { replacement: t.deprecated.replacement } : {} } : {}),
          ...(t.resolved?.literal && t.resolved.literal !== t.value ? { resolved: t.resolved.literal } : {}),
          ...(t.modes ? { modes: t.modes } : {}),
        })),
      },
    ],
    uses: [...uses.values()]
      .map(({ files, byOwner, ...u }) => ({ ...u, files: files.size, ...(byOwner.size ? { components: [...byOwner].map(([key, count]) => ({ key, count })) } : {}) }))
      .sort((a, b) => b.count - a.count || a.token.localeCompare(b.token)),
    raw: [...raw.values()]
      .map(({ placeMap, sourceSet, ...g }) => ({
        ...g,
        places: [...placeMap].slice(0, MAX_PLACES).map(([file, lines]) => withOwners(file, lines)),
        sources: [...sourceSet].sort(),
      }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
    flags: [...flags.values()].map(({ files, places, ...f }) => ({ ...f, files: files.size, places: [...places].slice(0, MAX_PLACES).map(([file, lines]) => withOwners(file, lines)) })),
    ...(usedOwners.size ? { components: owners.used(usedOwners).map((o) => ({ key: o.key, name: o.name, file: o.file, ...(o.componentId ? { componentId: o.componentId } : {}) })) } : {}),
    filesRead: scanned.length,
    ...(opts.tokens.isDesignSystem ? { isDesignSystem: true } : {}),
  };
}
