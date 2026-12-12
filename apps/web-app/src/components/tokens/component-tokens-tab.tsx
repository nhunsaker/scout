"use client";
/**
 * T4 · a component page's Tokens tab, for the component's owner (FigJam "who
 * each view is for", V3): its problems first, ranked by severity, with one
 * "Copy fix prompt" for the whole component; then the tokens it uses
 * correctly, lighter, for reference.
 */
import Link from "next/link";
import { useMemo } from "react";
import type { RepoTokens } from "@scoutui/web-shared";
import { componentTokens, type Problem, problemsOf } from "@/lib/tokens-model";
import { CopyFixPrompt, SeverityLabel } from "./fix-prompt";
import { TokenPreview } from "./token-preview";
import { tokenHref } from "./tokens-explorer";

export function ComponentTokensTab({ repoTokens, componentId, componentName }: { repoTokens: RepoTokens; componentId: string; componentName: string }) {
  const data = useMemo(() => componentTokens([repoTokens], repoTokens.repoId, componentId), [repoTokens, componentId]);
  const commits = useMemo(() => new Map([[repoTokens.repoId, repoTokens.commit]]), [repoTokens]);
  const problems: Problem[] = useMemo(() => {
    if (!data) return [];
    // This component's share of each problem: only the places that belong to it.
    return problemsOf(data.set)
      .map((p) => ({ ...p, places: p.places.filter((pl) => pl.owners.some((o) => o.componentId === componentId)) }))
      .filter((p) => p.places.length)
      .map((p) => ({ ...p, count: p.places.reduce((n, pl) => n + pl.lines.length, 0) }));
  }, [data, componentId]);
  if (!data || (!data.uses.length && !data.raw.length)) {
    return <p className="py-6 text-sm text-muted-foreground">This component's styles use no tokens and no hard-coded values Scout counts, or its styles are global and not tied to it.</p>;
  }
  const { set, uses } = data;
  const problemTokens = new Set(problems.map((p) => p.token).filter(Boolean));
  const fine = uses.filter((u) => !problemTokens.has(u.token)).sort((a, b) => b.count - a.count);

  return (
    <div className="space-y-6 py-4">
      {problems.length ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-warn-text/60 bg-status-warn-tint px-4 py-3">
            <p className="text-sm font-medium text-status-warn-text">
              {problems.length} {problems.length === 1 ? "problem" : "problems"} in {componentName}'s styles
            </p>
            <CopyFixPrompt set={set} problems={problems} commits={commits} primary label={`Copy fix prompt for ${componentName}`} />
          </div>
          <div className="panel overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-label text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Severity</th>
                  <th className="px-3 py-2 font-medium">Token</th>
                  <th className="px-3 py-2 font-medium">Where</th>
                  <th className="px-3 py-2 font-medium">What to do</th>
                </tr>
              </thead>
              <tbody>
                {problems.map((p) => (
                  <tr key={`${p.kind}|${p.token}|${p.value ?? ""}`} className="border-t align-top transition-colors hover:bg-secondary dark:hover:bg-accent">
                    <td className="px-3 py-2">
                      <SeverityLabel severity={p.severity} />
                    </td>
                    <td className="px-3 py-2">
                      {p.token ? (
                        <Link href={tokenHref(set.id, p.token)} className="break-all font-mono text-xs font-medium hover:underline">
                          {p.token}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{p.value}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{p.places.map((pl) => `${pl.file.split("/").pop()}:${pl.lines.join(", ")}`).join(" · ")}</td>
                    <td className="px-3 py-2 text-xs">{p.kind === "no-token" ? `${p.value}: no token has this value; add one or use the nearest` : p.kind === "hard-coded" || p.kind === "close" ? `Replace ${p.value} with ${p.use}` : `Use ${p.use}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <p className="panel px-4 py-3 text-sm text-muted-foreground">No token problems in {componentName}'s styles.</p>
      )}
      {fine.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">Tokens it uses correctly ({fine.length})</h3>
          <ul className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
            {fine.map((u) => (
              <li key={u.token} className="flex items-center gap-2">
                {u.def ? <TokenPreview def={u.def} /> : null}
                <Link href={tokenHref(set.id, u.token)} className="font-mono hover:underline">
                  {u.token}
                </Link>
                <span>×{u.count}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
