/**
 * The panel's logic, kept pure so it is tested without Storybook: which usage entry a story belongs to, which prop
 * values products pass that no story shows, and the story to add for a real combination (a prompt and plain code).
 */
import type { StoryFacts, UsageEntry, UsageFile } from "./usage.js";

const OTHER = "other";

const kebab = (s: string) =>
  s
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();

/**
 * The usage entry for a story: by its `component` tag or name first, then by its title's last part (`Components/Text
 * Input` → `text-input`, matching `pie-text-input` when exactly one entry ends that way). Null when nothing matches.
 */
export function findEntry(file: UsageFile, story: Pick<StoryFacts, "component" | "title">): UsageEntry | null {
  if (story.component) {
    const byComponent = file.components.find((c) => c.tag === story.component || c.names.includes(story.component as string));
    if (byComponent) return byComponent;
  }
  const last = story.title.split("/").pop();
  if (!last) return null;
  const seg = kebab(last);
  const exact = file.components.filter((c) => c.tag === seg);
  if (exact.length === 1) return exact[0] ?? null;
  const suffixed = file.components.filter((c) => c.tag.endsWith(`-${seg}`));
  return suffixed.length === 1 ? (suffixed[0] ?? null) : null;
}

/** The stories that belong to `entry`: by component, else by the title the open story shares. */
export function storiesOf(entry: UsageEntry, stories: StoryFacts[], file: UsageFile): StoryFacts[] {
  return stories.filter((s) => findEntry(file, s) === entry);
}

/** Whether a story's arg reads as `value`, a usage value written as text. */
function argShows(arg: unknown, value: string): boolean {
  if (arg === undefined || arg === null) return false;
  if (typeof arg === "object") return false;
  return String(arg) === value;
}

/** Whether `story` shows `prop` = `value`: it sets it, or it's the default and the story leaves the prop unset. */
export function storyShows(story: Pick<StoryFacts, "args">, prop: string, value: string, isDefault: boolean): boolean {
  const arg = story.args[prop];
  return argShows(arg, value) || (isDefault && arg === undefined);
}

export type CoverageRow = { prop: string; value: string; uses: number; isDefault: boolean; storyIds: string[] };

/** The declared options for each prop across the stories, merged. */
export function declaredOptions(stories: StoryFacts[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const s of stories) {
    for (const [prop, opts] of Object.entries(s.options)) {
      const set = out[prop] ?? new Set<string>();
      for (const o of opts) set.add(o);
      out[prop] = set;
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]));
}

/**
 * Each value products pass, with the stories that show it, most used first within each prop, props in the usage
 * file's order. `other` (free text) is left out, and so is a value that isn't one of the prop's declared options when
 * the stories declare some: products passing app data, such as a form field's name, isn't a gap.
 */
export function propCoverage(entry: UsageEntry, stories: StoryFacts[]): CoverageRow[] {
  const options = declaredOptions(stories);
  const rows: CoverageRow[] = [];
  for (const p of entry.props) {
    const allowed = options[p.name];
    for (const v of p.values) {
      if (v.value === OTHER) continue;
      const isBool = v.value === "true" || v.value === "false";
      if (allowed?.length && !isBool && !allowed.includes(v.value)) continue;
      const isDefault = v.isDefault === true;
      rows.push({ prop: p.name, value: v.value, uses: v.count, isDefault, storyIds: stories.filter((s) => storyShows(s, p.name, v.value, isDefault)).map((s) => s.id) });
    }
  }
  return rows;
}

export type CombinationRow = { props: Record<string, string>; uses: number; storyIds: string[] };

/** The most common real combinations, with the stories that show every value in one. */
export function combinationCoverage(entry: UsageEntry, stories: StoryFacts[]): CombinationRow[] {
  const defaults = new Map(entry.props.flatMap((p) => (p.default !== undefined ? [[p.name, p.default] as const] : [])));
  return entry.combinations.map((c) => ({
    props: c.props,
    uses: c.count,
    storyIds: stories.filter((s) => Object.entries(c.props).every(([prop, value]) => storyShows(s, prop, value, defaults.get(prop) === value))).map((s) => s.id),
  }));
}

const pascal = (s: string) =>
  s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");

/** A story export name for a combination: `{ size: "xsmall", variant: "secondary" }` → `XsmallSecondary`. */
export function storyName(props: Record<string, string>): string {
  const parts = Object.entries(props).map(([prop, value]) => {
    if (value === "true") return pascal(prop.replace(/^(is|has|show)(?=[A-Z])/, ""));
    if (value === "false") return `No${pascal(prop.replace(/^(is|has|show)(?=[A-Z])/, ""))}`;
    if (/^-?\d/.test(value)) return `${pascal(prop)}${value.replace(/[^0-9]/g, "")}`;
    return pascal(value);
  });
  const name = parts.join("") || "RealUsage";
  return /^\d/.test(name) ? `Story${name}` : name;
}

/** A usage value as a JavaScript literal: booleans and numbers bare, the rest quoted. */
export function literal(value: string): string {
  return value === "true" || value === "false" || /^-?\d+(\.\d+)?$/.test(value) ? value : JSON.stringify(value);
}

const builtOn = (builtAt: string) => builtAt.slice(0, 10);

/** Plain CSF story code for a combination; fits a stories file whose default export renders from args. */
export function storyCode(props: Record<string, string>, uses: number, builtAt: string): string {
  const args = Object.entries(props)
    .map(([k, v]) => `    ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${literal(v)},`)
    .join("\n");
  return [`// From real usage: ${uses} ${uses === 1 ? "use" : "uses"} in products (Scout usage built ${builtOn(builtAt)}).`, `export const ${storyName(props)} = {`, "  args: {", args, "  },", "};", ""].join("\n");
}

/** A prompt for a coding agent to add the story in the file's own style. */
export function storyPrompt(opts: { entry: UsageEntry; props: Record<string, string>; uses: number; fileName: string | null; builtAt: string }): string {
  const where = opts.fileName ? `\`${opts.fileName.replace(/^\.\//, "")}\`` : `the stories file for \`${opts.entry.tag}\``;
  const args = Object.entries(opts.props)
    .map(([k, v]) => `- ${k}: ${literal(v)}`)
    .join("\n");
  return [
    `Add one story to ${where} for the \`${opts.entry.tag}\` component.`,
    "",
    "Follow the file's existing pattern exactly: reuse its template or story helper (for example a createStory call), its naming and its way of writing args. Don't change other stories.",
    "",
    `Name it ${storyName(opts.props)}, and set only these args, leaving the rest at the file's defaults:`,
    args,
    "",
    `Why: products pass this combination ${opts.uses} ${opts.uses === 1 ? "time" : "times"}, and no story shows it yet (Scout usage built ${builtOn(opts.builtAt)}).`,
    "",
    "Then build Storybook or run its tests to check the story renders.",
  ].join("\n");
}

/** The combination to offer for a coverage gap: the most used real one holding the value, else the value alone. */
export function combinationFor(entry: UsageEntry, row: Pick<CoverageRow, "prop" | "value" | "uses">): { props: Record<string, string>; uses: number } {
  const holding = entry.combinations.filter((c) => c.props[row.prop] === row.value).sort((a, b) => b.count - a.count)[0];
  return holding ? { props: holding.props, uses: holding.count } : { props: { [row.prop]: row.value }, uses: row.uses };
}

/** The deprecation as one line, or null. */
export function deprecationText(entry: UsageEntry): { label: string; note: string } | null {
  const d = entry.deprecation;
  if (!d) return null;
  if (d.kind === "retired") return { label: "Retired", note: d.reason };
  if (d.kind === "superseded") return { label: "Superseded", note: `Use ${d.by} instead.` };
  return { label: "Deprecated", note: "Marked deprecated in its package." };
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
