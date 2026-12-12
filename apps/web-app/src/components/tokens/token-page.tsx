"use client";
/** T3 · one token's page (FigJam draft 4): the rule it breaks, how it resolves, the components that use it, and matching values. */
import Link from "next/link";
import { useMemo } from "react";
import type { RepoTokens } from "@scoutui/web-shared";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { chainOf, GLOBAL_STYLES, mergeTokens, ownersOfUse, tokenType } from "@/lib/tokens-model";
import { OwnerLink, tokenHref, Value } from "./tokens-explorer";

export function TokenPage({ repos, token, setId }: { repos: RepoTokens[]; token: string; setId: string }) {
  const sets = useMemo(() => mergeTokens(repos), [repos]);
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
        <div key={f.kind} className="max-w-3xl rounded-lg border border-status-warn-text bg-status-warn-tint p-4 text-sm text-status-warn-text">
          <p className="font-medium">
            {f.kind === "deprecated" ? `Deprecated, still used ${f.count} ${f.count === 1 ? "time" : "times"}` : `Used directly ${f.count} ${f.count === 1 ? "time" : "times"}, against ${set.name}'s rule`}
          </p>
          {f.suggest.length ? (
            <p className="mt-1 text-xs">
              {f.kind === "deprecated" ? "Replace with " : "Use an alias that points here instead: "}
              {f.suggest.map((s, i) => (
                <span key={s}>
                  {i ? ", " : ""}
                  <Link href={tokenHref(set.id, s)} className="font-mono underline">
                    {s}
                  </Link>
                </span>
              ))}
            </p>
          ) : null}
        </div>
      ))}

      <section className="space-y-2">
        <h2 className="text-sm font-medium">How it resolves</h2>
        <ol className="flex flex-wrap items-center gap-2">
          {chain.map((d, i) => (
            <li key={d.name} className="flex items-center gap-2">
              <div className="min-w-56 rounded-lg border border-border bg-muted/40 p-3">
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

        <section className="space-y-6">
          <div className="space-y-2">
            <h2 className="text-sm font-medium">
              Used by components{" "}
              <span className="font-normal text-muted-foreground">
                · {use ? `${use.count} ${use.count === 1 ? "use" : "uses"} in ${use.repos.size} ${use.repos.size === 1 ? "repo" : "repos"}` : "not referenced in the scanned files"}
              </span>
            </h2>
            {owners.length ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Component</th>
                      <th className="px-3 py-2 font-medium">Repo</th>
                      <th className="px-3 py-2 text-right font-medium">Uses</th>
                      <th className="px-3 py-2 font-medium">{flags.length ? "Places to fix" : "File"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {owners.map((o, i) => (
                      <tr key={`${o.name}-${i}`} className="border-t border-border/70 align-top">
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
