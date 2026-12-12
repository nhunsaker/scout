/**
 * Spike T0: run the token pass over a corpus of real repos and write a
 * report. Not part of the CLI; run it bundled (see the spike plan).
 *
 *   explore-tokens --corpus <dir> --pie <unpacked pie-design-tokens> --fixture <dir> --out <dir>
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { performance } from "node:perf_hooks";
import { detectTiers } from "../src/tokens/detect-tiers.js";
import { emptyFacts, extractStylesheet, type StyleFacts, vueStyleBlocks } from "../src/tokens/extract-styles.js";
import { makeMatcher } from "../src/tokens/match.js";
import { extractTailwind, type TailwindHit } from "../src/tokens/tailwind.js";
import { loadPie, setFromDefinitions, type TokenSet } from "../src/tokens/token-set.js";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i] ?? "", process.argv[i + 1] ?? "");
const corpus = args.get("--corpus") ?? "";
const pieDir = args.get("--pie") ?? "";
const fixtureDir = args.get("--fixture") ?? "";
const outDir = args.get("--out") ?? "";
const REM = 16;
const MARGINS = [1, 2];
const handMap = args.get("--payload-hand");

interface RepoSpec {
  name: string;
  root: string;
  dirs: string[];
}

const REPOS: RepoSpec[] = [
  { name: "pie-aperture/nextjs-app-v14", root: "pie-aperture", dirs: ["nextjs-app-v14"] },
  { name: "pie-aperture/nextjs-app-v15", root: "pie-aperture", dirs: ["nextjs-app-v15"] },
  { name: "pie-aperture/nuxt-app", root: "pie-aperture", dirs: ["nuxt-app"] },
  { name: "payload/ui", root: "payload", dirs: ["packages/ui/src"] },
  { name: "ng-matero", root: "ng-matero", dirs: ["src", "projects"] },
  { name: "cal.diy/web+ui", root: "cal.diy", dirs: ["apps/web", "packages/ui"] },
  { name: "elk", root: "elk", dirs: ["app", "styles", "components", "pages", "layouts"] },
];

const SKIP_DIR = /^(node_modules|dist|build|\.nuxt|\.output|\.next|coverage|public|docs|__tests__|e2e|test|tests|playwright)$/;
/** Rule C (T0): debug and demo folders are skipped by default (changeable in config). */
const SKIP_DEMO = /debug|demo|examples?$|playground|sandbox/i;
const SKIP_FILE = /\.(test|spec|stories)\./;

function walk(dir: string, out: string[], skipDemo = true) {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.startsWith(".")) continue;
    const p = join(dir, e);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (!SKIP_DIR.test(e) && !(skipDemo && SKIP_DEMO.test(e))) walk(p, out, skipDemo);
    } else if (!SKIP_FILE.test(e)) out.push(p);
  }
}

function componentNamesOf(files: string[]): Set<string> {
  const names = new Set<string>();
  for (const f of files) {
    const ext = extname(f);
    if (![".tsx", ".jsx", ".vue", ".ts"].includes(ext)) continue;
    let b = basename(f, ext);
    if (b === "index") b = basename(join(f, ".."));
    b = b.replace(/\.component$/, "");
    if (ext === ".ts" && !f.endsWith(".component.ts")) continue;
    const kebab = b.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    if (/^[a-z][a-z0-9-]+$/.test(kebab) && kebab.length > 2) names.add(kebab);
  }
  for (const generic of ["index", "page", "layout", "default", "main", "base", "app", "utils", "types", "theme", "color", "colors", "text", "primary", "secondary", "border", "background", "content", "container", "brand", "icon"]) names.delete(generic);
  return names;
}

function themeNamesOf(set: TokenSet): Set<string> {
  const out = new Set<string>();
  for (const name of set.tokens.keys()) {
    const bare = name.replace(/^--/, "");
    out.add(bare);
    const m = /^(color|radius|spacing|font|text|shadow)-(.+)$/.exec(bare);
    if (m?.[2]) out.add(m[2]);
  }
  return out;
}

function lineText(file: string, line: number, cache: Map<string, string[]>): string {
  let lines = cache.get(file);
  if (!lines) {
    lines = readFileSync(file, "utf8").split("\n");
    cache.set(file, lines);
  }
  return (lines[line - 1] ?? "").trim().slice(0, 160);
}

// Seeded random for repeatable samples.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

interface RepoResult {
  name: string;
  files: { styles: number; markup: number };
  declarations: number;
  parseErrors: number;
  set: { name: string; adapter: string; version?: string; tokens: number; tiersSource: string };
  uses: { setVar: number; localVar: number; unknownVar: number; scssVar: number; tailwindTheme: number; tailwindScale: number };
  unknownVarPrefixes: [string, number][];
  localDefinitions: number;
  raw: { total: number; byType: Record<string, number>; byMatch: { exact: number; close: number; none: number }; bySource: Record<string, number>; topRepeats: [string, number][] };
  computed: number;
  flags: { globalDirect: number; globalNoAlias: number; deprecated: number; deprecatedExamples: string[]; globalDirectExamples: string[] };
  detection: { tiered: boolean; reason: string; counts: Record<string, number>; downwardShare: number; sample: Record<string, string[]> };
  timeMs: number;
  sectionBytes: { grouped: number; ungrouped: number; compact: number };
  sample: { file: string; line: number; property: string; value: string; type: string; match: string; token?: string; text: string }[];
}

function runRepo(spec: RepoSpec, pie: TokenSet): RepoResult {
  const root = join(corpus, spec.root);
  const files: string[] = [];
  for (const d of spec.dirs) walk(join(root, d), files);
  const t0 = performance.now();
  const facts: StyleFacts = emptyFacts();
  const styleFiles = files.filter((f) => /\.(css|scss|vue)$/.test(f));
  const markupFiles = files.filter((f) => /\.(tsx|jsx|vue|html)$/.test(f));
  const rawSource = new Map<object, string>();
  for (const f of styleFiles) {
    const src = readFileSync(f, "utf8");
    const rel = relative(corpus, f);
    const before = facts.raw.length;
    if (f.endsWith(".vue")) for (const b of vueStyleBlocks(src)) extractStylesheet(b.content, rel, b.lang, facts, REM, b.line);
    else extractStylesheet(src, rel, f.endsWith(".scss") ? "scss" : "css", facts, REM);
    for (const r of facts.raw.slice(before)) rawSource.set(r, f.endsWith(".vue") ? "component style" : "style file");
  }
  // The token set: PIE when the app installs it, else the repo's own variables.
  const pkgPaths = spec.dirs.map((d) => join(root, d, "package.json"));
  let usesPie = false;
  for (const p of [...pkgPaths, join(root, "package.json")]) {
    try {
      if (/@justeat(takeaway)?\/pie-(design-tokens|css)/.test(readFileSync(p, "utf8"))) usesPie = true;
    } catch {}
  }
  // Token definitions come from the whole repo (a monorepo's theme often lives
  // in a shared package); uses and raw values only from the scanned folders.
  const defFacts: StyleFacts = emptyFacts();
  const allStyle: string[] = [];
  walk(root, allStyle, false);
  for (const f of allStyle.filter((x) => /\.(css|scss|vue)$/.test(x))) {
    const src = readFileSync(f, "utf8");
    const rel = relative(corpus, f);
    if (f.endsWith(".vue")) for (const b of vueStyleBlocks(src)) extractStylesheet(b.content, rel, b.lang, defFacts, REM, b.line);
    else extractStylesheet(src, rel, f.endsWith(".scss") ? "scss" : "css", defFacts, REM);
  }
  const local = setFromDefinitions(`${spec.name} (own variables)`, defFacts.definitions, REM);
  let installed: TokenSet | undefined;
  for (const d of [...spec.dirs.map((x) => join(root, x)), root]) {
    const p = join(d, "node_modules/@justeat/pie-design-tokens");
    try {
      statSync(join(p, "package.json"));
      installed = loadPie(p);
      break;
    } catch {}
  }
  const set = usesPie ? (installed ?? pie) : local;
  const themeNames = themeNamesOf(set);
  const tw: TailwindHit[] = [];
  for (const f of markupFiles) tw.push(...extractTailwind(readFileSync(f, "utf8"), relative(corpus, f), themeNames, REM));
  const matcher = makeMatcher(set);
  // References.
  const uses = { setVar: 0, localVar: 0, unknownVar: 0, scssVar: 0, tailwindTheme: 0, tailwindScale: 0 };
  const unknownPrefix = new Map<string, number>();
  const flags = { globalDirect: 0, globalNoAlias: 0, deprecated: 0, deprecatedExamples: [] as string[], globalDirectExamples: [] as string[] };
  for (const r of facts.references) {
    if (r.kind === "scss-var") {
      uses.scssVar++;
      continue;
    }
    const tok = set.tokens.get(r.name);
    if (tok) {
      uses.setVar++;
      if (set.adapter === "pie" && tok.systemTier === "global") {
        flags.globalDirect++;
        const aliases = [...set.tokens.values()].filter((a) => a.aliasOf === r.name && a.systemTier === "alias").map((a) => a.name);
        if (aliases.length === 0) flags.globalNoAlias++;
        if (flags.globalDirectExamples.length < 5) flags.globalDirectExamples.push(`${r.file}:${r.line} ${r.property}: ${r.name} → use ${aliases.slice(0, 2).join(" or ") || "(no alias)"}${aliases.length > 2 ? ` (+${aliases.length - 2})` : ""}`);
      }
      if (tok.deprecated) {
        flags.deprecated++;
        if (flags.deprecatedExamples.length < 5) flags.deprecatedExamples.push(`${r.file}:${r.line} ${r.name} → ${tok.deprecated.replacement ?? "?"}`);
      }
    } else if (local.tokens.has(r.name)) uses.localVar++;
    else {
      uses.unknownVar++;
      const p = r.name.split("-").slice(0, 4).join("-");
      unknownPrefix.set(p, (unknownPrefix.get(p) ?? 0) + 1);
    }
  }
  for (const h of tw) {
    if (h.bucket === "theme") uses.tailwindTheme++;
    if (h.bucket === "scale") uses.tailwindScale++;
  }
  // Raw values: style raws plus Tailwind arbitrary values.
  type Row = { file: string; line: number; property: string; value: string; type: string; normalized: string; source: string };
  const rows: Row[] = facts.raw.map((r) => ({ ...r, source: rawSource.get(r) ?? "style file" }));
  for (const h of tw) if (h.bucket === "arbitrary" && h.type && h.normalized) rows.push({ file: h.file, line: h.line, property: `tw:${h.utility}`, value: h.className, type: h.type, normalized: h.normalized, source: "tailwind" });
  const twProp = (p: string) => (p.startsWith("tw:") ? ({ "tw:bg": "background", "tw:text": "color", "tw:border": "border-color", "tw:p": "padding", "tw:m": "margin", "tw:gap": "gap", "tw:rounded": "border-radius" } as Record<string, string>)[p] ?? p.slice(3) : p);
  const shadowTokens = new Map<string, string>();
  for (const t of set.tokens.values()) if (t.resolved?.literal) shadowTokens.set(t.resolved.literal.replace(/\s+/g, " ").toLowerCase(), t.name);
  const matched = rows.map((r) => {
    const m = r.type === "shadow" ? (shadowTokens.has(r.normalized) ? { kind: "exact" as const, token: shadowTokens.get(r.normalized) ?? "", alternatives: 1 } : { kind: "none" as const, alternatives: 0 }) : matcher.match(r.type, r.normalized, twProp(r.property));
    return { ...r, m };
  });
  const byType: Record<string, number> = {};
  const byMatch = { exact: 0, close: 0, none: 0 };
  const bySource: Record<string, number> = {};
  const repeats = new Map<string, number>();
  for (const r of matched) {
    byType[r.type] = (byType[r.type] ?? 0) + 1;
    byMatch[r.m.kind]++;
    bySource[r.source] = (bySource[r.source] ?? 0) + 1;
    const k = `${r.type} ${r.normalized}`;
    repeats.set(k, (repeats.get(k) ?? 0) + 1);
  }
  // Grouped section size (file, property, normalized value) with up to 5 lines.
  const groups = new Map<string, { file: string; property: string; type: string; value: string; count: number; lines: number[]; match: unknown }>();
  for (const r of matched) {
    const k = `${r.file}|${r.property}|${r.normalized}`;
    const g = groups.get(k) ?? { file: r.file, property: r.property, type: r.type, value: r.normalized, count: 0, lines: [], match: { kind: r.m.kind, token: r.m.token } };
    g.count++;
    if (g.lines.length < 5) g.lines.push(r.line);
    groups.set(k, g);
  }
  const usesGrouped = new Map<string, { file: string; token: string; kind: string; count: number }>();
  for (const r of facts.references) {
    const k = `${r.file}|${r.name}|${r.kind}`;
    const g = usesGrouped.get(k) ?? { file: r.file, token: r.name, kind: r.kind, count: 0 };
    g.count++;
    usesGrouped.set(k, g);
  }
  const section = { sets: [{ name: set.name, adapter: set.adapter, version: set.version, tokens: set.tokens.size }], uses: [...usesGrouped.values()], raw: [...groups.values()] };
  const byToken = new Map<string, { token: string; kind: string; count: number; files: Set<string> }>();
  for (const r of facts.references) {
    const g = byToken.get(r.name) ?? { token: r.name, kind: r.kind, count: 0, files: new Set<string>() };
    g.count++;
    g.files.add(r.file);
    byToken.set(r.name, g);
  }
  const rawByValue = new Map<string, { type: string; value: string; count: number; files: Set<string>; match: unknown }>();
  for (const r of matched) {
    const k = `${r.type}|${r.normalized}`;
    const g = rawByValue.get(k) ?? { type: r.type, value: r.normalized, count: 0, files: new Set<string>(), match: { kind: r.m.kind, token: r.m.token } };
    g.count++;
    g.files.add(r.file);
    rawByValue.set(k, g);
  }
  const compact = { sets: section.sets, uses: [...byToken.values()].map((g) => ({ ...g, files: g.files.size })), raw: [...rawByValue.values()].map((g) => ({ ...g, files: [...g.files].slice(0, 20) })) };
  const sectionUngrouped = { uses: facts.references, raw: matched.map(({ m, ...r }) => ({ ...r, match: { kind: m.kind, token: m.token } })) };
  // Detection on the set itself (for PIE, blind: tiers stripped first).
  const compNames = componentNamesOf(files);
  const compDirs = new Set(files.filter((f) => /\.(tsx|jsx|vue)$|\.component\.ts$/.test(f)).map((f) => relative(corpus, f).split("/").slice(0, -1).join("/")));
  const det = detectTiers(set.adapter === "pie" ? stripTiers(set) : set, compNames, undefined, compDirs);
  if (spec.name === "payload/ui" && handMap) {
    for (const mg of MARGINS) {
      const d2 = detectTiers(set, compNames, mg, compDirs);
      const rowsH = readFileSync(handMap, "utf8").trim().split("\n").map((l) => l.split("\t"));
      let assignedN = 0;
      let ok = 0;
      let okClear = 0;
      let assignedClear = 0;
      const misses: string[] = [];
      for (const [n = "", truth = "", kind = ""] of rowsH) {
        const got = d2.assigned.get(n);
        if (!got) continue;
        assignedN++;
        if (kind === "clear") assignedClear++;
        if (got === truth) { ok++; if (kind === "clear") okClear++; } else misses.push(`${n}: detected ${got}, hand ${truth}${kind === "clear" ? "" : " (type scale)"}`);
      }
      handResults.push({ margin: mg, sampled: rowsH.length, assigned: assignedN, correct: ok, accuracy: Math.round((ok / assignedN) * 1000) / 10, clearAccuracy: Math.round((okClear / assignedClear) * 1000) / 10, unassigned: rowsH.length - assignedN, setUnassignedShare: Math.round((d2.unassigned.length / set.tokens.size) * 1000) / 10, tiered: d2.tiered, misses });
    }
  }
  const sampleNames: Record<string, string[]> & { unassigned?: string[] } = {};
  for (const [n, t] of det.assigned) {
    const arr = sampleNames[t] ?? [];
    if (arr.length < 6) arr.push(n);
    sampleNames[t] = arr;
  }
  sampleNames.unassigned = det.unassigned.slice(0, 6);
  const timeMs = Math.round(performance.now() - t0);
  // Noise sample: 50 rows, seeded.
  const rand = rng(Number(args.get("--seed") ?? 42));
  const pool = [...matched];
  const sample: RepoResult["sample"] = [];
  const cache = new Map<string, string[]>();
  const excludeIds = new Set((args.get("--exclude") ? readFileSync(args.get("--exclude") ?? "", "utf8").trim().split("\n").map((l) => { const o = JSON.parse(l) as { file: string; line: number; value: string }; return `${o.file}|${o.line}|${o.value}`; }) : []));
  for (let i = pool.length - 1; i >= 0; i--) { const r = pool[i]; if (r && excludeIds.has(`${r.file}|${r.line}|${r.value}`)) pool.splice(i, 1); }
  while (pool.length && sample.length < 50) {
    const i = Math.floor(rand() * pool.length);
    const [r] = pool.splice(i, 1);
    if (!r) break;
    sample.push({ file: r.file, line: r.line, property: r.property, value: r.value, type: r.type, match: r.m.kind, ...(r.m.token ? { token: r.m.token } : {}), text: lineText(join(corpus, r.file), r.line, cache) });
  }
  return {
    name: spec.name,
    files: { styles: styleFiles.length, markup: markupFiles.length },
    declarations: facts.declarations,
    parseErrors: facts.parseErrors,
    set: { name: set.name, adapter: set.adapter, ...(set.version ? { version: set.version } : {}), tokens: set.tokens.size, tiersSource: set.adapter === "pie" ? "known" : det.tiered ? "detected" : "none" },
    uses,
    unknownVarPrefixes: [...unknownPrefix.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
    localDefinitions: local.tokens.size,
    raw: { total: matched.length, byType, byMatch, bySource, topRepeats: [...repeats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10) },
    computed: facts.computed,
    flags,
    detection: { tiered: det.tiered, reason: det.reason, counts: det.counts, downwardShare: Math.round(det.downwardShare * 100) / 100, sample: sampleNames },
    timeMs,
    sectionBytes: { grouped: JSON.stringify(section).length, ungrouped: JSON.stringify(sectionUngrouped).length, compact: JSON.stringify(compact).length },
    sample,
  };
}

const handResults: unknown[] = [];

function stripTiers(set: TokenSet): TokenSet {
  const tokens = new Map([...set.tokens].map(([k, t]) => {
    const { tier: _t, systemTier: _s, ...rest } = t;
    return [k, rest];
  }));
  return { ...set, tokens, tiersSource: "none" };
}

function pieBlindAccuracy(pie: TokenSet, margin: number) {
  const det = detectTiers(stripTiers(pie), new Set(), margin);
  let withTruth = 0;
  let correct = 0;
  const wrong: string[] = [];
  const confusion: Record<string, number> = {};
  for (const [name, tier] of det.assigned) {
    const truth = pie.tokens.get(name)?.tier;
    if (!truth) continue;
    withTruth++;
    if (truth === tier) correct++;
    else if (wrong.length < 12) wrong.push(`${name}: detected ${tier}, PIE ${pie.tokens.get(name)?.systemTier}`);
    const k = `${pie.tokens.get(name)?.systemTier}→${tier}`;
    confusion[k] = (confusion[k] ?? 0) + 1;
  }
  const truthTotal = [...pie.tokens.values()].filter((t) => t.tier).length;
  return { tokens: pie.tokens.size, withTruth: truthTotal, assignedWithTruth: withTruth, correct, accuracy: withTruth ? Math.round((correct / withTruth) * 1000) / 10 : 0, unassignedShare: Math.round((det.unassigned.length / pie.tokens.size) * 1000) / 10, tiered: det.tiered, reason: det.reason, confusion, wrong, deprecatedLoaded: [...pie.tokens.values()].filter((t) => t.deprecated).length };
}

function runFixture(pie: TokenSet) {
  const expected = JSON.parse(readFileSync(join(fixtureDir, "expected.json"), "utf8")) as { flagged: { file: string; value: string }[]; notFlagged: { file: string; value: string }[] };
  const files: string[] = [];
  walk(join(fixtureDir, "src"), files);
  const facts = emptyFacts();
  const tw: TailwindHit[] = [];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const rel = relative(fixtureDir, f);
    if (f.endsWith(".vue")) for (const b of vueStyleBlocks(src)) extractStylesheet(b.content, rel, b.lang, facts, REM, b.line);
    else if (/\.(css|scss)$/.test(f)) extractStylesheet(src, rel, f.endsWith(".scss") ? "scss" : "css", facts, REM);
    if (/\.(tsx|vue)$/.test(f)) tw.push(...extractTailwind(src, rel, themeNamesOf(pie), REM));
  }
  const found = [...facts.raw.map((r) => `${r.file}|${r.value.toLowerCase()}`), ...tw.filter((h) => h.bucket === "arbitrary").map((h) => `${h.file}|${h.className.toLowerCase()}`)];
  const missed = expected.flagged.filter((e) => !found.includes(`${e.file}|${e.value.toLowerCase()}`));
  const wronglyFlagged = expected.notFlagged.filter((e) => found.includes(`${e.file}|${e.value.toLowerCase()}`));
  return { planted: expected.flagged.length, missed, controls: expected.notFlagged.length, wronglyFlagged, foundTotal: found.length };
}

mkdirSync(outDir, { recursive: true });
const pie = loadPie(pieDir);
const results = REPOS.map((r) => runRepo(r, pie));
const blind = MARGINS.map((m) => ({ margin: m, ...pieBlindAccuracy(pie, m) }));
const fixture = runFixture(pie);
writeFileSync(join(outDir, "t0-results.json"), JSON.stringify({ blind, payloadHand: handResults, fixture, results }, null, 2));
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "–");
for (const r of results) {
  console.log(`\n## ${r.name}  (${r.files.styles} style files, ${r.files.markup} markup files, ${r.declarations} declarations, ${r.timeMs} ms)`);
  console.log(`set: ${r.set.name} ${r.set.version ?? ""} · ${r.set.tokens} tokens · tiers ${r.set.tiersSource} · local defs ${r.localDefinitions}`);
  console.log(`uses: ${JSON.stringify(r.uses)} · unknown var prefixes ${JSON.stringify(r.unknownVarPrefixes)}`);
  console.log(`raw: ${r.raw.total} ${JSON.stringify(r.raw.byType)} match ${JSON.stringify(r.raw.byMatch)} source ${JSON.stringify(r.raw.bySource)} computed ${r.computed}`);
  console.log(`top: ${r.raw.topRepeats.map(([k, n]) => `${k}×${n}`).join(", ")}`);
  console.log(`flags: global-direct ${r.flags.globalDirect} (no alias ${r.flags.globalNoAlias}) ${JSON.stringify(r.flags.globalDirectExamples.slice(0, 3))}, deprecated ${r.flags.deprecated} ${JSON.stringify(r.flags.deprecatedExamples)}`);
  console.log(`detection: ${r.detection.tiered ? "TIERED" : "no tiers"} (${r.detection.reason}) ${JSON.stringify(r.detection.counts)} down ${r.detection.downwardShare}`);
  console.log(`  sample ${JSON.stringify(r.detection.sample)}`);
  console.log(`section bytes: grouped ${r.sectionBytes.grouped}, ungrouped ${r.sectionBytes.ungrouped}; matched share ${pct(r.raw.byMatch.exact + r.raw.byMatch.close, r.raw.total)}`);
}
for (const b of blind) console.log(`\n## PIE blind, margin ${b.margin}: accuracy ${b.accuracy}% of ${b.assignedWithTruth} assigned, unassigned ${b.unassignedShare}%, ${JSON.stringify(b.confusion)}, deprecated loaded ${b.deprecatedLoaded}`);
console.log(`\n## Payload hand map: ${JSON.stringify(handResults, null, 1)}`);
console.log(`\n## Seeded fixture: planted ${fixture.planted}, missed ${fixture.missed.length} ${JSON.stringify(fixture.missed)}; controls ${fixture.controls}, wrongly flagged ${fixture.wronglyFlagged.length} ${JSON.stringify(fixture.wronglyFlagged)}`);
