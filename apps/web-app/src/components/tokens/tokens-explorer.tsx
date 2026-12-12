"use client";
/**
 * The Tokens tab (design tokens preview), after the FigJam prototype:
 *  A · overview: tiles with hard-coded values first, the tiers the set has, the token table
 *  B · hard-coded values: grouped by value, filtered by match, close ones can be flagged
 *  C · one token: how it resolves, where it's used, the raw values that match it
 *  F · no token set: the repo's own variables in families, and repeated raw values
 */
import { useMemo, useState } from "react";
import type { RepoTokens } from "@scoutui/web-shared";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Palette } from "lucide-react";
import { cn } from "@/lib/utils";

type Section = NonNullable<RepoTokens["tokens"]>;
type SetInfo = Section["sets"][number];
type Def = SetInfo["tokens"][number];
type Raw = Section["raw"][number];
type MatchKind = Raw["match"]["kind"];

type Merged = {
  name: string;
  adapter: string;
  versions: string[];
  tiers: string;
  tiersReason?: string;
  isDesignSystem: boolean;
  tokenCount: number;
  repos: string[];
  defs: Map<string, Def>;
  uses: Map<string, { count: number; repos: Set<string> }>;
  localUses: number;
  raw: Map<string, { type: string; value: string; count: number; repos: Set<string>; places: { repo: string; file: string; lines: number[] }[]; sources: Set<string>; match: Raw["match"] }>;
  flags: Map<string, { kind: string; token: string; count: number; repos: Set<string>; suggest: string[] }>;
};

const TIER_ORDER = ["primitive", "semantic", "component"] as const;

function merge(repos: RepoTokens[]): Merged[] {
  const bySet = new Map<string, Merged>();
  for (const repo of repos) {
    const section = repo.tokens;
    if (!section) continue;
    const set = section.sets[0];
    if (!set) continue;
    // A repo's own variables are its own set, never merged with another repo's.
    const key = set.adapter === "css-vars" ? `${repo.repoId} (own variables)` : set.name;
    let m = bySet.get(key);
    if (!m) {
      m = { name: key, adapter: set.adapter, versions: [], tiers: set.tiers, ...(set.tiersReason ? { tiersReason: set.tiersReason } : {}), isDesignSystem: section.isDesignSystem === true, tokenCount: 0, repos: [], defs: new Map(), uses: new Map(), localUses: 0, raw: new Map(), flags: new Map() };
      bySet.set(key, m);
    }
    m.repos.push(repo.repoId);
    if (set.version && !m.versions.includes(set.version)) m.versions.push(set.version);
    m.tokenCount = Math.max(m.tokenCount, set.tokenCount);
    for (const d of set.tokens) if (!m.defs.has(d.name)) m.defs.set(d.name, d);
    for (const u of section.uses) {
      if (!u.set) {
        m.localUses += u.count;
        continue;
      }
      const e = m.uses.get(u.token) ?? { count: 0, repos: new Set<string>() };
      e.count += u.count;
      e.repos.add(repo.repoId);
      m.uses.set(u.token, e);
    }
    for (const r of section.raw) {
      const key = `${r.type}|${r.value}`;
      const e = m.raw.get(key) ?? { type: r.type, value: r.value, count: 0, repos: new Set<string>(), places: [], sources: new Set<string>(), match: r.match };
      e.count += r.count;
      e.repos.add(repo.repoId);
      for (const p of r.places) e.places.push({ repo: repo.repoId, ...p });
      for (const s of r.sources) e.sources.add(s);
      m.raw.set(key, e);
    }
    for (const f of section.flags) {
      const key = `${f.kind}|${f.token}`;
      const e = m.flags.get(key) ?? { kind: f.kind, token: f.token, count: 0, repos: new Set<string>(), suggest: f.suggest };
      e.count += f.count;
      e.repos.add(repo.repoId);
      m.flags.set(key, e);
    }
  }
  // Shared token sets (a package or file) first, then each repo's own variables.
  return [...bySet.values()].sort((a, b) => Number(a.adapter === "css-vars") - Number(b.adapter === "css-vars") || b.repos.length - a.repos.length || a.name.localeCompare(b.name));
}

export function TokensExplorer({ repos }: { repos: RepoTokens[] }) {
  const sets = useMemo(() => merge(repos), [repos]);
  const [setName, setSetName] = useState(sets[0]?.name);
  const [view, setView] = useState<"overview" | "raw">("overview");
  const [token, setToken] = useState<string | null>(null);
  const without = repos.filter((r) => !r.tokens).length;
  const set = sets.find((s) => s.name === setName) ?? sets[0];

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
            value={set.name}
            onChange={(e) => {
              setSetName(e.target.value);
              setToken(null);
            }}
          >
            {sets.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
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
        <Sep />
        <span className="tabular-nums">
          {set.repos.length} {set.repos.length === 1 ? "repo" : "repos"}
        </span>
        {without ? (
          <>
            <Sep />
            <span className="tabular-nums">{without} with no token data yet</span>
          </>
        ) : null}
      </Header>

      <nav aria-label="Token views" className="flex gap-1 border-b border-border/70 text-sm">
        {(
          [
            ["overview", "Overview"],
            ["raw", "Hard-coded values"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-current={view === key && !token ? "page" : undefined}
            onClick={() => {
              setView(key);
              setToken(null);
            }}
            className={cn("-mb-px border-b-2 px-3 py-2", view === key && !token ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
        {token ? <span className="-mb-px border-b-2 border-foreground px-3 py-2 font-medium">{token}</span> : null}
      </nav>

      {token ? (
        <OneToken set={set} name={token} onOpen={setToken} />
      ) : view === "overview" ? (
        <Overview set={set} onOpen={setToken} onRaw={() => setView("raw")} />
      ) : (
        <HardCoded set={set} onOpen={setToken} />
      )}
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

function describeSource(set: Merged): string {
  const tiers =
    set.tiers === "known" ? "tiers from the set" : set.tiers === "declared" ? "tiers from your config" : set.tiers === "detected" ? "tiers detected by Scout" : "no tiers found";
  const from = set.adapter === "pie" ? "read from the installed PIE token package" : set.adapter === "dtcg" ? "read from a DTCG file" : "the repo's own CSS variables";
  return `${from} · ${tiers}`;
}

function rawTotals(set: Merged) {
  let total = 0;
  let matched = 0;
  for (const r of set.raw.values()) {
    total += r.count;
    if (r.match.kind !== "none") matched += r.count;
  }
  return { total, matched };
}

function Tile({ label, value, note, lead }: { label: string; value: string; note: string; lead?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-4", lead ? "border-status-warn-text bg-status-warn-tint" : "border-border bg-background")}>
      <p className={cn("text-xs font-medium", lead ? "text-status-warn-text" : "text-muted-foreground")}>{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function Overview({ set, onOpen, onRaw }: { set: Merged; onOpen: (n: string) => void; onRaw: () => void }) {
  const { total, matched } = rawTotals(set);
  const used = [...set.uses.values()].reduce((n, u) => n + u.count, 0);
  const share = used + total ? Math.round((used / (used + total)) * 100) : 0;
  const flagCount = (kind: string) => [...set.flags.values()].filter((f) => f.kind === kind).reduce((n, f) => n + f.count, 0);
  const hasSystemTiers = [...set.defs.values()].some((d) => d.systemTier);
  const tiers = TIER_ORDER.filter((t) => [...set.defs.values()].some((d) => d.tier === t));
  const noSet = set.tiers === "none" && set.adapter === "css-vars";

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button type="button" className="text-left" onClick={onRaw}>
          <Tile lead label="Hard-coded values" value={total.toLocaleString()} note={`${matched.toLocaleString()} match a token · open the list`} />
        </button>
        <Tile label="Values from tokens" value={`${share}%`} note="token uses against hard-coded values" />
        {tiers.length && !set.isDesignSystem ? (
          <Tile
            label={hasSystemTiers ? "Global tokens used directly" : "Primitives used directly"}
            value={(flagCount("global-direct") + flagCount("primitive-direct")).toLocaleString()}
            note="where a semantic token points at them"
          />
        ) : (
          <Tile label={noSet ? "Local variables used" : "Token uses"} value={(noSet ? set.localUses + used : used).toLocaleString()} note={noSet ? "variables the repo defines itself" : "in the scanned files"} />
        )}
        <Tile label="Deprecated tokens in use" value={flagCount("deprecated").toLocaleString()} note="each with its replacement" />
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
                  <div className={cn("w-72 rounded-lg border bg-muted/40 p-3", set.tiers === "detected" ? "border-primary/60" : "border-border")}>
                    <p className="flex items-center justify-between text-sm font-semibold capitalize">
                      {tier}
                      <span className="text-xs font-normal text-muted-foreground">{defs.length} used</span>
                    </p>
                    <p className="mt-1 truncate font-mono text-xs text-primary">{defs[0]?.name}</p>
                    <p className="mt-2 text-xs text-muted-foreground">{system ? `${set.name} calls this tier "${system}"` : set.tiers === "detected" ? "detected" : ""}</p>
                  </div>
                  {i < tiers.length - 1 ? <span aria-hidden className="text-muted-foreground">→</span> : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <Families set={set} />
      )}

      <TokenTable set={set} onOpen={onOpen} />
    </div>
  );
}

/** Screen F: no tiers found, so the repo's variables are grouped by name prefix. */
function Families({ set }: { set: Merged }) {
  const families = new Map<string, number>();
  for (const d of set.defs.values()) {
    const prefix = d.name.split("-").slice(0, 3).join("-");
    families.set(prefix, (families.get(prefix) ?? 0) + 1);
  }
  const top = [...families].sort((a, b) => b[1] - a[1]).slice(0, 6);
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">
        No tiers found <span className="font-normal text-muted-foreground">· {set.tiersReason ?? "showing families of variables instead"}</span>
      </h2>
      <div className="flex flex-wrap gap-2">
        {top.map(([prefix, n]) => (
          <div key={prefix} className="w-56 rounded-lg border border-border bg-muted/40 p-3">
            <p className="font-mono text-sm font-semibold">{prefix}-*</p>
            <p className="mt-1 text-xs text-muted-foreground">{n} used variables, grouped by name</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Want tiers? Name them in scout.config.json under tokens.tiers, or ship a DTCG file with tier groups.</p>
    </section>
  );
}

function TokenTable({ set, onOpen }: { set: Merged; onOpen: (n: string) => void }) {
  const rawFor = new Map<string, number>();
  for (const r of set.raw.values()) if (r.match.token) rawFor.set(r.match.token, (rawFor.get(r.match.token) ?? 0) + r.count);
  const rows = [...set.defs.values()]
    .map((d) => ({ d, uses: set.uses.get(d.name), raw: rawFor.get(d.name) ?? 0 }))
    .filter((r) => r.uses || r.raw)
    .sort((a, b) => b.raw - a.raw || (b.uses?.count ?? 0) - (a.uses?.count ?? 0));
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">
        Tokens in use <span className="font-normal text-muted-foreground">· {rows.length} of {set.tokenCount} in the set</span>
      </h2>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              {["Token", "Tier", "Value", "Repos", "Uses", "Raw values that match"].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 100).map(({ d, uses, raw }) => (
              <tr key={d.name} className="border-t border-border/70">
                <td className="px-3 py-2">
                  <button type="button" className="break-all text-left font-mono text-xs font-medium hover:underline" onClick={() => onOpen(d.name)}>
                    {d.name}
                  </button>
                  {d.deprecated ? <Badge variant="warning" className="ml-2">deprecated</Badge> : null}
                </td>
                <td className="px-3 py-2 text-xs capitalize text-muted-foreground">{d.systemTier ?? d.tier ?? "–"}</td>
                <td className="px-3 py-2 text-xs">
                  <Value value={d.resolved ?? d.value} />
                </td>
                <td className="px-3 py-2 text-xs tabular-nums">{uses?.repos.size ?? 0}</td>
                <td className="px-3 py-2 text-xs tabular-nums">{uses?.count ?? 0}</td>
                <td className={cn("px-3 py-2 text-xs tabular-nums", raw ? "font-medium text-status-warn-text" : "text-muted-foreground")}>{raw}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Value({ value }: { value: string }) {
  const isColor = /^(#|rgb|hsl|oklch)/i.test(value.trim());
  return (
    <span className="inline-flex items-center gap-1.5 font-mono">
      {isColor ? <span aria-hidden className="inline-block size-3 rounded-sm border border-border" style={{ background: value }} /> : null}
      {value}
    </span>
  );
}

/** Screen B: the first job, hard-coded values grouped by value. */
function HardCoded({ set, onOpen }: { set: Merged; onOpen: (n: string) => void }) {
  const [match, setMatch] = useState<MatchKind | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const rows = [...set.raw.entries()].filter(([, r]) => match === "all" || r.match.kind === match).sort((a, b) => b[1].count - a[1].count);
  const count = (k: MatchKind) => [...set.raw.values()].filter((r) => r.match.kind === k).length;
  const bySource = new Map<string, number>();
  const byRepo = new Map<string, number>();
  for (const r of set.raw.values()) {
    for (const s of r.sources) bySource.set(s, (bySource.get(s) ?? 0) + r.count);
    for (const p of r.places) byRepo.set(p.repo, (byRepo.get(p.repo) ?? 0) + p.lines.length);
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
      <section className="space-y-3">
        <div className="flex flex-wrap gap-1 text-xs">
          {(["all", "exact", "close", "none"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={match === k}
              onClick={() => setMatch(k)}
              className={cn("rounded-full border px-2.5 py-1", match === k ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {k === "all" ? `All ${set.raw.size}` : `${k === "none" ? "No match" : `${k[0]?.toUpperCase()}${k.slice(1)} match`} ${count(k)}`}
            </button>
          ))}
        </div>
        <ul className="divide-y divide-border/70 rounded-lg border border-border">
          {rows.slice(0, 200).map(([key, r]) => (
            <li key={key} className="px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button type="button" className="min-w-40 text-left" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                  <Value value={r.value} />
                </button>
                <span className="text-xs text-muted-foreground">{r.type}</span>
                <span className="text-xs tabular-nums">
                  {r.count} {r.count === 1 ? "place" : "places"} · {r.repos.size} {r.repos.size === 1 ? "repo" : "repos"}
                </span>
                <span className="ml-auto flex items-center gap-2 text-xs">
                  {r.match.token ? (
                    <>
                      <span className="text-muted-foreground">{r.match.kind === "exact" ? "matches" : `close (${r.match.distance})`}</span>
                      <button type="button" className="font-mono text-primary hover:underline" onClick={() => onOpen(r.match.token ?? "")}>
                        {r.match.token}
                      </button>
                    </>
                  ) : (
                    <span className="text-muted-foreground">no token</span>
                  )}
                  {r.match.kind === "close" ? (
                    <button
                      type="button"
                      aria-pressed={flagged.has(key)}
                      onClick={() => {
                        const next = new Set(flagged);
                        if (next.has(key)) next.delete(key);
                        else next.add(key);
                        setFlagged(next);
                      }}
                      className={cn("rounded-md border px-2 py-0.5", flagged.has(key) ? "border-status-warn-text bg-status-warn-tint text-status-warn-text" : "border-border")}
                    >
                      {flagged.has(key) ? "Flagged" : "Flag to fix"}
                    </button>
                  ) : null}
                </span>
              </div>
              {open === key ? (
                <ul className="mt-2 space-y-0.5 pl-2 font-mono text-xs text-muted-foreground">
                  {r.places.slice(0, 20).map((p) => (
                    <li key={`${p.repo}:${p.file}`}>
                      {p.repo} · {p.file}:{p.lines.join(", ")}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Flags last for this visit only in the preview.</p>
      </section>
      <aside className="space-y-4 text-xs">
        <Panel title="Where it was found" rows={[...bySource]} />
        <Panel title="By repo" rows={[...byRepo]} />
      </aside>
    </div>
  );
}

function Panel({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="mb-2 font-medium">{title}</p>
      <ul className="space-y-1">
        {rows
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([k, n]) => (
            <li key={k} className="flex justify-between gap-2">
              <span className="truncate">{k}</span>
              <span className="tabular-nums text-muted-foreground">{n}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}

/** Screen C: one token, how it resolves and where it's used. */
function OneToken({ set, name, onOpen }: { set: Merged; name: string; onOpen: (n: string) => void }) {
  const chain: Def[] = [];
  let cur = set.defs.get(name);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.name)) {
    seen.add(cur.name);
    chain.push(cur);
    cur = cur.aliasOf ? set.defs.get(cur.aliasOf) : undefined;
  }
  const head = chain[0];
  const uses = set.uses.get(name);
  const matching = [...set.raw.values()].filter((r) => r.match.token === name);
  const flags = [...set.flags.values()].filter((f) => f.token === name);
  if (!head) return <p className="text-sm text-muted-foreground">This token isn't in the scans' data.</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-2">
        <h2 className="text-sm font-medium">How it resolves</h2>
        <ol className="space-y-2">
          {chain.map((d, i) => (
            <li key={d.name} className="space-y-1">
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs capitalize text-muted-foreground">{d.systemTier ?? d.tier ?? "variable"}</p>
                <p className="font-mono text-sm font-medium">{d.name}</p>
                {i === chain.length - 1 ? (
                  <p className="mt-1 text-xs">
                    <Value value={d.value} />
                  </p>
                ) : null}
              </div>
              {i < chain.length - 1 ? <p aria-hidden className="pl-4 text-muted-foreground">↓</p> : null}
            </li>
          ))}
        </ol>
        {head.deprecated ? (
          <p className="rounded-md bg-status-warn-tint p-2 text-xs text-status-warn-text">
            Deprecated{head.deprecated.replacement ? `: use ${head.deprecated.replacement}` : ""}.
          </p>
        ) : null}
        {flags.map((f) =>
          f.kind === "global-direct" || f.kind === "primitive-direct" ? (
            <div key={f.kind} className="rounded-md bg-status-warn-tint p-2 text-xs text-status-warn-text">
              Used directly {f.count} {f.count === 1 ? "time" : "times"}, against {set.name}&apos;s rule. Use an alias instead:{" "}
              {f.suggest.map((s) => (
                <button key={s} type="button" className="mr-2 font-mono underline" onClick={() => onOpen(s)}>
                  {s}
                </button>
              ))}
            </div>
          ) : null,
        )}
      </section>
      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-medium">Where it is used</h2>
          <p className="text-xs text-muted-foreground">
            {uses ? `${uses.count} uses in ${uses.repos.size} ${uses.repos.size === 1 ? "repo" : "repos"}: ${[...uses.repos].join(", ")}` : "Not referenced in the scanned files."}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-medium">Hard-coded values that match it</h2>
          {matching.length ? (
            <ul className="mt-1 space-y-1 text-xs">
              {matching.map((r) => (
                <li key={`${r.type}|${r.value}`} className="flex items-center gap-3">
                  <Value value={r.value} />
                  <span className="text-muted-foreground">
                    {r.match.kind} · {r.count} {r.count === 1 ? "place" : "places"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">None.</p>
          )}
        </div>
      </section>
    </div>
  );
}
