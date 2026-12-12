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
