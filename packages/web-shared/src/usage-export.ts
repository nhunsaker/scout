/**
 * The usage file a design system's Storybook reads (`scout-usage.json`): per component of the packages it names, how
 * products use it — uses, repos, versions, props with their values, the most common prop combinations, deprecation and
 * a monthly trend. Built from what the dashboard already stores; `buildUsageFile` is the pure part.
 *
 * Safe to publish by default, because a design system's Storybook is often public: counts only, no repo names, file
 * paths or commit ids, and a prop value is listed only when it reads as an option (a boolean, a number or a short
 * token). Labels, URLs and other free text are counted as `other`. `includeRepos` adds repo names.
 */
import type { ComponentDetailHead, GovernanceRecord, OccurrencePropChip, PackageComponentRow, PackageRepoVersionCell } from "./dto.js";
import { propGroup } from "./prop-group.js";

export const USAGE_FILE_FORMAT = "scout-usage/1";

/** What one repo's latest scan says about one component, as the reader gathered it. */
export type UsageExportRepoInput = {
  repoId: string;
  head: Pick<ComponentDetailHead, "props" | "events" | "hasDeclaredApi" | "summary">;
  /** Each use's props, from the repo's latest scan. */
  uses: OccurrencePropChip[][];
  /** The component's uses in each of the repo's scans, oldest first. */
  history: { t: string; value: number }[];
};

export type UsageExportPackageInput = {
  packageName: string;
  cells: PackageRepoVersionCell[];
  components: { row: PackageComponentRow; repos: UsageExportRepoInput[] }[];
};

export type UsageExportInput = {
  packages: UsageExportPackageInput[];
  governance: GovernanceRecord[];
  /** The package glob asked for, as given. */
  packageGlob: string;
  source: string;
  builtAt: string;
  includeRepos: boolean;
};

export type UsageExportValue = { value: string; count: number; isDefault?: true };

export type UsageExportProp = {
  name: string;
  /** Uses that pass the prop, by a written value, a variable or an expression. */
  set: number;
  /** Uses that leave it out and get its literal default. */
  defaulted: number;
  /** The declared literal default, when the scan read one. */
  default?: string;
  /** Values written as literals, most used first. Free text is folded into one `other` entry. */
  values: UsageExportValue[];
  /** Uses that pass a variable or an expression. */
  dynamic: number;
};

export type UsageExportDeprecation = { kind: "retired"; reason: string } | { kind: "superseded"; by: string } | { kind: "deprecated" };

export type UsageExportComponent = {
  package: string;
  /** The custom element tag, or the kebab-case name; the key the add-on matches a story's `component` to. */
  tag: string;
  /** Every name Scout records the component under, such as `PieButton` and `pie-button`. */
  names: string[];
  uses: number;
  repos: number;
  repoNames?: string[];
  versions: { version: string; repos: number; repoNames?: string[] }[];
  newestVersion: string | null;
  /** Repos on an older version than the newest in use. */
  reposBehind: number;
  deprecation: UsageExportDeprecation | null;
  props: UsageExportProp[];
  /** Declared props no use passes, in every repo that has the component. */
  unusedProps: string[];
  /** The most common sets of option values passed together, from uses that pass at least one. */
  combinations: { props: Record<string, string>; count: number }[];
  /** Uses at the end of each month, each repo carried forward from its last scan. */
  trend: { month: string; uses: number }[];
};

export type UsageExportFile = {
  format: typeof USAGE_FILE_FORMAT;
  builtAt: string;
  source: string;
  packages: string;
  repoNames: boolean;
  components: UsageExportComponent[];
};

const OPTION = /^(true|false|-?\d+(\.\d+)?|[A-Za-z0-9][A-Za-z0-9_-]{0,39})$/;
/** Props whose values are app data, never a component's options: names, labels, ids, links, form values. */
const FREE_TEXT_PROP = /^(id|key|name|value|label|title|placeholder|text|href|src|srcset|alt|to|for|form|action|aria.*|data-.*|.*(label|text|url|href|id|name)$)$/i;
const HANDLER = /^on[A-Z]/;
const OTHER = "other";
const TOP_COMBINATIONS = 5;
const TREND_MONTHS = 12;

/** Whether `value` may be published for prop `name`. */
export function isOptionValue(name: string, value: string): boolean {
  return !FREE_TEXT_PROP.test(name) && OPTION.test(value);
}

/** `PieButton` → `pie-button`; a tag stays as it is. */
export function tagOf(row: Pick<PackageComponentRow, "displayName" | "kind">): string {
  if (row.kind === "custom-element" || row.displayName.includes("-")) return row.displayName.toLowerCase();
  return row.displayName.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();
}

/** A glob over package names: `*` matches any run of characters, the rest literally. */
export function packageGlobMatcher(glob: string): (name: string) => boolean {
  const re = new RegExp(`^${glob.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  return (name) => re.test(name);
}

function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  const pb = b.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x).localeCompare(String(y));
  }
  return 0;
}

function deprecationOf(packageName: string, names: string[], deprecated: boolean, governance: GovernanceRecord[]): UsageExportDeprecation | null {
  const record =
    governance.find((g) => g.grain === "component" && g.targetPackage === packageName && g.targetExport !== null && names.includes(g.targetExport)) ??
    governance.find((g) => g.grain === "package" && g.targetPackage === packageName);
  if (record) {
    const d = record.disposition;
    return d.kind === "retired" ? { kind: "retired", reason: d.reason } : { kind: "superseded", by: d.by.exportName ? `${d.by.packageName}/${d.by.exportName}` : d.by.packageName };
  }
  return deprecated ? { kind: "deprecated" } : null;
}

function add<K>(map: Map<K, number>, key: K, n: number): void {
  if (n) map.set(key, (map.get(key) ?? 0) + n);
}

type PropTotals = { set: number; defaulted: number; dynamic: number; default?: string; values: Map<string, number> };

function mergeProps(repos: UsageExportRepoInput[]): { props: UsageExportProp[]; unused: string[] } {
  const totals = new Map<string, PropTotals>();
  const unusedIn = new Map<string, number>();
  const declaredIn = new Map<string, number>();
  for (const { head } of repos) {
    const events = new Set(head.events.map((e) => e.name));
    const calls = head.summary.footprint.callCount;
    for (const p of head.props) {
      const declared = p.status === "used" || p.status === "unused";
      if (declared) add(declaredIn, p.name, 1);
      if (p.verdict === "unused" || p.status === "unused") add(unusedIn, p.name, 1);
      // Spreads, events, attributes, styling and handlers (`onClick`) aren't options a story shows.
      if (p.name.startsWith("...") || HANDLER.test(p.name) || propGroup(p.name, declared, events, head.hasDeclaredApi) !== "prop") continue;
      const t = totals.get(p.name) ?? { set: 0, defaulted: 0, dynamic: 0, values: new Map<string, number>() };
      const literalDefault = p.declared?.hasDefault !== false ? (p.declared?.default ?? undefined) : undefined;
      if (literalDefault !== undefined && isOptionValue(p.name, literalDefault)) t.default = literalDefault;
      const dynamic = p.dynamicCount + p.references.reduce((n, r) => n + r.count, 0);
      // Set on the uses that pass it; a declared prop no use passes isn't set at all, whatever its omissions say.
      t.set += Math.min(calls, p.written.reduce((n, w) => n + w.count, 0) + dynamic);
      t.dynamic += dynamic;
      t.defaulted += p.defaultCount ?? 0;
      for (const w of p.written) add(t.values, isOptionValue(p.name, w.value) ? w.value : OTHER, w.count);
      totals.set(p.name, t);
    }
  }
  const props: UsageExportProp[] = [...totals]
    .filter(([, t]) => t.set > 0 || t.defaulted > 0)
    .map(([name, t]) => {
      const values: UsageExportValue[] = [...t.values].map(([value, count]) => ({ value, count }));
      if (t.default !== undefined && t.defaulted > 0) {
        const at = values.find((v) => v.value === t.default);
        if (at) {
          at.count += t.defaulted;
          at.isDefault = true;
        } else values.push({ value: t.default, count: t.defaulted, isDefault: true });
      }
      values.sort((a, b) => (a.value === OTHER ? 1 : 0) - (b.value === OTHER ? 1 : 0) || b.count - a.count || a.value.localeCompare(b.value));
      return { name, set: t.set, defaulted: t.defaulted, ...(t.default !== undefined ? { default: t.default } : {}), values, dynamic: t.dynamic };
    })
    .sort((a, b) => b.set - a.set || b.defaulted - a.defaulted || a.name.localeCompare(b.name));
  // Unused only when every repo that declares it leaves it unused.
  const unused = [...unusedIn].filter(([name, n]) => n === (declaredIn.get(name) ?? n)).map(([name]) => name).sort();
  return { props, unused };
}

function combinations(repos: UsageExportRepoInput[], propNames: Set<string>): UsageExportComponent["combinations"] {
  const counts = new Map<string, number>();
  for (const repo of repos) {
    for (const chips of repo.uses) {
      const picked = chips
        .filter((c): c is Extract<OccurrencePropChip, { kind: "literal" }> => c.kind === "literal" && propNames.has(c.name) && isOptionValue(c.name, c.value))
        .map((c) => [c.name, c.value] as const)
        .sort(([a], [b]) => a.localeCompare(b));
      if (picked.length) add(counts, JSON.stringify(picked), 1);
    }
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TOP_COMBINATIONS)
    .map(([key, count]) => ({ props: Object.fromEntries(JSON.parse(key) as [string, string][]), count }));
}

/** Month-end totals over the last `TREND_MONTHS` months, each repo carried forward from its last scan in or before the month. */
export function monthlyTrend(histories: { t: string; value: number }[][]): UsageExportComponent["trend"] {
  const months = new Set<string>();
  for (const h of histories) for (const p of h) months.add(p.t.slice(0, 7));
  const sorted = [...months].sort();
  if (!sorted.length) return [];
  const first = sorted[0] as string;
  const last = sorted[sorted.length - 1] as string;
  const all: string[] = [];
  let [year, month] = first.split("-").map(Number) as [number, number];
  for (let key = first; key <= last; key = `${year}-${String(month).padStart(2, "0")}`) {
    all.push(key);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return all.slice(-TREND_MONTHS).map((key) => ({
    month: key,
    uses: histories.reduce((sum, h) => {
      const upTo = h.filter((p) => p.t.slice(0, 7) <= key);
      return sum + (upTo.length ? (upTo[upTo.length - 1] as { value: number }).value : 0);
    }, 0),
  }));
}

/** The usage file for `input`: one entry per package and tag, merging the names Scout records a component under. */
export function buildUsageFile(input: UsageExportInput): UsageExportFile {
  const components: UsageExportComponent[] = [];
  for (const pkg of input.packages) {
    const byTag = new Map<string, { rows: PackageComponentRow[]; repos: UsageExportRepoInput[] }>();
    for (const c of pkg.components) {
      const entry = byTag.get(tagOf(c.row)) ?? { rows: [], repos: [] };
      entry.rows.push(c.row);
      entry.repos.push(...c.repos);
      byTag.set(tagOf(c.row), entry);
    }
    for (const [tag, { rows, repos }] of byTag) {
      const names = [...new Set(rows.map((r) => r.displayName))].sort();
      const repoIds = [...new Set(repos.filter((r) => r.head.summary.footprint.callCount > 0).map((r) => r.repoId))].sort();
      const versionRepos = new Map<string, Set<string>>();
      for (const cell of pkg.cells) {
        if (!repoIds.includes(cell.repoId)) continue;
        const v = cell.version ?? "unversioned";
        versionRepos.set(v, (versionRepos.get(v) ?? new Set()).add(cell.repoId));
      }
      const versioned = [...versionRepos.keys()].filter((v) => v !== "unversioned").sort(compareVersions);
      const newestVersion = versioned.length ? (versioned[versioned.length - 1] as string) : null;
      const reposBehind = new Set(versioned.filter((v) => v !== newestVersion).flatMap((v) => [...(versionRepos.get(v) ?? [])])).size;
      const { props, unused } = mergeProps(repos);
      // The history of a repo holding the component under two names sums both.
      const historyByRepo = new Map<string, Map<string, number>>();
      for (const r of repos) {
        const h = historyByRepo.get(r.repoId) ?? new Map<string, number>();
        for (const p of r.history) add(h, p.t, p.value);
        historyByRepo.set(r.repoId, h);
      }
      const histories = [...historyByRepo.values()].map((h) => [...h].sort(([a], [b]) => a.localeCompare(b)).map(([t, value]) => ({ t, value })));
      components.push({
        package: pkg.packageName,
        tag,
        names,
        uses: repos.reduce((n, r) => n + r.head.summary.footprint.callCount, 0),
        repos: repoIds.length,
        ...(input.includeRepos ? { repoNames: repoIds } : {}),
        versions: [...versionRepos]
          .sort(([a], [b]) => compareVersions(b, a))
          .map(([version, ids]) => ({ version, repos: ids.size, ...(input.includeRepos ? { repoNames: [...ids].sort() } : {}) })),
        newestVersion,
        reposBehind,
        deprecation: deprecationOf(pkg.packageName, names, rows.some((r) => r.deprecated), input.governance),
        props,
        unusedProps: unused,
        combinations: combinations(repos, new Set(props.map((p) => p.name))),
        trend: monthlyTrend(histories),
      });
    }
  }
  components.sort((a, b) => b.uses - a.uses || a.package.localeCompare(b.package) || a.tag.localeCompare(b.tag));
  return {
    format: USAGE_FILE_FORMAT,
    builtAt: input.builtAt,
    source: input.source,
    packages: input.packageGlob,
    repoNames: input.includeRepos,
    components,
  };
}
