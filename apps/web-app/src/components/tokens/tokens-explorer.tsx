"use client";
/**
 * The Tokens page (design tokens preview), after FigJam draft 4: the summary on
 * top, then two lists that work like Scout's other pages: search, filter chips,
 * sortable columns, and every filter kept in the address so a view can be shared.
 *  T1 · tokens in use, with the components that use them
 *  T2 · hard-coded values, with the component each place belongs to
 * With no tiers (a repo's own variables), the tiers strip becomes families.
 */
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { Palette, Search } from "lucide-react";
import type { RepoTokens } from "@scoutui/web-shared";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ariaSort, SortButton, sortRows, useSort } from "@/components/ui/sortable";
import type { QueryParams } from "@/lib/query-string";
import {
  GLOBAL_STYLES, type MatchKind, type MergedRaw, type MergedSet, mergeTokens, type Owner, ownerHref, ownersOfUse, TIER_ORDER, tokenType,
} from "@/lib/tokens-model";
import { useQueryParamsState } from "@/lib/use-query-synced-state";
import { cn } from "@/lib/utils";

type View = "tokens" | "raw";
type Filters = { set: string; view: View; q: string; tier: string; type: string; component: string; flag: string; match: string; found: string };

const PARAMS = ["set", "view", "q", "tier", "type", "component", "flag", "match", "found"] as const;
const parseFilters = (p: URLSearchParams): Filters => ({
  set: p.get("set") ?? "", view: p.get("view") === "raw" ? "raw" : "tokens", q: p.get("q") ?? "", tier: p.get("tier") ?? "", type: p.get("type") ?? "",
  component: p.get("component") ?? "", flag: p.get("flag") ?? "", match: p.get("match") ?? "", found: p.get("found") ?? "",
});
const serializeFilters = (f: Filters): QueryParams =>
  PARAMS.flatMap((k) => (f[k] && !(k === "view" && f[k] === "tokens") ? [[k, f[k]] as const] : []));

export function TokensExplorer({ repos }: { repos: RepoTokens[] }) {
  const sets = useMemo(() => mergeTokens(repos), [repos]);
  const [filters, setFilters] = useQueryParamsState(PARAMS, parseFilters, serializeFilters);
  const set = sets.find((s) => s.id === filters.set) ?? sets[0];
  const update = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  const without = repos.filter((r) => !r.tokens).length;

  if (!set) {
    return (
      <div className="space-y-6">
        <Header />
        <EmptyState
          icon={<Palette className="size-6" />}
          title="No scan has read tokens yet."
          description="Add a tokens block to scout.config.json, or run scout scan --tokens, and the next scan fills this page. Older scans show no data here."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Header>
        <label className="inline-flex items-center gap-1.5">
          <span>Token set</span>
          <select
            aria-label="Token set"
            className="rounded-md border border-border bg-background px-2 py-0.5 text-xs text-foreground"
            value={set.id}
            onChange={(e) => update({ set: e.target.value, tier: "", component: "", flag: "" })}
          >
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id}
                {s.versions.length ? ` ${s.versions.join(", ")}` : ""}
              </option>
            ))}
          </select>
        </label>
        <Sep />
        <span>{describeSource(set)}</span>
        {set.isDesignSystem ? (
          <>
            <Sep />
            <Badge variant="outline">design system repo</Badge>
          </>
        ) : null}
        {without ? (
          <>
            <Sep />
            <span className="tabular-nums">
              {without} {without === 1 ? "repo has" : "repos have"} no token data yet
            </span>
          </>
        ) : null}
      </Header>

      <Summary set={set} onOpen={update} />

      <nav aria-label="Token lists" className="flex gap-1 border-b border-border/70 text-sm">
        {(
          [
            ["tokens", `Tokens in use ${[...set.uses.keys()].filter((t) => set.defs.has(t)).length}`],
            ["raw", `Hard-coded values ${set.raw.size}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-current={filters.view === key ? "page" : undefined}
            onClick={() => update({ view: key, q: "", component: "" })}
            className={cn("-mb-px border-b-2 px-3 py-2", filters.view === key ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </nav>

      {filters.view === "tokens" ? <TokenList set={set} filters={filters} update={update} /> : <RawList set={set} filters={filters} update={update} />}
    </div>
  );
}

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <header className="space-y-2">
      <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-display">
        Tokens <Badge variant="secondary">preview</Badge>
      </h1>
      {children ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">{children}</div> : null}
    </header>
  );
}

function Sep() {
  return (
    <span aria-hidden className="text-border">
      ·
    </span>
  );
}

function describeSource(set: MergedSet): string {
  const tiers = set.tiers === "known" ? "tiers from the set" : set.tiers === "declared" ? "tiers from your config" : set.tiers === "detected" ? "tiers detected by Scout" : "no tiers found";
  const from = set.adapter === "pie" ? "read from the installed PIE token package" : set.adapter === "dtcg" ? "read from a DTCG file" : "the repo's own CSS variables";
  if (set.adapter === "css-vars") return `${from} · ${tiers}`;
  const used = [...set.uses.keys()].filter((t) => set.defs.has(t)).length;
  return `${from} · ${tiers} · ${set.repos.length === 1 ? "this repo uses" : "these repos use"} ${used} of its ${set.tokenCount} tokens`;
}

function Tile({ label, value, note, lead, onClick }: { label: string; value: string; note: string; lead?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className={cn("block text-xs font-medium", lead ? "text-status-warn-text" : "text-muted-foreground")}>{label}</span>
      <span className="mt-1 block text-3xl font-semibold tabular-nums">{value}</span>
      <span className="mt-1 block text-xs text-muted-foreground">{note}</span>
    </>
  );
  const cls = cn("rounded-lg border p-4 text-left", lead ? "border-status-warn-text bg-status-warn-tint" : "border-border bg-background", onClick && "transition-colors hover:border-foreground/40");
  return onClick ? (
    <button type="button" className={cls} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Summary({ set, onOpen }: { set: MergedSet; onOpen: (p: Partial<Filters>) => void }) {
  let total = 0;
  let matched = 0;
  for (const r of set.raw.values()) {
    total += r.count;
    if (r.match.kind !== "none") matched += r.count;
  }
  const used = [...set.uses.values()].reduce((n, u) => n + u.count, 0);
  const share = used + total ? Math.round((used / (used + total)) * 100) : 0;
  const flagCount = (...kinds: string[]) => [...set.flags.values()].filter((f) => kinds.includes(f.kind)).reduce((n, f) => n + f.count, 0);
  const hasSystemTiers = [...set.defs.values()].some((d) => d.systemTier);
  const tiers = TIER_ORDER.filter((t) => [...set.defs.values()].some((d) => d.tier === t));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile lead label="Hard-coded values" value={total.toLocaleString()} note={`${matched.toLocaleString()} match a token`} onClick={() => onOpen({ view: "raw", match: "" })} />
        <Tile label="Values from tokens" value={`${share}%`} note="token uses against hard-coded values" />
        {tiers.length && !set.isDesignSystem ? (
          <Tile
            label={hasSystemTiers ? "Global tokens used directly" : "Primitives used directly"}
            value={flagCount("global-direct", "primitive-direct").toLocaleString()}
            note="where a semantic token points at them"
            onClick={() => onOpen({ view: "tokens", flag: "direct" })}
          />
        ) : (
          <Tile label="Local variables used" value={set.localUses.toLocaleString()} note="variables the repo defines itself" />
        )}
        <Tile label="Deprecated tokens in use" value={flagCount("deprecated").toLocaleString()} note="each with its replacement" onClick={() => onOpen({ view: "tokens", flag: "deprecated" })} />
      </div>
      {tiers.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">
            Tiers <span className="font-normal text-muted-foreground">· only the tiers this set has ({tiers.length})</span>
          </h2>
          <div className="flex flex-wrap items-stretch gap-2">
            {tiers.map((tier, i) => {
              const defs = [...set.defs.values()].filter((d) => d.tier === tier).sort((a, b) => (set.uses.get(b.name)?.count ?? 0) - (set.uses.get(a.name)?.count ?? 0));
              const system = defs.find((d) => d.systemTier)?.systemTier;
              return (
                <div key={tier} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpen({ view: "tokens", tier })}
                    className={cn("w-72 rounded-lg border bg-muted/40 p-3 text-left hover:border-foreground/40", set.tiers === "detected" ? "border-primary/60" : "border-border")}
                  >
                    <span className="flex items-center justify-between text-sm font-semibold capitalize">
                      {tier}
                      <span className="text-xs font-normal text-muted-foreground">{defs.length} in use</span>
                    </span>
                    <span className="mt-1 block truncate font-mono text-xs text-primary">{defs[0]?.name}</span>
                    <span className="mt-2 block text-xs text-muted-foreground">{system ? `${set.name} calls this tier "${system}"` : set.tiers === "detected" ? "detected" : ""}</span>
                  </button>
                  {i < tiers.length - 1 ? (
                    <span aria-hidden className="text-muted-foreground">
                      →
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <Families set={set} />
      )}
    </div>
  );
}

function Families({ set }: { set: MergedSet }) {
  const families = new Map<string, number>();
  for (const d of set.defs.values()) {
    const prefix = d.name.split("-").slice(0, 3).join("-");
    families.set(prefix, (families.get(prefix) ?? 0) + 1);
  }
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">
        No tiers found <span className="font-normal text-muted-foreground">· {set.tiersReason ?? "showing families of variables instead"}</span>
      </h2>
      <div className="flex flex-wrap gap-2">
        {[...families]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([prefix, n]) => (
            <div key={prefix} className="w-56 rounded-lg border border-border bg-muted/40 p-3">
              <p className="font-mono text-sm font-semibold">{prefix}-*</p>
              <p className="mt-1 text-xs text-muted-foreground">{n} variables in use, grouped by name</p>
            </div>
          ))}
      </div>
      <p className="text-xs text-muted-foreground">Want tiers? Name them in scout.config.json under tokens.tiers, or ship a DTCG file with tier groups.</p>
    </section>
  );
}

/** Search box, then filter selects and chips, as on the repos and packages lists. */
function Toolbar({ q, placeholder, onSearch, children }: { q: string; placeholder: string; onSearch: (q: string) => void; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative">
        <span className="sr-only">{placeholder}</span>
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={q}
          placeholder={placeholder}
          onChange={(e) => onSearch(e.target.value)}
          className="h-8 w-72 rounded-md border border-border bg-background pl-8 pr-2 text-sm"
        />
      </label>
      {children}
    </div>
  );
}

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn("h-8 rounded-full border px-3 text-xs", value ? "border-foreground bg-foreground text-background" : "border-border bg-background text-muted-foreground")}
    >
      <option value="">{label}: all</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("h-8 rounded-full border px-3 text-xs", on ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground")}
    >
      {children}
    </button>
  );
}

export function Value({ value }: { value: string }) {
  const isColor = /^(#|rgb|hsl|oklch)/i.test(value.trim());
  return (
    <span className="inline-flex items-center gap-1.5 font-mono">
      {isColor ? <span aria-hidden className="inline-block size-3 rounded-sm border border-border" style={{ background: value }} /> : null}
      {value}
    </span>
  );
}

export function OwnerLink({ owner, name }: { owner?: Owner | undefined; name: string }) {
  const href = owner && ownerHref(owner);
  return href ? (
    <Link href={href} className="text-primary hover:underline">
      {name}
    </Link>
  ) : (
    <span className={name === GLOBAL_STYLES ? "text-muted-foreground" : ""}>{name}</span>
  );
}

export const tokenHref = (setId: string, name: string) => `/tokens/${encodeURIComponent(name)}?set=${encodeURIComponent(setId)}`;

type TokenKey = "token" | "tier" | "type" | "uses" | "repos" | "raw" | "components";
const TOKEN_NUMERIC = new Set<TokenKey>(["uses", "repos", "raw", "components"]);

/** T1 · tokens in use. */
function TokenList({ set, filters, update }: { set: MergedSet; filters: Filters; update: (p: Partial<Filters>) => void }) {
  const { sortKey, sortDir, toggleSort } = useSort<TokenKey>("raw", "desc", TOKEN_NUMERIC, set.id);
  const rawFor = new Map<string, number>();
  for (const r of set.raw.values()) if (r.match.token) rawFor.set(r.match.token, (rawFor.get(r.match.token) ?? 0) + r.count);
  const flagFor = (name: string) => [...set.flags.values()].find((f) => f.token === name);
  const all = [...set.defs.values()]
    .filter((d) => set.uses.has(d.name) || rawFor.has(d.name))
    .map((d) => {
      const use = set.uses.get(d.name);
      // One entry per component name: the same component in two repos is listed once here (the token page splits them by repo).
      const byName = new Map<string, ReturnType<typeof ownersOfUse>[number]>();
      for (const o of ownersOfUse(use)) {
        const prev = byName.get(o.name);
        byName.set(o.name, prev ? { ...prev, count: prev.count + o.count } : o);
      }
      return { d, use, owners: [...byName.values()], type: tokenType(d), raw: rawFor.get(d.name) ?? 0, flag: flagFor(d.name) };
    });
  const componentNames = [...new Set(all.flatMap((r) => r.owners.map((o) => o.name)))].sort();
  const tiers = TIER_ORDER.filter((t) => all.some((r) => r.d.tier === t));
  const types = [...new Set(all.map((r) => r.type))].sort();
  const q = filters.q.trim().toLowerCase();
  const rows = sortRows(
    all.filter(
      (r) =>
        (!q || r.d.name.toLowerCase().includes(q) || (r.d.resolved ?? r.d.value).toLowerCase().includes(q) || r.owners.some((o) => o.name.toLowerCase().includes(q))) &&
        (!filters.tier || r.d.tier === filters.tier) &&
        (!filters.type || r.type === filters.type) &&
        (!filters.component || r.owners.some((o) => o.name === filters.component)) &&
        (!filters.flag || (filters.flag === "direct" ? r.flag?.kind.endsWith("-direct") : r.flag?.kind === filters.flag)),
    ),
    sortKey,
    sortDir,
    (r, k) =>
      k === "token" ? r.d.name : k === "tier" ? (r.d.systemTier ?? r.d.tier ?? "") : k === "type" ? r.type : k === "uses" ? (r.use?.count ?? 0) : k === "repos" ? (r.use?.repos.size ?? 0) : k === "components" ? r.owners.length : r.raw,
  );
  const direct = all.filter((r) => r.flag?.kind.endsWith("-direct")).length;
  const deprecated = all.filter((r) => r.flag?.kind === "deprecated").length;
  const head = (label: string, key: TokenKey, align?: "right") => (
    <th className={cn("px-3 py-2 font-medium", align && "text-right")} aria-sort={ariaSort(key, sortKey, sortDir)}>
      <SortButton label={label} sortKey={key} current={sortKey} dir={sortDir} onClick={toggleSort} {...(align ? { align } : {})} />
    </th>
  );
  return (
    <section className="space-y-3">
      <Toolbar q={filters.q} placeholder="Search tokens, values, components" onSearch={(v) => update({ q: v })}>
        {tiers.length ? <FilterSelect label="Tier" value={filters.tier} options={tiers} onChange={(v) => update({ tier: v })} /> : null}
        <FilterSelect label="Type" value={filters.type} options={types} onChange={(v) => update({ type: v })} />
        <FilterSelect label="Component" value={filters.component} options={componentNames} onChange={(v) => update({ component: v })} />
        {direct ? (
          <Chip on={filters.flag === "direct"} onClick={() => update({ flag: filters.flag === "direct" ? "" : "direct" })}>
            Used directly {direct}
          </Chip>
        ) : null}
        <Chip on={filters.flag === "deprecated"} onClick={() => update({ flag: filters.flag === "deprecated" ? "" : "deprecated" })}>
          Deprecated {deprecated}
        </Chip>
      </Toolbar>
      <p className="text-xs text-muted-foreground">
        {rows.length} of {all.length} tokens in use{set.adapter === "css-vars" ? "" : `, from ${set.tokenCount} in the set`}
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              {head("Token", "token")}
              {head("Tier", "tier")}
              {head("Type", "type")}
              <th className="px-3 py-2 font-medium">Value</th>
              {head("Components", "components")}
              {head("Repos", "repos", "right")}
              {head("Uses", "uses", "right")}
              {head("Raw matches", "raw", "right")}
              <th className="px-3 py-2 font-medium">Flag</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((r) => (
              <tr key={r.d.name} className="border-t border-border/70 align-top">
                <td className="px-3 py-2">
                  <Link href={tokenHref(set.id, r.d.name)} className="break-all font-mono text-xs font-medium hover:underline">
                    {r.d.name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-xs capitalize text-muted-foreground">{r.d.systemTier ?? r.d.tier ?? "–"}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{r.type}</td>
                <td className="px-3 py-2 text-xs">
                  <Value value={r.d.resolved ?? r.d.value} />
                </td>
                <td className="px-3 py-2 text-xs">
                  {r.owners.slice(0, 3).map((o, i) => (
                    <Fragment key={`${o.name}-${i}`}>
                      {i ? ", " : ""}
                      <OwnerLink owner={o.owner} name={o.name} />
                    </Fragment>
                  ))}
                  {r.owners.length > 3 ? <span className="text-muted-foreground"> +{r.owners.length - 3}</span> : null}
                </td>
                <td className="px-3 py-2 text-right text-xs tabular-nums">{r.use?.repos.size ?? 0}</td>
                <td className="px-3 py-2 text-right text-xs tabular-nums">{r.use?.count ?? 0}</td>
                <td className={cn("px-3 py-2 text-right text-xs tabular-nums", r.raw ? "font-medium text-status-warn-text" : "text-muted-foreground")}>{r.raw}</td>
                <td className="px-3 py-2 text-xs">
                  {r.flag ? (
                    <span className="text-status-warn-text">
                      {r.flag.kind === "deprecated" ? "deprecated" : "used directly"}
                      {r.flag.suggest[0] ? ` → ${r.flag.suggest[0]}` : ""}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type RawKey = "value" | "type" | "count" | "repos" | "match";
const RAW_NUMERIC = new Set<RawKey>(["count", "repos"]);

const ownerNamesOf = (r: MergedRaw) => {
  const names = new Set<string>();
  for (const p of r.places) {
    if (!p.owners.length) names.add(GLOBAL_STYLES);
    for (const o of p.owners) names.add(o.name);
  }
  return [...names];
};

/** T2 · hard-coded values. */
function RawList({ set, filters, update }: { set: MergedSet; filters: Filters; update: (p: Partial<Filters>) => void }) {
  const { sortKey, sortDir, toggleSort } = useSort<RawKey>("count", "desc", RAW_NUMERIC, set.id);
  const [open, setOpen] = useState<string | null>(null);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const all = [...set.raw.values()];
  const componentNames = [...new Set(all.flatMap(ownerNamesOf))].sort();
  const types = [...new Set(all.map((r) => r.type))].sort();
  const sources = [...new Set(all.flatMap((r) => [...r.sources]))].sort();
  const q = filters.q.trim().toLowerCase();
  const rows = sortRows(
    all.filter(
      (r) =>
        (!q || r.value.toLowerCase().includes(q) || r.places.some((p) => p.file.toLowerCase().includes(q)) || ownerNamesOf(r).some((n) => n.toLowerCase().includes(q))) &&
        (!filters.match || r.match.kind === filters.match) &&
        (!filters.type || r.type === filters.type) &&
        (!filters.found || r.sources.has(filters.found)) &&
        (!filters.component || ownerNamesOf(r).includes(filters.component)),
    ),
    sortKey,
    sortDir,
    (r, k) => (k === "value" ? r.value : k === "type" ? r.type : k === "count" ? r.count : k === "repos" ? r.repos.size : r.match.kind),
  );
  const count = (k: MatchKind) => all.filter((r) => r.match.kind === k).length;
  const head = (label: string, key: RawKey, align?: "right") => (
    <th className={cn("px-3 py-2 font-medium", align && "text-right")} aria-sort={ariaSort(key, sortKey, sortDir)}>
      <SortButton label={label} sortKey={key} current={sortKey} dir={sortDir} onClick={toggleSort} {...(align ? { align } : {})} />
    </th>
  );
  return (
    <section className="space-y-3">
      <Toolbar q={filters.q} placeholder="Search values, files, components" onSearch={(v) => update({ q: v })}>
        {(["exact", "close", "none"] as const).map((k) => (
          <Chip key={k} on={filters.match === k} onClick={() => update({ match: filters.match === k ? "" : k })}>
            {k === "none" ? "No match" : `${k[0]?.toUpperCase()}${k.slice(1)} match`} {count(k)}
          </Chip>
        ))}
        <FilterSelect label="Type" value={filters.type} options={types} onChange={(v) => update({ type: v })} />
        <FilterSelect label="Found in" value={filters.found} options={sources} onChange={(v) => update({ found: v })} />
        <FilterSelect label="Component" value={filters.component} options={componentNames} onChange={(v) => update({ component: v })} />
      </Toolbar>
      <p className="text-xs text-muted-foreground">
        {rows.length} of {all.length} values. Most repeated first; open a row for its places.
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              {head("Value", "value")}
              {head("Type", "type")}
              {head("Places", "count", "right")}
              <th className="px-3 py-2 font-medium">Components</th>
              {head("Repos", "repos", "right")}
              {head("Match", "match")}
              <th className="px-3 py-2 font-medium">Suggested token</th>
              <th className="px-3 py-2">
                <span className="sr-only">Flag</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((r) => {
              const owners = ownerNamesOf(r);
              const isOpen = open === r.key;
              return (
                <Fragment key={r.key}>
                  <tr className="border-t border-border/70 align-top">
                    <td className="px-3 py-2 text-xs">
                      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.key)} className="text-left hover:underline">
                        <Value value={r.value} />
                      </button>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{r.type}</td>
                    <td className="px-3 py-2 text-right text-xs tabular-nums">{r.count}</td>
                    <td className="px-3 py-2 text-xs">
                      {owners.slice(0, 3).join(", ")}
                      {owners.length > 3 ? <span className="text-muted-foreground"> +{owners.length - 3}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-right text-xs tabular-nums">{r.repos.size}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{r.match.kind === "close" ? `close (${r.match.distance})` : r.match.kind}</td>
                    <td className="px-3 py-2 text-xs">
                      {r.match.token ? (
                        <Link href={tokenHref(set.id, r.match.token)} className="font-mono text-primary hover:underline">
                          {r.match.token}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">–</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-xs">
                      {r.match.kind === "close" ? (
                        <button
                          type="button"
                          aria-pressed={flagged.has(r.key)}
                          onClick={() => {
                            const next = new Set(flagged);
                            if (next.has(r.key)) next.delete(r.key);
                            else next.add(r.key);
                            setFlagged(next);
                          }}
                          className={cn("rounded-md border px-2 py-0.5", flagged.has(r.key) ? "border-status-warn-text bg-status-warn-tint text-status-warn-text" : "border-border")}
                        >
                          {flagged.has(r.key) ? "Flagged" : "Flag to fix"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="bg-muted/30">
                      <td colSpan={8} className="px-3 py-2">
                        <ul className="space-y-0.5 font-mono text-xs text-muted-foreground">
                          {r.places.map((p) => (
                            <li key={`${p.repo}:${p.file}`}>
                              {p.owners.length ? p.owners.map((o) => o.name).join(", ") : GLOBAL_STYLES} · {p.repo} · {p.file}:{p.lines.join(", ")}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Flags last for this visit only in the preview.</p>
    </section>
  );
}
