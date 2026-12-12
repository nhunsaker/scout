/**
 * The usage file `scout export --usage` writes (`scout-usage/1`). Kept as its own copy of the dashboard's type so the
 * add-on depends on nothing in Scout; a file of another major format is refused, not guessed at.
 */
export type UsageValue = { value: string; count: number; isDefault?: true };

export type UsageProp = { name: string; set: number; defaulted: number; default?: string; values: UsageValue[]; dynamic: number };

export type UsageDeprecation = { kind: "retired"; reason: string } | { kind: "superseded"; by: string } | { kind: "deprecated" };

export type UsageEntry = {
  package: string;
  tag: string;
  names: string[];
  uses: number;
  repos: number;
  repoNames?: string[];
  versions: { version: string; repos: number; repoNames?: string[] }[];
  newestVersion: string | null;
  reposBehind: number;
  deprecation: UsageDeprecation | null;
  props: UsageProp[];
  unusedProps: string[];
  combinations: { props: Record<string, string>; count: number }[];
  trend: { month: string; uses: number }[];
};

export type UsageFile = {
  format: string;
  builtAt: string;
  source: string;
  packages: string;
  repoNames: boolean;
  components: UsageEntry[];
};

/** The story facts the preview sends the panel: one per story, from Storybook's story store. */
export type StoryFacts = {
  id: string;
  name: string;
  title: string;
  /** The story's `component` when it is a string, such as a custom element tag. */
  component: string | null;
  args: Record<string, unknown>;
  /** Each arg's declared options, from `argTypes`, when the story declares them. */
  options: Record<string, string[]>;
  fileName: string | null;
};

/** Whether `value` is a usage file this add-on reads. */
export function isUsageFile(value: unknown): value is UsageFile {
  const v = value as Partial<UsageFile> | null;
  return typeof v === "object" && v !== null && typeof v.format === "string" && v.format.startsWith("scout-usage/1") && Array.isArray(v.components);
}
