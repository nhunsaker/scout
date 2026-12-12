"use client";
/** T4 · a component page's Tokens tab (FigJam draft 4): the tokens this component's styles use, their flags, and its hard-coded values. */
import Link from "next/link";
import { useMemo } from "react";
import type { RepoTokens } from "@scoutui/web-shared";
import { componentTokens } from "@/lib/tokens-model";
import { cn } from "@/lib/utils";
import { tokenHref, Value } from "./tokens-explorer";

export function ComponentTokensTab({ repoTokens, componentId }: { repoTokens: RepoTokens; componentId: string }) {
  const data = useMemo(() => componentTokens([repoTokens], repoTokens.repoId, componentId), [repoTokens, componentId]);
  if (!data || (!data.uses.length && !data.raw.length)) {
    return <p className="py-6 text-sm text-muted-foreground">This component's styles use no tokens and no hard-coded values Scout counts, or its styles are global and not tied to it.</p>;
  }
  const { set, uses, raw } = data;
  const flagged = uses.filter((u) => u.flag).length;
  const placesOf = (u: (typeof uses)[number]) =>
    u.flag?.places.filter((p) => p.owners.some((o) => o.componentId === componentId)).map((p) => `${p.file}:${p.lines.join(", ")}`).join(" · ");
  return (
    <div className="space-y-6 py-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Token uses" value={uses.reduce((n, u) => n + u.count, 0)} note={`from ${set.id}${set.versions.length ? ` ${set.versions.join(", ")}` : ""}`} />
        <Tile label={set.adapter === "pie" ? "Globals used directly" : "Flagged"} value={flagged} note="each with what to use instead" lead={flagged > 0} />
        <Tile label="Hard-coded values" value={raw.reduce((n, r) => n + r.count, 0)} note="in this component's styles" />
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Token</th>
              <th className="px-3 py-2 font-medium">Tier</th>
              <th className="px-3 py-2 text-right font-medium">Uses</th>
              <th className="px-3 py-2 font-medium">Flag</th>
            </tr>
          </thead>
          <tbody>
            {uses
              .sort((a, b) => Number(Boolean(b.flag)) - Number(Boolean(a.flag)) || b.count - a.count)
              .map((u) => (
                <tr key={u.token} className="border-t border-border/70 align-top">
                  <td className="px-3 py-2">
                    <Link href={tokenHref(set.id, u.token)} className="break-all font-mono text-xs font-medium hover:underline">
                      {u.token}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-xs capitalize text-muted-foreground">{u.def?.systemTier ?? u.def?.tier ?? "–"}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">{u.count}</td>
                  <td className="px-3 py-2 text-xs text-status-warn-text">
                    {u.flag ? (
                      <>
                        {u.flag.kind === "deprecated" ? "deprecated" : "used directly"}
                        {u.flag.suggest[0] ? ` → ${u.flag.suggest[0]}` : ""}
                        <span className="block font-mono text-muted-foreground">{placesOf(u)}</span>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {raw.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Hard-coded values</h3>
          <ul className="space-y-1 text-xs">
            {raw.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-3">
                <Value value={r.value} />
                <span className="text-muted-foreground">
                  {r.match.token ? `${r.match.kind} match: ${r.match.token}` : "no token"} ·{" "}
                  {r.places.filter((p) => p.owners.some((o) => o.componentId === componentId)).map((p) => `${p.file}:${p.lines.join(", ")}`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Tile({ label, value, note, lead }: { label: string; value: number; note: string; lead?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-4", lead ? "border-status-warn-text bg-status-warn-tint" : "border-border")}>
      <p className={cn("text-xs font-medium", lead ? "text-status-warn-text" : "text-muted-foreground")}>{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value.toLocaleString()}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
