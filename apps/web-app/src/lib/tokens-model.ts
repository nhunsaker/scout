/**
 * Design tokens (preview): the repos' token sections merged per token set, for
 * the Tokens pages and a component's Tokens tab. Pure functions, no React.
 */
import type { RepoTokens } from "@scoutui/web-shared";

export type Section = NonNullable<RepoTokens["tokens"]>;
export type SetInfo = Section["sets"][number];
export type Def = SetInfo["tokens"][number];
export type MatchKind = Section["raw"][number]["match"]["kind"];

/** A component a use belongs to, across repos. */
export type Owner = { repo: string; name: string; file: string; componentId?: string };
export type Place = { repo: string; file: string; lines: number[]; owners: Owner[] };

export type MergedUse = { count: number; repos: Set<string>; owners: Map<string, { owner: Owner; count: number }> };
export type MergedRaw = { key: string; type: string; value: string; count: number; repos: Set<string>; places: Place[]; sources: Set<string>; match: Section["raw"][number]["match"] };
export type MergedFlag = { kind: string; token: string; count: number; repos: Set<string>; suggest: string[]; places: Place[] };

export type MergedSet = {
  /** The switcher value: the set's name, or `<repo> (own variables)` for a repo's own CSS variables. */
  id: string;
  name: string;
  adapter: string;
  versions: string[];
  tiers: string;
  tiersReason?: string;
  isDesignSystem: boolean;
  tokenCount: number;
  repos: string[];
  defs: Map<string, Def>;
  uses: Map<string, MergedUse>;
  localUses: number;
  raw: Map<string, MergedRaw>;
  flags: Map<string, MergedFlag>;
};

export const TIER_ORDER = ["primitive", "semantic", "component"] as const;
export const GLOBAL_STYLES = "global styles";

const ownerKey = (o: Owner) => `${o.repo}|${o.file}|${o.name}`;

export function mergeTokens(repos: RepoTokens[]): MergedSet[] {
  const bySet = new Map<string, MergedSet>();
  for (const repo of repos) {
    const section = repo.tokens;
    const set = section?.sets[0];
    if (!section || !set) continue;
    const id = set.adapter === "css-vars" ? `${repo.repoId} (own variables)` : set.name;
    let m = bySet.get(id);
    if (!m) {
      m = {
        id, name: set.name, adapter: set.adapter, versions: [], tiers: set.tiers, ...(set.tiersReason ? { tiersReason: set.tiersReason } : {}),
        isDesignSystem: section.isDesignSystem === true, tokenCount: 0, repos: [], defs: new Map(), uses: new Map(), localUses: 0, raw: new Map(), flags: new Map(),
      };
      bySet.set(id, m);
    }
    const ownerByKey = new Map((section.components ?? []).map((c) => [c.key, { repo: repo.repoId, name: c.name, file: c.file, ...(c.componentId ? { componentId: c.componentId } : {}) } satisfies Owner]));
    const placeOf = (p: { file: string; lines: number[]; components?: string[] | undefined }): Place => ({
      repo: repo.repoId, file: p.file, lines: p.lines, owners: (p.components ?? []).flatMap((k) => ownerByKey.get(k) ?? []),
    });
    m.repos.push(repo.repoId);
    if (set.version && !m.versions.includes(set.version)) m.versions.push(set.version);
    m.tokenCount = Math.max(m.tokenCount, set.tokenCount);
    for (const d of set.tokens) if (!m.defs.has(d.name)) m.defs.set(d.name, d);
    for (const u of section.uses) {
      if (!u.set) {
        m.localUses += u.count;
        continue;
      }
      const e = m.uses.get(u.token) ?? { count: 0, repos: new Set<string>(), owners: new Map() };
      e.count += u.count;
      e.repos.add(repo.repoId);
      for (const c of u.components ?? []) {
        const owner = ownerByKey.get(c.key);
        if (!owner) continue;
        const k = ownerKey(owner);
        const prev = e.owners.get(k);
        e.owners.set(k, { owner, count: (prev?.count ?? 0) + c.count });
      }
      m.uses.set(u.token, e);
    }
    for (const r of section.raw) {
      const key = `${r.type}|${r.value}`;
      const e = m.raw.get(key) ?? { key, type: r.type, value: r.value, count: 0, repos: new Set<string>(), places: [], sources: new Set<string>(), match: r.match };
      e.count += r.count;
      e.repos.add(repo.repoId);
      for (const p of r.places) e.places.push(placeOf(p));
      for (const s of r.sources) e.sources.add(s);
      m.raw.set(key, e);
    }
    for (const f of section.flags) {
      const key = `${f.kind}|${f.token}`;
      const e = m.flags.get(key) ?? { kind: f.kind, token: f.token, count: 0, repos: new Set<string>(), suggest: f.suggest, places: [] };
      e.count += f.count;
      e.repos.add(repo.repoId);
      for (const p of f.places ?? []) e.places.push(placeOf(p));
      m.flags.set(key, e);
    }
  }
  // Shared token sets (a package or file) first, then each repo's own variables.
  return [...bySet.values()].sort((a, b) => Number(a.adapter === "css-vars") - Number(b.adapter === "css-vars") || b.repos.length - a.repos.length || a.id.localeCompare(b.id));
}

/** The token types a token's value suggests, for the Type filter. */
export function tokenType(d: Def): string {
  const v = (d.resolved ?? d.value).trim().toLowerCase();
  if (/^(#|rgb|hsl|oklch|transparent|white|black)/.test(v)) return "color";
  if (/\d(ms|s)\b/.test(v) && /^[\d.]+m?s$/.test(v)) return "duration";
  if (/^-?[\d.]+(px|rem|em)?$/.test(v)) return "dimension";
  if (/\d+px .*\d+px/.test(v) || v.includes("rgba(")) return "shadow";
  if (/cubic-bezier|ease/.test(v)) return "easing";
  return "other";
}

/** How a token resolves: the token, then each token it points at, to the literal. */
export function chainOf(set: MergedSet, name: string): Def[] {
  const chain: Def[] = [];
  const seen = new Set<string>();
  let cur = set.defs.get(name);
  while (cur && !seen.has(cur.name)) {
    seen.add(cur.name);
    chain.push(cur);
    cur = cur.aliasOf ? set.defs.get(cur.aliasOf) : undefined;
  }
  return chain;
}

/** The components a token is used by, most uses first; uses no component claims are global styles. */
export function ownersOfUse(use: MergedUse | undefined): { name: string; owner?: Owner; count: number }[] {
  if (!use) return [];
  const rows: { name: string; owner?: Owner; count: number }[] = [...use.owners.values()].map(({ owner, count }) => ({ name: owner.name, owner, count })).sort((a, b) => b.count - a.count);
  const owned = rows.reduce((n, r) => n + r.count, 0);
  if (use.count > owned) rows.push({ name: GLOBAL_STYLES, count: use.count - owned });
  return rows;
}

/** A link to a component's page, when the scan matched it to one of Scout's components. */
export function ownerHref(o: Owner): string | undefined {
  return o.componentId ? `/repos/${encodeURIComponent(o.repo)}/components/${encodeURIComponent(o.componentId)}?tab=tokens` : undefined;
}

/** Everything one component's styles hold: its token uses, flags and hard-coded values. */
export function componentTokens(repos: RepoTokens[], repoId: string, componentId: string) {
  const sets = mergeTokens(repos.filter((r) => r.repoId === repoId));
  const set = sets[0];
  if (!set) return null;
  const mine = (o: Owner) => o.componentId === componentId;
  const uses = [...set.uses].flatMap(([token, u]) => {
    const count = [...u.owners.values()].filter((e) => mine(e.owner)).reduce((n, e) => n + e.count, 0);
    return count ? [{ token, count, def: set.defs.get(token), flag: [...set.flags.values()].find((f) => f.token === token && f.places.some((p) => p.owners.some(mine))) }] : [];
  });
  const raw = [...set.raw.values()].filter((r) => r.places.some((p) => p.owners.some(mine)));
  return { set, uses, raw };
}

/**
 * The order to suggest replacement tokens in: one the repos already use first
 * (the team's habit), then the plainest name (no link, strong, italic or state
 * word), then the shortest.
 */
export function suggestionOrder(names: readonly string[], usesOf: (name: string) => number): string[] {
  const plainness = (n: string) => (n.match(/-(link|strong|italic|hover|active|pressed|disabled)\b/g) ?? []).length;
  return [...names].sort((a, b) => usesOf(b) - usesOf(a) || plainness(a) - plainness(b) || a.length - b.length || a.localeCompare(b));
}

/** How serious a problem is (FigJam "who each view is for", V2): 1 will break … 5 review. */
export type Severity = 1 | 2 | 3 | 4 | 5 | 6;
export const SEVERITY_LABEL: Record<Severity, "Will break" | "Fix" | "Review"> = { 1: "Will break", 2: "Fix", 3: "Fix", 4: "Fix", 5: "Review", 6: "Review" };

/** One thing to fix, about one token: what is wrong, what to use instead, and where. */
export type Problem = {
  severity: Severity;
  kind: "deprecated" | "direct" | "hard-coded" | "close" | "no-token";
  /** The token the problem is about: the one used wrongly, or the one a hard-coded value should become; empty for a value with no token. */
  token: string;
  /** What to use instead (the replacement or suggested alias), or the token itself for hard-coded values. */
  use: string;
  /** For hard-coded values: the value written now. */
  value?: string;
  count: number;
  places: Place[];
  /** Short action for lists, e.g. "used directly 4× → use --dt-font-caption-size". */
  action: string;
  /** For hard-coded values: where they were found (style file, component style, tailwind). */
  sources?: string[];
};

/**
 * The set's problems, most serious first: deprecated tokens (will break), a
 * colour global used directly (it doesn't follow dark or high-contrast modes),
 * hard-coded values with an exact token, other globals used directly, then
 * close matches to review. Hard-coded values with no token aren't problems.
 */
export function problemsOf(set: MergedSet): Problem[] {
  const usesOf = (n: string) => set.uses.get(n)?.count ?? 0;
  const out: Problem[] = [];
  for (const f of set.flags.values()) {
    const def = set.defs.get(f.token);
    const use = suggestionOrder(f.suggest, usesOf)[0] ?? "";
    if (f.kind === "deprecated") {
      out.push({ severity: 1, kind: "deprecated", token: f.token, use, count: f.count, places: f.places, action: `deprecated, used ${f.count}×${use ? ` → use ${use}` : ""}` });
    } else if (f.kind.endsWith("-direct")) {
      const colour = def ? tokenType(def) === "color" : false;
      out.push({ severity: colour ? 2 : 4, kind: "direct", token: f.token, use, count: f.count, places: f.places, action: `used directly ${f.count}×${use ? ` → use ${use}` : ""}` });
    }
  }
  for (const r of set.raw.values()) {
    if (!r.match.token || r.match.kind === "none") {
      // No token has this value: nothing to swap in yet, so it's the last thing to review (add a token, or use the nearest).
      out.push({ severity: 6, kind: "no-token", token: "", use: "", value: r.value, count: r.count, places: r.places, sources: [...r.sources], action: `${r.count} hard-coded ${r.value}: no token has this value; add one or use the nearest` });
      continue;
    }
    const close = r.match.kind === "close";
    out.push({
      severity: close ? 5 : 3, kind: close ? "close" : "hard-coded", token: r.match.token, use: r.match.token, value: r.value, count: r.count, places: r.places, sources: [...r.sources],
      action: close ? `${r.count} hard-coded ${r.value} is close to it (${r.match.distance}); check before swapping` : `${r.count} hard-coded ${r.value} could use it`,
    });
  }
  return out.sort((a, b) => a.severity - b.severity || b.count - a.count || a.token.localeCompare(b.token) || (a.value ?? "").localeCompare(b.value ?? ""));
}

/** The most serious problem per token, for the inventory's Problem column. */
export function worstProblemByToken(problems: Problem[]): Map<string, Problem> {
  const m = new Map<string, Problem>();
  for (const p of problems) if (p.token && !m.has(p.token)) m.set(p.token, p);
  return m;
}

/**
 * Prompts a team pastes into its coding agent to fix problems, one per repo
 * (an agent works in one repo at a time). Plain text from the scan: file
 * paths, lines, token names and values. Scout itself changes no code.
 */
export function fixPrompts(allProblems: Problem[], ctx: { setName: string; version?: string; commits: Map<string, string | undefined> }): { repo: string; text: string; problems: number; places: number }[] {
  // A value with no token has nothing to swap in, so it isn't part of a fix prompt.
  const problems = allProblems.filter((p) => p.kind !== "no-token");
  const repos = [...new Set(problems.flatMap((p) => p.places.map((pl) => pl.repo)))];
  return repos.map((repo) => {
    const mine = problems.map((p) => ({ ...p, places: p.places.filter((pl) => pl.repo === repo) })).filter((p) => p.places.length);
    const commit = ctx.commits.get(repo);
    const set = `${ctx.setName}${ctx.version ? ` design tokens ${ctx.version}` : " design tokens"}`;
    const lines: string[] = [];
    lines.push(`Fix design token problems found by Scout in ${repo} (${set}).`, "");
    lines.push("Context");
    if (mine.some((p) => p.kind === "direct")) {
      lines.push(
        `- ${ctx.setName} has primitive (global) tokens, which are raw values, and semantic (alias) tokens, which are named for a purpose and point at a global. Its rule: use the semantic tokens; don't use globals directly.`,
        "- Each replacement for a global below points at that same global, so the rendered value stays the same in the default mode.",
      );
    }
    if (mine.some((p) => p.kind === "deprecated")) lines.push(`- Deprecated tokens will be removed from ${ctx.setName}; each has a named replacement.`);
    if (mine.some((p) => p.kind === "hard-coded" || p.kind === "close")) lines.push("- Hard-coded values should come from the token with the same value, so they follow theme and mode changes.");
    lines.push("", `Changes${commit ? ` (from the scan of commit ${commit.slice(0, 7)}; lines may have moved since)` : " (lines may have moved since the scan)"}`);
    mine.forEach((p, i) => {
      const head =
        p.kind === "deprecated" ? `Replace the deprecated var(${p.token}) with var(${p.use}):`
          : p.kind === "direct" ? `Replace var(${p.token}) with var(${p.use}):`
            : p.kind === "close" ? `Replace the hard-coded ${p.value} with var(${p.use}) (close, not equal; check the result looks right before keeping it):`
              : `Replace the hard-coded ${p.value} with var(${p.use}):`;
      lines.push(`${i + 1}. ${head}`);
      for (const pl of p.places) lines.push(`   - ${pl.file}:${pl.lines.join(", ")}${pl.owners.length ? ` (${pl.owners.map((o) => o.name).join(", ")})` : ""}`);
      if (p.kind === "direct" && /font-size|line-height|size-\d/.test(p.token)) lines.push("   Keep any surrounding calc(... * 1px): the replacement is unitless, like the original.");
    });
    lines.push(
      "",
      "Rules",
      "- Change only these lines. Don't reformat or touch anything else.",
      "- If a line no longer has the token or value named, skip it and say so.",
      "- Run the project's lint and tests, then list what you changed, file by file.",
    );
    return { repo, text: lines.join("\n"), problems: mine.length, places: mine.reduce((n, p) => n + p.places.length, 0) };
  });
}
