"use client";
/** T3 · one token's page (FigJam draft 4): the rule it breaks, how it resolves, the components that use it, and matching values. */
import Link from "next/link";
import { useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { RepoTokens } from "@scoutui/web-shared";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { chainOf, type Def, GLOBAL_STYLES, type MergedFlag, type MergedSet, mergeTokens, ownerHref, ownersOfUse, problemsOf, suggestionOrder, tokenType } from "@/lib/tokens-model";
import { CopyFixPrompt } from "./fix-prompt";
import { OwnerLink, tokenHref, Value } from "./tokens-explorer";

export function TokenPage({ repos, token, setId }: { repos: RepoTokens[]; token: string; setId: string }) {
  const sets = useMemo(() => mergeTokens(repos), [repos]);
  const commits = useMemo(() => new Map(repos.map((r) => [r.repoId, r.commit])), [repos]);
  const set = sets.find((s) => s.id === setId) ?? sets.find((s) => s.defs.has(token));
  const back = `/tokens${set ? `?set=${encodeURIComponent(set.id)}` : ""}`;
  const head = set?.defs.get(token);
  if (!set || !head) {
    return (
      <div className="space-y-4">
        <BackLink href={back}>Tokens</BackLink>
        <h1 className="break-all font-mono text-2xl font-semibold">{token}</h1>
        <p className="text-sm text-muted-foreground">No scan has used or matched this token.</p>
      </div>
    );
  }
  const chain = chainOf(set, token);
  const literal = chain.at(-1);
  const use = set.uses.get(token);
  const owners = ownersOfUse(use);
  const flags = [...set.flags.values()].filter((f) => f.token === token);
  const matching = [...set.raw.values()].filter((r) => r.match.token === token);
  const placesByOwner = new Map<string, string[]>();
  for (const f of flags)
    for (const p of f.places) {
      // Keyed by repo and component: the same component name in two repos keeps its own places.
      const key = p.owners[0] ? `${p.repo}|${p.owners[0].name}` : GLOBAL_STYLES;
      placesByOwner.set(key, [...(placesByOwner.get(key) ?? []), `${p.file}:${p.lines.join(", ")}`]);
    }

  return (
    <div className="space-y-6">
      <BackLink href={back}>Tokens</BackLink>
      <header className="space-y-2">
        <h1 className="flex flex-wrap items-center gap-2 break-all font-mono text-2xl font-semibold">
          {token}
          {head.deprecated ? <Badge variant="warning">deprecated</Badge> : null}
        </h1>
        <p className="text-xs text-muted-foreground">
          {set.id}
          {set.versions.length ? ` ${set.versions.join(", ")}` : ""} · <span className="capitalize">{head.systemTier ?? head.tier ?? "no tier"}</span>
          {head.systemTier && head.tier ? ` (${head.tier})` : ""} · {tokenType(head)} · {literal?.value}
        </p>
      </header>

      {flags.map((f) => (
        <FlagCallout key={f.kind} flag={f} set={set} commits={commits} usesOf={(n) => set.uses.get(n)?.count ?? 0} />
      ))}

      <section className="space-y-2">
        <h2 className="text-sm font-medium">How it resolves</h2>
        <ol className="flex flex-wrap items-center gap-2">
          {chain.map((d, i) => (
            <li key={d.name} className="flex items-center gap-2">
              <div className="min-w-56 panel p-3">
                <p className="text-xs capitalize text-muted-foreground">{d.systemTier ?? d.tier ?? "variable"}</p>
                {d.name === token ? (
                  <p className="break-all font-mono text-sm font-medium">{d.name}</p>
                ) : (
                  <Link href={tokenHref(set.id, d.name)} className="break-all font-mono text-sm font-medium hover:underline">
                    {d.name}
                  </Link>
                )}
                {i === chain.length - 1 ? (
                  <p className="mt-1 text-xs">
                    <Value value={d.value} />
                  </p>
                ) : null}
              </div>
              {i < chain.length - 1 ? (
                <span aria-hidden className="text-muted-foreground">
                  →
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </section>

        <ModesTable token={head} suggestion={flags.find((f) => f.kind.endsWith("-direct")) ? set.defs.get(suggestionOrder(flags.find((f) => f.kind.endsWith("-direct"))?.suggest ?? [], (n) => set.uses.get(n)?.count ?? 0)[0] ?? "") : undefined} literal={literal} />
        <section className="space-y-6">
          <div className="space-y-2">
            <h2 className="text-sm font-medium">
              Used by components{" "}
              <span className="font-normal text-muted-foreground">
                · {use ? `${use.count} ${use.count === 1 ? "use" : "uses"} in ${use.repos.size} ${use.repos.size === 1 ? "repo" : "repos"}` : "not referenced in the scanned files"}
              </span>
            </h2>
            {owners.length ? (
              <div className="panel overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-left text-label text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Component</th>
                      <th className="px-3 py-2 font-medium">Repo</th>
                      <th className="px-3 py-2 text-right font-medium">Uses</th>
                      <th className="px-3 py-2 font-medium">{flags.length ? "Places to fix" : "File"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {owners.map((o, i) => (
                      <tr key={`${o.name}-${i}`} className="border-t align-top transition-colors hover:bg-secondary dark:hover:bg-accent">
                        <td className="px-3 py-2 text-xs">
                          <OwnerLink owner={o.owner} name={o.name} />
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{o.owner?.repo ?? [...(use?.repos ?? [])].join(", ")}</td>
                        <td className="px-3 py-2 text-right text-xs tabular-nums">{o.count}</td>
                        <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                          {(placesByOwner.get(o.owner ? `${o.owner.repo}|${o.name}` : GLOBAL_STYLES) ?? []).join(" · ") || o.owner?.file || "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Hard-coded values that match it</h2>
            {matching.length ? (
              <ul className="space-y-1 text-xs">
                {matching.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-center gap-3">
                    <Value value={r.value} />
                    <span className="text-muted-foreground">
                      {r.match.kind} · {r.count} {r.count === 1 ? "place" : "places"} ·{" "}
                      {r.places.map((p) => `${p.owners[0]?.name ?? GLOBAL_STYLES} (${p.file}:${p.lines.join(", ")})`).join(", ")}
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

/**
 * The "used directly" or "deprecated" callout (option B on the board): one
 * suggested token, the other aliases on demand, and the places to fix in the
 * same box. An alias the repos already use is suggested first, so the team's
 * habit wins; otherwise the plainest name (no link, strong or italic).
 */
function FlagCallout({ flag, set, commits, usesOf }: { flag: MergedFlag; set: MergedSet; commits: Map<string, string | undefined>; usesOf: (name: string) => number }) {
  const setId = set.id;
  const setName = set.name;
  const options = suggestionOrder(flag.suggest, usesOf);
  const [best, ...rest] = options;
  const why = (n: string) => (usesOf(n) ? `used ${usesOf(n)}× here` : n === best ? "plainest name" : "not used here");
  const deprecated = flag.kind === "deprecated";
  const [open, setOpen] = useState(false);
  return (
    <div className="panel max-w-4xl space-y-3 border-status-warn-text/60 p-4 text-sm">
      <p className="flex items-center gap-2 font-medium text-status-warn-text">
        <TriangleAlert aria-hidden className="size-4 shrink-0" />
        {deprecated ? `Deprecated, still used ${flag.count} ${flag.count === 1 ? "time" : "times"}.` : `Used directly ${flag.count} ${flag.count === 1 ? "time" : "times"}.`}{" "}
        <span className="font-normal">{deprecated ? `${setName} names a replacement.` : `${setName}'s rule: use an alias.`}</span>
      </p>
      {best ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-7 text-xs text-muted-foreground">{deprecated ? "With" : "Use"}</span>
          <Link href={tokenHref(setId, best)} className="inline-flex items-center gap-2 rounded-full bg-foreground px-3 py-1 font-mono text-xs text-background hover:opacity-90">
            {best}
            <span className="font-sans text-[11px] opacity-70">{why(best)}</span>
          </Link>
          {rest.length ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-xs font-medium text-primary hover:underline">
              {open ? "Hide" : `+${rest.length}`} other {rest.length === 1 ? "alias" : "aliases"} {open ? "▴" : "▾"}
            </button>
          ) : null}
        </div>
      ) : null}
      {flag.places.length ? (
        <div className="pl-9">
          <CopyFixPrompt set={set} problems={problemsOf(set).filter((p) => p.token === flag.token && p.kind !== "hard-coded" && p.kind !== "close")} commits={commits} primary />
        </div>
      ) : null}
      {open && rest.length ? (
        <ul className="ml-10 space-y-1 rounded-md bg-muted/50 p-2">
          {rest.map((n) => (
            <li key={n} className="flex flex-wrap items-center gap-3 text-xs">
              <Link href={tokenHref(setId, n)} className="font-mono hover:underline">
                {n}
              </Link>
              <span className="text-muted-foreground">{why(n)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {flag.places.length ? (
        <div className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 text-xs">
          <span className="text-muted-foreground">Fix in</span>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
          {flag.places.slice(0, 6).map((p) => {
            const owner = p.owners[0];
            const href = owner && ownerHref(owner);
            const where = `${p.file.split("/").pop()}:${p.lines.join(", ")}`;
            return (
              <span key={`${p.repo}:${p.file}`}>
                {href ? (
                  <Link href={href} className="font-medium hover:underline">
                    {owner.name}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{owner?.name ?? GLOBAL_STYLES}</span>
                )}{" "}
                <span className="font-mono text-muted-foreground">· {where}</span>
              </span>
            );
          })}
          {flag.places.length > 6 ? <span className="text-muted-foreground">+{flag.places.length - 6}</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const MODES = [
  ["default", "Default"],
  ["highcontrast", "High contrast"],
  ["dark", "Dark"],
  ["highcontrast-dark", "High contrast dark"],
] as const;

/**
 * What the token looks like in each mode (FigJam "token previews", P2), next
 * to the suggested alias when the token is used directly: a global stays the
 * same in every mode, while its alias can change (PIE: --dt-color-white stays
 * #fff in dark mode; --dt-color-container-default turns #2b2a28).
 */
function ModesTable({ token, suggestion, literal }: { token: Def; suggestion: Def | undefined; literal: Def | undefined }) {
  if (tokenType(token) !== "color") return null;
  const valueIn = (d: Def | undefined, mode: string, fallback?: string) => (mode === "default" ? (d?.resolved ?? d?.value ?? fallback) : (d?.modes?.[mode] ?? d?.resolved ?? fallback ?? d?.value));
  const own = (mode: string) => valueIn(token, mode, literal?.value);
  const anyModes = token.modes || suggestion?.modes;
  if (!anyModes) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">In each mode</h2>
      <div className="panel inline-block px-4 py-2">
      <table className="text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1 pr-6 font-medium">Mode</th>
            <th className="py-1 pr-6 font-medium font-mono">{token.name}</th>
            {suggestion ? <th className="py-1 pr-6 font-medium font-mono">{suggestion.name} (suggested)</th> : null}
          </tr>
        </thead>
        <tbody>
          {MODES.map(([mode, label]) => {
            const a = own(mode);
            const b = suggestion ? valueIn(suggestion, mode) : undefined;
            return (
              <tr key={mode} className="border-t">
                <td className="py-2 pr-6 text-xs">{label}</td>
                <td className="py-2 pr-6">
                  <ModeSwatch value={a} />
                </td>
                {suggestion ? (
                  <td className="py-2 pr-6">
                    <ModeSwatch value={b} />
                    {b && a && b !== a ? <span className="ml-3 text-xs text-status-warn-text">differs: the token used now doesn't follow this mode</span> : null}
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

function ModeSwatch({ value }: { value: string | undefined }) {
  if (!value) return <span className="text-xs text-muted-foreground">–</span>;
  return (
    <span className="inline-flex items-center gap-2 font-mono text-xs">
      <span className="inline-block h-6 w-12 rounded border border-border" style={{ background: value }} />
      {value}
    </span>
  );
}
