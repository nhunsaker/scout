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
  GLOBAL_STYLES, type MatchKind, type MergedRaw, type MergedSet, mergeTokens, type Owner, ownerHref, ownersOfUse, type Problem, problemsOf, TIER_ORDER, tokenType, worstProblemByToken,
} from "@/lib/tokens-model";
import { CopyFixPrompt, SeverityLabel } from "./fix-prompt";
import { TokenPreview } from "./token-preview";
import { useQueryParamsState } from "@/lib/use-query-synced-state";
import { cn } from "@/lib/utils";

type View = "tokens" | "raw";
type Filters = { set: string; view: View; q: string; tier: string; type: string; component: string; flag: string; match: string; found: string; show: string; cols: string };

const PARAMS = ["set", "view", "q", "tier", "type", "component", "flag", "match", "found", "show", "cols"] as const;
const parseFilters = (p: URLSearchParams): Filters => ({
  set: p.get("set") ?? "", view: p.get("view") === "raw" ? "raw" : "tokens", q: p.get("q") ?? "", tier: p.get("tier") ?? "", type: p.get("type") ?? "",
  component: p.get("component") ?? "", flag: p.get("flag") ?? "", match: p.get("match") ?? "", found: p.get("found") ?? "", show: p.get("show") ?? "", cols: p.get("cols") ?? "",
});
const serializeFilters = (f: Filters): QueryParams =>
  PARAMS.flatMap((k) => (f[k] && !(k === "view" && f[k] === "tokens") ? [[k, f[k]] as const] : []));

export function TokensExplorer({ repos }: { repos: RepoTokens[] }) {
  const sets = useMemo(() => mergeTokens(repos), [repos]);
  const [filters, setFilters] = useQueryParamsState(PARAMS, parseFilters, serializeFilters);
  const set = sets.find((s) => s.id === filters.set) ?? sets[0];
  const update = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  const without = repos.filter((r) => !r.tokens).length;
  const commits = useMemo(() => new Map(repos.map((r) => [r.repoId, r.commit])), [repos]);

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
            className="rounded-md border border-border bg-card px-2 py-0.5 text-xs text-foreground"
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

      {filters.view === "tokens" ? (
        <TokenList set={set} filters={filters} update={update} commits={commits} />
      ) : (
        <RawList set={set} filters={filters} update={update} commits={commits} />
      )}
    </div>
  );
}

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <header className="space-y-2">
      <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-display">
        Tokens <Badge variant="secondary">beta</Badge>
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
  // The tier names this set has, lowest first: the system's own names where it has them (PIE: global → alias).
  const names = TIER_ORDER.flatMap((t) => {
    const d = [...set.defs.values()].find((x) => x.tier === t);
    return d ? [d.systemTier ?? t] : [];
  }).join(" → ");
  const source = set.tiers === "known" ? "tiers from the set" : set.tiers === "declared" ? "tiers from your config" : set.tiers === "detected" ? "tiers detected by Scout" : "no tiers found";
  const tiers = names && set.tiers !== "none" ? `${source}: ${names}` : source;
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
  const cls = cn("p-4 text-left", lead ? "rounded-lg border border-status-warn-text bg-status-warn-tint" : "panel", onClick && "transition-colors hover:border-foreground/40");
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
        <Tile
          lead
          label="Hard-coded values"
          value={set.raw.size.toLocaleString()}
          note={`in ${total.toLocaleString()} ${total === 1 ? "place" : "places"} · ${[...set.raw.values()].filter((r) => r.match.kind !== "none").length} match a token`}
          onClick={() => onOpen({ view: "raw", match: "" })}
        />
        <Tile label="Values from tokens" value={`${share}%`} note="token uses against hard-coded values" />
        {tiers.length && !set.isDesignSystem ? (
          <Tile
            label={hasSystemTiers ? "Global tokens used directly" : "Primitives used directly"}
            value={flagCount("global-direct", "primitive-direct").toLocaleString()}
            note={`uses of ${[...set.flags.values()].filter((f) => f.kind.endsWith("-direct")).length} tokens that have a semantic alias`}
            onClick={() => onOpen({ view: "tokens", show: "problems" })}
          />
        ) : (
          <Tile label="Local variables used" value={set.localUses.toLocaleString()} note="variables the repo defines itself" />
        )}
        <Tile label="Deprecated tokens in use" value={flagCount("deprecated").toLocaleString()} note="each with its replacement" onClick={() => onOpen({ view: "tokens", show: "problems" })} />
      </div>
    </div>
  );
}

/** Search box, then filter selects and chips, as on the repos and packages lists. */
function Toolbar({ q, placeholder, onSearch, count, children }: { q: string; placeholder: string; onSearch: (q: string) => void; count?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
      <label className="relative">
        <span className="sr-only">{placeholder}</span>
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={q}
          placeholder={placeholder}
          onChange={(e) => onSearch(e.target.value)}
          className="h-8 w-72 rounded-md border border-border bg-card pl-8 pr-2 text-sm"
        />
      </label>
      {children}
      {count ? <span className="ml-auto text-xs text-muted-foreground">{count}</span> : null}
    </div>
  );
}

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn("h-8 rounded-full border px-3 text-xs", value ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground")}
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
      className={cn("h-8 rounded-full border px-3 text-xs", on ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:text-foreground")}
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

type TokenKey = "token" | "tier" | "type" | "uses" | "repos" | "components" | "problem";
const TOKEN_NUMERIC = new Set<TokenKey>(["uses", "repos", "components"]);
const COLUMNS = ["preview", "tier", "type", "value", "components", "repos", "uses", "problem"] as const;
type Column = (typeof COLUMNS)[number];
const COLUMN_LABEL: Record<Column, string> = { preview: "Preview", tier: "Tier", type: "Type", value: "Value", components: "Components", repos: "Repos", uses: "Uses", problem: "Problem" };
/** Shown until someone changes them; Preview and Type are off by default (Nate, 2026-12-12). */
const DEFAULT_COLUMNS: Column[] = ["tier", "value", "components", "repos", "uses", "problem"];

/** T1 · tokens in use: the inventory by default, most used first; "Problems" ranks what to fix. */
function TokenList({ set, filters, update, commits }: { set: MergedSet; filters: Filters; update: (p: Partial<Filters>) => void; commits: Map<string, string | undefined> }) {
  const problems = useMemo(() => problemsOf(set), [set]);
  const worst = useMemo(() => worstProblemByToken(problems), [problems]);
  const showProblems = filters.show === "problems";
  const { sortKey, sortDir, toggleSort } = useSort<TokenKey>("uses", "desc", TOKEN_NUMERIC, set.id);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const visible = new Set<Column>(filters.cols ? (filters.cols.split(",").filter((c) => (COLUMNS as readonly string[]).includes(c)) as Column[]) : DEFAULT_COLUMNS);
  const toggleColumn = (c: Column) => {
    const next = new Set(visible);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    update({ cols: COLUMNS.filter((x) => next.has(x)).join(",") });
  };
  const all = [...set.defs.values()]
    .filter((d) => set.uses.has(d.name) || worst.has(d.name))
    .map((d) => {
      const use = set.uses.get(d.name);
      // One entry per component name: the same component in two repos is listed once here (the token page splits them by repo).
      const byName = new Map<string, ReturnType<typeof ownersOfUse>[number]>();
      for (const o of ownersOfUse(use)) {
        const prev = byName.get(o.name);
        byName.set(o.name, prev ? { ...prev, count: prev.count + o.count } : o);
      }
      return { d, use, owners: [...byName.values()], type: tokenType(d), problem: worst.get(d.name) };
    });
  const componentNames = [...new Set(all.flatMap((r) => r.owners.map((o) => o.name)))].sort();
  const tiers = TIER_ORDER.filter((t) => all.some((r) => r.d.tier === t));
  const types = [...new Set(all.map((r) => r.type))].sort();
  const q = filters.q.trim().toLowerCase();
  const filtered = all.filter(
    (r) =>
      (!showProblems || r.problem) &&
      (!q || r.d.name.toLowerCase().includes(q) || (r.d.resolved ?? r.d.value).toLowerCase().includes(q) || r.owners.some((o) => o.name.toLowerCase().includes(q))) &&
      (!filters.tier || r.d.tier === filters.tier) &&
      (!filters.type || r.type === filters.type) &&
      (!filters.component || r.owners.some((o) => o.name === filters.component)),
  );
  const rows = showProblems
    ? [...filtered].sort((a, b) => (a.problem?.severity ?? 9) - (b.problem?.severity ?? 9) || (b.problem?.count ?? 0) - (a.problem?.count ?? 0))
    : sortRows(filtered, sortKey, sortDir, (r, k) =>
        k === "token" ? r.d.name : k === "tier" ? (r.d.systemTier ?? r.d.tier ?? "") : k === "type" ? r.type : k === "uses" ? (r.use?.count ?? 0) : k === "repos" ? (r.use?.repos.size ?? 0) : k === "components" ? r.owners.length : (r.problem?.severity ?? 9),
      );
  const problemCount = problems.length;
  const chosen = problems.filter((p) => (selected.size ? selected.has(p.token) : rows.some((r) => r.d.name === p.token)));
  if (showProblems) return <ProblemsList set={set} problems={problems} filters={filters} update={update} commits={commits} inventoryCount={all.length} />;
  const head = (label: string, key: TokenKey, align?: "right") => (
    <th className={cn("px-3 py-2 font-medium", align && "text-right")} aria-sort={ariaSort(key, sortKey, sortDir)}>
      <SortButton label={label} sortKey={key} current={sortKey} dir={sortDir} onClick={toggleSort} {...(align ? { align } : {})} />
    </th>
  );
  const col = (c: Column) => !showProblems && visible.has(c);
  return (
    <section className="panel overflow-visible">
      <Toolbar
        q={filters.q}
        placeholder="Search tokens, values, components"
        onSearch={(v) => update({ q: v })}
        count={showProblems ? `${rows.length} with a problem` : `${rows.length} of ${all.length} tokens`}
      >
        <Chip on={!showProblems} onClick={() => update({ show: "" })}>
          All {all.length}
        </Chip>
        <Chip on={showProblems} onClick={() => update({ show: "problems" })}>
          Problems {problemCount}
        </Chip>
        {tiers.length ? <FilterSelect label="Tier" value={filters.tier} options={tiers} onChange={(v) => update({ tier: v })} /> : null}
        <FilterSelect label="Type" value={filters.type} options={types} onChange={(v) => update({ type: v })} />
        <FilterSelect label="Component" value={filters.component} options={componentNames} onChange={(v) => update({ component: v })} />
        {!showProblems ? (
          <span className="relative">
            <Chip on={columnsOpen} onClick={() => setColumnsOpen(!columnsOpen)}>
              Columns ▾
            </Chip>
            {columnsOpen ? (
              <span className="absolute right-0 z-20 mt-1 flex w-44 flex-col gap-1 rounded-lg border border-border bg-popover p-2 text-xs shadow-md">
                {COLUMNS.map((c) => (
                  <label key={c} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-muted">
                    <input type="checkbox" checked={visible.has(c)} onChange={() => toggleColumn(c)} />
                    {COLUMN_LABEL[c]}
                  </label>
                ))}
              </span>
            ) : null}
          </span>
        ) : (
          <span>
            <CopyFixPrompt
              set={set}
              problems={chosen}
              commits={commits}
              primary
              label={selected.size ? `Copy fix prompt for ${selected.size} selected` : `Copy fix prompt for all ${rows.length}`}
            />
          </span>
        )}
      </Toolbar>
      {showProblems ? (
        <p className="border-b px-3 py-2 text-xs text-muted-foreground">
          Ranked: will break, then fix (colours used directly first, then hard-coded values with an exact token, then other globals), then review.
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-label text-muted-foreground">
            {showProblems ? (
              <tr>
                <th className="w-8 px-3 py-2">
                  <span className="sr-only">Select</span>
                </th>
                <th className="px-3 py-2 font-medium">Severity</th>
                <th className="px-3 py-2 font-medium">Token</th>
                <th className="px-3 py-2 font-medium">Components</th>
                <th className="px-3 py-2 font-medium">What to do</th>
                <th className="px-3 py-2">
                  <span className="sr-only">Copy</span>
                </th>
              </tr>
            ) : (
              <tr>
                {col("preview") ? <th className="px-3 py-2 font-medium">Preview</th> : null}
                {head("Token", "token")}
                {col("tier") ? head("Tier", "tier") : null}
                {col("type") ? head("Type", "type") : null}
                {col("value") ? <th className="px-3 py-2 font-medium">Value</th> : null}
                {col("components") ? head("Components", "components") : null}
                {col("repos") ? head("Repos", "repos", "right") : null}
                {col("uses") ? head("Uses", "uses", "right") : null}
                {col("problem") ? head("Problem", "problem") : null}
              </tr>
            )}
          </thead>
          <tbody>
            {rows.slice(0, 300).map((r) => {
              const components = (
                <>
                  {r.owners.slice(0, 3).map((o, i) => (
                    <Fragment key={`${o.name}-${i}`}>
                      {i ? ", " : ""}
                      <OwnerLink owner={o.owner} name={o.name} />
                    </Fragment>
                  ))}
                  {r.owners.length > 3 ? <span className="text-muted-foreground"> +{r.owners.length - 3}</span> : null}
                </>
              );
              const tokenLink = (
                <Link href={tokenHref(set.id, r.d.name)} className="break-all font-mono text-xs font-medium hover:underline">
                  {r.d.name}
                </Link>
              );
              if (showProblems && r.problem) {
                const tokenProblems = problems.filter((p) => p.token === r.d.name);
                return (
                  <tr key={r.d.name} className="border-t align-top transition-colors hover:bg-secondary dark:hover:bg-accent">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.d.name}`}
                        checked={selected.has(r.d.name)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (next.has(r.d.name)) next.delete(r.d.name);
                          else next.add(r.d.name);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <SeverityLabel severity={r.problem.severity} />
                    </td>
                    <td className="px-3 py-2">{tokenLink}</td>
                    <td className="px-3 py-2 text-xs">{components}</td>
                    <td className="px-3 py-2 text-xs">{r.problem.action}</td>
                    <td className="px-3 py-2 text-right">
                      <CopyFixPrompt set={set} problems={tokenProblems} commits={commits} label="Copy prompt" preview={false} />
                    </td>
                  </tr>
                );
              }
              return (
                <tr key={r.d.name} className="border-t align-top transition-colors hover:bg-secondary dark:hover:bg-accent">
                  {col("preview") ? (
                    <td className="px-3 py-2">
                      <TokenPreview def={r.d} />
                    </td>
                  ) : null}
                  <td className="px-3 py-2">{tokenLink}</td>
                  {col("tier") ? <td className="px-3 py-2 text-xs capitalize text-muted-foreground">{r.d.systemTier ?? r.d.tier ?? "–"}</td> : null}
                  {col("type") ? <td className="px-3 py-2 text-xs text-muted-foreground">{r.type}</td> : null}
                  {col("value") ? (
                    <td className="px-3 py-2 text-xs">
                      <Value value={r.d.resolved ?? r.d.value} />
                    </td>
                  ) : null}
                  {col("components") ? <td className="px-3 py-2 text-xs">{components}</td> : null}
                  {col("repos") ? <td className="px-3 py-2 text-right text-xs tabular-nums">{r.use?.repos.size ?? 0}</td> : null}
                  {col("uses") ? <td className="px-3 py-2 text-right text-xs tabular-nums">{r.use?.count ?? 0}</td> : null}
                  {col("problem") ? (
                    <td className="px-3 py-2 text-xs">
                      {r.problem ? (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <SeverityLabel severity={r.problem.severity} />
                          <span className="text-status-warn-text">{r.problem.action}</span>
                        </span>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** V2 · every issue in the set, one row each, most serious first: the one place that lists them all. */
function ProblemsList({
  set, problems, filters, update, commits, inventoryCount,
}: { set: MergedSet; problems: Problem[]; filters: Filters; update: (p: Partial<Filters>) => void; commits: Map<string, string | undefined>; inventoryCount: number }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const keyOf = (p: Problem) => `${p.kind}|${p.token}|${p.value ?? ""}`;
  const ownersOf = (p: Problem) => [...new Set(p.places.flatMap((pl) => (pl.owners.length ? pl.owners.map((o) => o.name) : [GLOBAL_STYLES])))];
  const componentNames = [...new Set(problems.flatMap(ownersOf))].sort();
  const q = filters.q.trim().toLowerCase();
  const rows = problems.filter(
    (p) =>
      (!q || p.token.toLowerCase().includes(q) || (p.value ?? "").toLowerCase().includes(q) || ownersOf(p).some((n) => n.toLowerCase().includes(q))) &&
      (!filters.component || ownersOf(p).includes(filters.component)),
  );
  const chosen = selected.size ? rows.filter((p) => selected.has(keyOf(p))) : rows;
  return (
    <section className="panel overflow-visible">
      <Toolbar q={filters.q} placeholder="Search tokens, values, components" onSearch={(v) => update({ q: v })} count={`${rows.length} ${rows.length === 1 ? "issue" : "issues"}`}>
        <Chip on={false} onClick={() => update({ show: "" })}>
          All {inventoryCount}
        </Chip>
        <Chip on onClick={() => update({ show: "" })}>
          Problems {problems.length}
        </Chip>
        <FilterSelect label="Component" value={filters.component} options={componentNames} onChange={(v) => update({ component: v })} />
        <CopyFixPrompt set={set} problems={chosen} commits={commits} primary label={selected.size ? `Copy fix prompt for ${selected.size} selected` : "Copy fix prompt for all"} />
      </Toolbar>
      <p className="border-b px-3 py-2 text-xs text-muted-foreground">
        Every issue, most serious first: will break, then fix (colours used directly, hard-coded values with an exact token, other globals), then review (close matches, then values no token has). Values with no token aren't in fix prompts: there's nothing to swap in yet.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-label text-muted-foreground">
            <tr>
              <th className="w-8 px-3 py-2">
                <span className="sr-only">Select</span>
              </th>
              <th className="px-3 py-2 font-medium">Severity</th>
              <th className="px-3 py-2 font-medium">Token or value</th>
              <th className="px-3 py-2 font-medium">Components</th>
              <th className="px-3 py-2 font-medium">What to do</th>
              <th className="px-3 py-2">
                <span className="sr-only">Copy</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const key = keyOf(p);
              const owners = ownersOf(p);
              return (
                <tr key={key} className="border-t align-top transition-colors hover:bg-secondary dark:hover:bg-accent">
                  <td className="px-3 py-2">
                    {p.kind !== "no-token" ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.token || p.value}`}
                        checked={selected.has(key)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          setSelected(next);
                        }}
                      />
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <SeverityLabel severity={p.severity} />
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {p.kind === "hard-coded" || p.kind === "close" || p.kind === "no-token" ? (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Value value={p.value ?? ""} />
                        {p.token ? (
                          <>
                            <span className="text-muted-foreground">→</span>
                            <Link href={tokenHref(set.id, p.token)} className="font-mono hover:underline">
                              {p.token}
                            </Link>
                          </>
                        ) : null}
                      </span>
                    ) : (
                      <Link href={tokenHref(set.id, p.token)} className="break-all font-mono font-medium hover:underline">
                        {p.token}
                      </Link>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {owners.slice(0, 3).join(", ")}
                    {owners.length > 3 ? <span className="text-muted-foreground"> +{owners.length - 3}</span> : null}
                  </td>
                  <td className="px-3 py-2 text-xs">{p.action}</td>
                  <td className="px-3 py-2 text-right">
                    <CopyFixPrompt set={set} problems={[p]} commits={commits} label="Copy prompt" preview={false} />
                  </td>
                </tr>
              );
            })}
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
function RawList({ set, filters, update, commits }: { set: MergedSet; filters: Filters; update: (p: Partial<Filters>) => void; commits: Map<string, string | undefined> }) {
  const problems = useMemo(() => problemsOf(set), [set]);
  const { sortKey, sortDir, toggleSort } = useSort<RawKey>("count", "desc", RAW_NUMERIC, set.id);
  const [open, setOpen] = useState<string | null>(null);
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
    <section className="panel overflow-visible">
      <Toolbar q={filters.q} placeholder="Search values, files, components" onSearch={(v) => update({ q: v })} count={`${rows.length} of ${all.length} values`}>
        {(["exact", "close", "none"] as const).map((k) => (
          <Chip key={k} on={filters.match === k} onClick={() => update({ match: filters.match === k ? "" : k })}>
            {k === "none" ? "No match" : `${k[0]?.toUpperCase()}${k.slice(1)} match`} {count(k)}
          </Chip>
        ))}
        <FilterSelect label="Type" value={filters.type} options={types} onChange={(v) => update({ type: v })} />
        <FilterSelect label="Found in" value={filters.found} options={sources} onChange={(v) => update({ found: v })} />
        <FilterSelect label="Component" value={filters.component} options={componentNames} onChange={(v) => update({ component: v })} />
      </Toolbar>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-label text-muted-foreground">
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
                  <tr className="border-t align-top transition-colors hover:bg-secondary dark:hover:bg-accent">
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
                      {r.match.token && r.match.kind !== "none" ? (
                        <CopyFixPrompt set={set} problems={problems.filter((p) => p.value === r.value && p.use === r.match.token)} commits={commits} label="Copy prompt" preview={false} />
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
    </section>
  );
}
