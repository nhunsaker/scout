/**
 * The Scout panel (FigJam "Storybook and Scout", frames A to D): a header strip naming the component and its uses,
 * then Usage, Prop coverage and From real usage. A retired component leads with its note and uses left, and its
 * tab title carries a badge; the story canvas is left alone.
 */
// Classic JSX (React.createElement), so elements come from the React Storybook's manager runs, whatever its version.
// biome-ignore lint/correctness/noUnusedImports: classic JSX compiles to React.createElement
import React, { type CSSProperties, type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { type StorybookTheme, useTheme as useEmotionTheme } from "storybook/theming";
import {
  type CombinationRow,
  combinationCoverage,
  combinationFor,
  type CoverageRow,
  deprecationText,
  findEntry,
  plural,
  propCoverage,
  storiesOf,
  storyCode,
  storyPrompt,
} from "./coverage.js";
import { loadUsageFile, store } from "./store.js";
import type { StoryFacts, UsageEntry, UsageFile } from "./usage.js";

type Theme = StorybookTheme;
const useTheme = (): Theme => useEmotionTheme() as Theme;
type View = "usage" | "coverage" | "stories";

function useStore() {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** The colours the panel uses, from Storybook's theme so it follows light and dark. */
function palette(t: Theme) {
  return {
    text: t.color.defaultText,
    muted: (t as { textMutedColor?: string }).textMutedColor ?? t.color.mediumdark,
    border: t.appBorderColor,
    accent: t.color.secondary,
    ok: t.color.positiveText,
    gap: t.color.warningText,
    bad: t.color.negativeText,
    badBg: t.background.negative,
    okBg: t.background.positive,
    gapBg: t.background.warning,
    subtle: t.background.hoverable,
    card: t.background.content,
  };
}

const mono: CSSProperties = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" };

export function Panel({ active }: { active: boolean }) {
  const { file, stories, current } = useStore();
  useEffect(() => {
    void loadUsageFile();
  }, []);
  if (!active) return null;
  return (
    <div style={{ padding: "12px 16px 24px", fontSize: 13, lineHeight: 1.45 }} data-testid="scout-panel">
      <PanelBody fileState={file} stories={stories} current={current} />
    </div>
  );
}

function PanelBody({ fileState, stories, current }: { fileState: ReturnType<typeof store.get>["file"]; stories: StoryFacts[] | null; current: StoryFacts | null }) {
  if (fileState.state === "loading") return <Note>Loading Scout usage…</Note>;
  if (fileState.state === "missing")
    return (
      <Note title="No Scout usage file in this Storybook">
        Scout reads <code>{fileState.path}</code> from the Storybook's static files. Write it with{" "}
        <code>scout export --usage --package '&lt;your packages&gt;' --out &lt;static dir&gt;/scout-usage.json</code>, then rebuild Storybook.
      </Note>
    );
  if (fileState.state === "invalid")
    return (
      <Note title="Scout couldn't read its usage file">
        <code>{fileState.path}</code>: {fileState.reason}. Export it again with the current Scout CLI.
      </Note>
    );
  if (!current) return <Note>Open a story to see how products use its component.</Note>;
  const file = fileState.file;
  const entry = findEntry(file, current);
  if (!entry)
    return (
      <Note title={current.component ? `No product uses ${current.component}` : "This story doesn't name a component"}>
        {current.component
          ? `Scout's latest scans of ${file.packages} find no uses of it, or it isn't in those packages.`
          : "Set component in the stories file's default export (for example component: 'my-button') so Scout can match it."}
        <Freshness file={file} />
      </Note>
    );
  return <EntryPanel key={entry.tag} file={file} entry={entry} stories={stories} current={current} />;
}

function EntryPanel({ file, entry, stories, current }: { file: UsageFile; entry: UsageEntry; stories: StoryFacts[] | null; current: StoryFacts }) {
  const c = palette(useTheme());
  const own = useMemo(() => (stories?.length ? storiesOf(entry, stories, file) : [current]), [entry, stories, file, current]);
  const coverage = useMemo(() => propCoverage(entry, own), [entry, own]);
  const combos = useMemo(() => combinationCoverage(entry, own), [entry, own]);
  const gaps = coverage.filter((r) => !r.storyIds.length).length;
  const [view, setView] = useState<View>("usage");
  const [chosen, setChosen] = useState<{ props: Record<string, string>; uses: number } | null>(null);
  const deprecation = deprecationText(entry);
  const partial = !stories?.length;

  const makeStory = (props: Record<string, string>, uses: number) => {
    setChosen({ props, uses });
    setView("stories");
  };

  return (
    <>
      <Header file={file} entry={entry} deprecation={deprecation} />
      <nav style={{ display: "flex", gap: 4, margin: "12px 0", borderBottom: `1px solid ${c.border}` }} aria-label="Scout views">
        <Tab on={view === "usage"} onClick={() => setView("usage")}>
          {deprecation ? "Uses left" : "Usage"}
        </Tab>
        <Tab on={view === "coverage"} onClick={() => setView("coverage")}>
          Prop coverage{gaps ? <Count tone="gap">{gaps}</Count> : null}
        </Tab>
        <Tab on={view === "stories"} onClick={() => setView("stories")}>
          From real usage
        </Tab>
      </nav>
      {view === "usage" ? <UsageView entry={entry} own={own} coverage={coverage} combos={combos} deprecated={Boolean(deprecation)} /> : null}
      {view === "coverage" ? <CoverageView entry={entry} rows={coverage} own={own} partial={partial} onMake={makeStory} /> : null}
      {view === "stories" ? <StoriesView file={file} entry={entry} combos={combos} chosen={chosen} onChoose={setChosen} fileName={own.find((s) => s.fileName)?.fileName ?? null} /> : null}
      <Freshness file={file} />
    </>
  );
}

function Header({ file, entry, deprecation }: { file: UsageFile; entry: UsageEntry; deprecation: { label: string; note: string } | null }) {
  const c = palette(useTheme());
  const href = `${file.source.replace(/\/$/, "")}/packages/${encodeURIComponent(entry.package)}`;
  const bg = deprecation ? c.badBg : c.subtle;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "8px 12px", borderRadius: 6, background: bg, border: `1px solid ${deprecation ? c.bad : c.border}` }} data-testid="scout-header">
      <span style={{ ...mono, fontWeight: 600, color: deprecation ? c.bad : c.text }}>{entry.package}</span>
      {deprecation ? <Badge tone="bad">{deprecation.label}</Badge> : null}
      <span style={{ color: deprecation ? c.bad : c.text }}>
        {deprecation ? `${plural(entry.uses, "use")} left in ${plural(entry.repos, "repo")}` : `${plural(entry.uses, "use")} in ${plural(entry.repos, "repo")}`}
      </span>
      {deprecation ? <span style={{ color: c.bad }}>{deprecation.note}</span> : null}
      <a href={href} target="_blank" rel="noreferrer" style={{ marginLeft: "auto", color: deprecation ? c.bad : c.accent, fontWeight: 600, textDecoration: "none" }}>
        Open in Scout ↗
      </a>
    </div>
  );
}

function UsageView({ entry, own, coverage, combos, deprecated }: { entry: UsageEntry; own: StoryFacts[]; coverage: CoverageRow[]; combos: CombinationRow[]; deprecated: boolean }) {
  const c = palette(useTheme());
  const shownCombos = combos.filter((r) => r.storyIds.length).length;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 24 }}>
      <section>
        {deprecated && entry.trend.length ? <Trend entry={entry} /> : null}
        <H>Versions in use</H>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <tbody>
            {entry.versions.map((v) => (
              <tr key={v.version} style={{ borderTop: `1px solid ${c.border}` }}>
                <td style={{ ...mono, padding: "4px 8px 4px 0" }}>{v.version}</td>
                <td style={{ padding: "4px 8px", color: c.muted }}>{v.repoNames ? v.repoNames.join(", ") : plural(v.repos, "repo")}</td>
                <td style={{ padding: "4px 0", textAlign: "right" }}>{entry.newestVersion && v.version !== entry.newestVersion ? <Badge tone="gap">behind</Badge> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {entry.reposBehind ? <p style={{ color: c.muted, margin: "6px 0 0" }}>{plural(entry.reposBehind, "repo")} on an older version than {entry.newestVersion}.</p> : null}
      </section>
      <section>
        <H>Props as products use them</H>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <tbody>
            {entry.props.slice(0, 8).map((p) => (
              <tr key={p.name} style={{ borderTop: `1px solid ${c.border}` }}>
                <td style={{ ...mono, padding: "4px 8px 4px 0", verticalAlign: "top" }}>{p.name}</td>
                <td style={{ padding: "4px 0", color: c.muted }}>
                  {p.values.length
                    ? p.values
                        .slice(0, 4)
                        .map((v) => `${v.value}${v.isDefault ? " (default)" : ""} ${v.count}`)
                        .join(" · ")
                    : null}
                  {p.dynamic ? `${p.values.length ? " · " : ""}expression ${p.dynamic}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section style={{ gridColumn: "1 / -1", borderTop: `1px solid ${c.border}`, paddingTop: 8, color: c.muted }}>
        {entry.unusedProps.length ? (
          <p style={{ margin: "0 0 4px" }}>
            Unused props (declared, never passed): <span style={mono}>{entry.unusedProps.join(", ")}</span>
          </p>
        ) : null}
        <p style={{ margin: 0 }} data-testid="scout-story-coverage">
          Story coverage: {plural(own.length, "story", "stories")} · {coverage.filter((r) => r.storyIds.length).length} of {coverage.length} prop values products pass have a story
          {combos.length ? ` · ${shownCombos} of the ${combos.length} most common combinations` : ""}
        </p>
      </section>
    </div>
  );
}

function Trend({ entry }: { entry: UsageEntry }) {
  const c = palette(useTheme());
  const points = entry.trend.slice(-6);
  const max = Math.max(1, ...points.map((p) => p.uses));
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <div style={{ marginBottom: 16 }}>
      <H>Trend</H>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 48 }} aria-label="Uses by month">
        {points.map((p) => (
          <div key={p.month} title={`${p.month}: ${p.uses}`} style={{ width: 18, height: `${Math.max(4, (p.uses / max) * 48)}px`, background: c.bad, borderRadius: 2 }} />
        ))}
      </div>
      {first && last ? (
        <p style={{ color: c.muted, margin: "4px 0 0" }}>
          {last.uses} now{points.length > 1 ? `, from ${first.uses} in ${first.month}` : ""}
        </p>
      ) : null}
    </div>
  );
}

function CoverageView({ entry, rows, own, partial, onMake }: { entry: UsageEntry; rows: CoverageRow[]; own: StoryFacts[]; partial: boolean; onMake: (props: Record<string, string>, uses: number) => void }) {
  const c = palette(useTheme());
  const shown = rows.filter((r) => r.storyIds.length).length;
  const names = new Map(own.map((s) => [s.id, s.name]));
  if (!rows.length) return <Note>Products pass no option values Scout can list for {entry.tag}.</Note>;
  return (
    <section>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" }}>
        <Badge tone="ok">in stories {shown}</Badge>
        <Badge tone="gap">used in products, no story {rows.length - shown}</Badge>
        {partial ? <span style={{ color: c.muted }}>Only the open story was read; Scout couldn't read the others.</span> : null}
      </div>
      <table style={{ borderCollapse: "collapse", width: "100%" }} data-testid="scout-coverage">
        <thead>
          <tr style={{ color: c.muted, textAlign: "left" }}>
            <th style={{ padding: "4px 8px 4px 0", fontWeight: 600 }}>Prop and value</th>
            <th style={{ padding: "4px 8px", fontWeight: 600, textAlign: "right" }}>Uses in products</th>
            <th style={{ padding: "4px 8px", fontWeight: 600 }}>In a story?</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.prop}=${r.value}`} style={{ borderTop: `1px solid ${c.border}` }}>
              <td style={{ ...mono, padding: "4px 8px 4px 0" }}>
                {r.prop} = {r.value}
                {r.isDefault ? <span style={{ color: c.muted, fontFamily: "inherit" }}> (default)</span> : null}
              </td>
              <td style={{ padding: "4px 8px", textAlign: "right" }}>{r.uses}</td>
              <td style={{ padding: "4px 8px", color: r.storyIds.length ? c.ok : c.gap, fontWeight: 600 }} title={r.storyIds.map((id) => names.get(id) ?? id).join(", ")}>
                {r.storyIds.length ? `yes · ${plural(r.storyIds.length, "story", "stories")}` : "no story"}
              </td>
              <td style={{ padding: "4px 0", textAlign: "right" }}>
                {r.storyIds.length ? null : (
                  <LinkButton
                    onClick={() => {
                      const combo = combinationFor(entry, r);
                      onMake(combo.props, combo.uses);
                    }}
                  >
                    Make story →
                  </LinkButton>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function StoriesView({ file, entry, combos, chosen, onChoose, fileName }: { file: UsageFile; entry: UsageEntry; combos: CombinationRow[]; chosen: { props: Record<string, string>; uses: number } | null; onChoose: (c: { props: Record<string, string>; uses: number }) => void; fileName: string | null }) {
  const c = palette(useTheme());
  const firstGap = combos.find((r) => !r.storyIds.length) ?? combos[0];
  const pick = chosen ?? (firstGap ? { props: firstGap.props, uses: firstGap.uses } : null);
  const key = (p: Record<string, string>) => JSON.stringify(Object.entries(p).sort());
  const inList = pick ? combos.some((r) => key(r.props) === key(pick.props)) : false;
  if (!pick) return <Note>Scout has no real combinations of option values for {entry.tag} yet.</Note>;
  const prompt = storyPrompt({ entry, props: pick.props, uses: pick.uses, fileName, builtAt: file.builtAt });
  const code = storyCode(pick.props, pick.uses, file.builtAt);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 1fr) minmax(280px, 1.4fr)", gap: 16 }}>
      <section>
        <H>Most common real combinations of {entry.tag}</H>
        <div style={{ display: "grid", gap: 6 }}>
          {[...(inList ? [] : [{ props: pick.props, uses: pick.uses, storyIds: [] as string[] }]), ...combos].map((r) => {
            const on = key(r.props) === key(pick.props);
            return (
              <button
                type="button"
                key={key(r.props)}
                onClick={() => onChoose({ props: r.props, uses: r.uses })}
                style={{ textAlign: "left", padding: "8px 10px", borderRadius: 6, cursor: "pointer", background: c.card, color: c.text, border: `1px solid ${on ? c.accent : c.border}`, boxShadow: on ? `0 0 0 1px ${c.accent}` : "none" }}
              >
                <span style={{ ...mono, display: "block" }}>
                  {Object.entries(r.props)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(" · ")}
                </span>
                <span style={{ color: c.muted, fontSize: 12 }}>
                  {plural(r.uses, "use")} · {r.storyIds.length ? <span style={{ color: c.ok }}>has a story</span> : <span style={{ color: c.gap }}>no story</span>}
                  {on ? <span style={{ color: c.accent, fontWeight: 600 }}> · chosen</span> : null}
                </span>
              </button>
            );
          })}
        </div>
        <p style={{ color: c.muted, fontSize: 12 }}>Only option values are counted; labels, links and other text products pass aren't in the usage file.</p>
      </section>
      <section style={{ display: "grid", gap: 12, alignContent: "start" }}>
        <CopyBlock title="Prompt for a coding agent" hint="Fits any stories file: the agent follows its helpers and naming." text={prompt} testId="scout-prompt" />
        <CopyBlock title="Story code" hint="Plain CSF; fits a file whose default export renders from args." text={code} testId="scout-code" dark />
      </section>
    </div>
  );
}

function CopyBlock({ title, hint, text, testId, dark }: { title: string; hint: string; text: string; testId: string; dark?: boolean }) {
  const c = palette(useTheme());
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
        <strong>{title}</strong>
        <span style={{ color: c.muted, fontSize: 12 }}>{hint}</span>
        <LinkButton onClick={() => void copy()} style={{ marginLeft: "auto" }}>
          {copied ? "Copied" : "Copy"}
        </LinkButton>
      </div>
      <pre data-testid={testId} style={{ ...mono, margin: 0, padding: 12, borderRadius: 6, whiteSpace: "pre-wrap", fontSize: 12, background: dark ? "#1f2329" : c.subtle, color: dark ? "#e6e8eb" : c.text, border: `1px solid ${c.border}` }}>
        {text}
      </pre>
    </div>
  );
}

function Freshness({ file }: { file: UsageFile }) {
  const c = palette(useTheme());
  let host = file.source;
  try {
    host = new URL(file.source).host;
  } catch {
    // Not a URL: show it as written.
  }
  return (
    <p style={{ color: c.muted, fontSize: 12, marginTop: 16 }} data-testid="scout-freshness">
      From scout-usage.json, built {new Date(file.builtAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })} from {host}. It's as fresh as the last export.
    </p>
  );
}

function Note({ title, children }: { title?: string; children: ReactNode }) {
  const c = palette(useTheme());
  return (
    <div style={{ color: c.muted, maxWidth: 640 }} data-testid="scout-note">
      {title ? <p style={{ color: c.text, fontWeight: 600, margin: "0 0 4px" }}>{title}</p> : null}
      <div>{children}</div>
    </div>
  );
}

function H({ children }: { children: ReactNode }) {
  const c = palette(useTheme());
  return <h3 style={{ fontSize: 12, fontWeight: 600, color: c.muted, margin: "0 0 6px" }}>{children}</h3>;
}

function Tab({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  const c = palette(useTheme());
  return (
    <button type="button" onClick={onClick} aria-pressed={on} style={{ background: "none", border: "none", borderBottom: `2px solid ${on ? c.accent : "transparent"}`, color: on ? c.accent : c.text, padding: "6px 8px", cursor: "pointer", fontWeight: on ? 600 : 400, fontSize: 13 }}>
      {children}
    </button>
  );
}

function Count({ tone, children }: { tone: "gap"; children: ReactNode }) {
  return (
    <span style={{ marginLeft: 6 }}>
      <Badge tone={tone}>{children}</Badge>
    </span>
  );
}

export function Badge({ tone, children }: { tone: "ok" | "gap" | "bad"; children: ReactNode }) {
  const c = palette(useTheme());
  const fg = tone === "ok" ? c.ok : tone === "gap" ? c.gap : c.bad;
  const bg = tone === "ok" ? c.okBg : tone === "gap" ? c.gapBg : c.badBg;
  return <span style={{ display: "inline-block", padding: "0 8px", borderRadius: 10, fontSize: 11, fontWeight: 600, lineHeight: "18px", color: fg, background: bg, border: `1px solid ${fg}` }}>{children}</span>;
}

function LinkButton({ onClick, children, style }: { onClick: () => void; children: ReactNode; style?: CSSProperties }) {
  const c = palette(useTheme());
  return (
    <button type="button" onClick={onClick} style={{ background: "none", border: "none", padding: 0, color: c.accent, cursor: "pointer", fontWeight: 600, fontSize: 12, ...style }}>
      {children}
    </button>
  );
}

/** The panel's tab title: "Scout", with a badge when the open story's component is deprecated. */
export function Title() {
  const { file, current } = useStore();
  const entry = file.state === "ready" && current ? findEntry(file.file, current) : null;
  const deprecation = entry ? deprecationText(entry) : null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }} data-testid="scout-tab-title">
      Scout
      {deprecation ? <Badge tone="bad">{deprecation.label}</Badge> : null}
    </span>
  );
}
