import { describe, expect, it } from "vitest";
import type { RepoTokens } from "@scoutui/web-shared";
import { componentTokens, fixPrompts, GLOBAL_STYLES, mergeTokens, ownerHref, ownersOfUse, problemsOf, suggestionOrder } from "@/lib/tokens-model";

type Section = NonNullable<RepoTokens["tokens"]>;

const pieSection = (overrides: Partial<Section> = {}): Section => ({
  sets: [
    {
      name: "PIE", adapter: "pie", version: "7.16.0", tiers: "known", tokenCount: 706,
      tokens: [
        { name: "--dt-font-size-12", value: "12", tier: "primitive", systemTier: "global" },
        { name: "--dt-font-caption-size", value: "var(--dt-font-size-12)", aliasOf: "--dt-font-size-12", tier: "semantic", systemTier: "alias", resolved: "12" },
      ],
    },
  ],
  components: [{ key: "c0", name: "CustomTag", file: "src/CustomTag.vue", componentId: "id-tag" }],
  uses: [
    { token: "--dt-font-size-12", kind: "var", set: "PIE", count: 3, files: 2, components: [{ key: "c0", count: 2 }] },
    { token: "--local-gap", kind: "var", count: 4, files: 1 },
  ],
  raw: [{ type: "dimension", value: "12px", count: 1, places: [{ file: "src/CustomTag.vue", lines: [9], components: ["c0"] }], sources: ["component style"], match: { kind: "exact", token: "--dt-font-caption-size", distance: 0 } }],
  flags: [{ kind: "global-direct", token: "--dt-font-size-12", count: 3, files: 2, suggest: ["--dt-font-caption-size"], places: [{ file: "src/CustomTag.vue", lines: [4, 7], components: ["c0"] }, { file: "src/global.css", lines: [2] }] }],
  filesRead: 10,
  ...overrides,
});

const repo = (repoId: string, tokens: Section | null): RepoTokens => ({ repoId, scanId: `scan-${repoId}`, committedAt: "2026-12-12T00:00:00.000Z", tokens });

describe("tokens model", () => {
  it("merges a shared set across repos, and keeps each repo's own variables as its own set", () => {
    const own: Section = { ...pieSection(), sets: [{ name: "Repository variables", adapter: "css-vars", tiers: "none", tokenCount: 3, tokens: [] }] };
    const sets = mergeTokens([repo("a", pieSection()), repo("b", pieSection()), repo("c", own), repo("d", own), repo("e", null)]);
    expect(sets.map((s) => [s.id, s.repos])).toEqual([
      ["PIE", ["a", "b"]],
      ["c (own variables)", ["c"]],
      ["d (own variables)", ["d"]],
    ]);
    const pie = sets[0];
    expect(pie?.uses.get("--dt-font-size-12")?.count).toBe(6);
    expect(pie?.localUses).toBe(8);
    expect(pie?.flags.get("global-direct|--dt-font-size-12")?.places).toHaveLength(4);
  });

  it("names the component each use belongs to, and counts the rest as global styles", () => {
    const [pie] = mergeTokens([repo("a", pieSection())]);
    const owners = ownersOfUse(pie?.uses.get("--dt-font-size-12"));
    expect(owners.map((o) => [o.name, o.count])).toEqual([["CustomTag", 2], [GLOBAL_STYLES, 1]]);
    const tag = owners[0]?.owner;
    expect(tag && ownerHref(tag)).toBe("/repos/a/components/id-tag?tab=tokens");
  });

  it("gathers one component's token uses, flags and hard-coded values for its Tokens tab", () => {
    const data = componentTokens([repo("a", pieSection())], "a", "id-tag");
    expect(data?.uses.map((u) => [u.token, u.count, u.flag?.kind])).toEqual([["--dt-font-size-12", 2, "global-direct"]]);
    expect(data?.raw.map((r) => r.value)).toEqual(["12px"]);
    expect(componentTokens([repo("a", pieSection())], "a", "someone-else")?.uses).toEqual([]);
  });

  it("suggests an alias the repos already use first, then the plainest name", () => {
    const names = ["--dt-font-caption-strong-size", "--dt-font-caption-link-size", "--dt-font-caption-size"];
    expect(suggestionOrder(names, () => 0)[0]).toBe("--dt-font-caption-size");
    expect(suggestionOrder(names, (n) => (n === "--dt-font-caption-strong-size" ? 6 : 0))[0]).toBe("--dt-font-caption-strong-size");
  });
});

describe("fix prompts", () => {
  it("includes a close hard-coded match last, and tells the agent to check it rather than swap blindly", () => {
    const section = pieSection({
      flags: [],
      raw: [
        { type: "dimension", value: "12px", count: 1, places: [{ file: "src/Card.css", lines: [7], components: ["c0"] }], sources: ["style file"], match: { kind: "close", token: "--dt-radius-rounded-b", distance: 2 } },
        { type: "dimension", value: "16px", count: 2, places: [{ file: "src/main.scss", lines: [21, 30] }], sources: ["style file"], match: { kind: "exact", token: "--dt-spacing-d", distance: 0 } },
      ],
    });
    const [set] = mergeTokens([{ ...repo("a", section), commit: "4dd53b3abc" }]);
    if (!set) throw new Error("no set");
    const problems = problemsOf(set);
    expect(problems.map((p) => [p.kind, p.severity, p.value])).toEqual([["hard-coded", 3, "16px"], ["close", 5, "12px"]]);
    const [prompt] = fixPrompts(problems, { setName: set.name, version: "7.16.0", commits: new Map([["a", "4dd53b3abc"]]) });
    expect(prompt?.text).toContain("Replace the hard-coded 16px with var(--dt-spacing-d):");
    expect(prompt?.text).toContain("Replace the hard-coded 12px with var(--dt-radius-rounded-b) (close, not equal; check the result looks right before keeping it):");
    expect(prompt?.text).toContain("from the scan of commit 4dd53b3");
  });
});

describe("problems list every issue", () => {
  it("includes a hard-coded value no token has, last, and keeps it out of fix prompts", () => {
    const section = pieSection({
      raw: [{ type: "dimension", value: "100px", count: 2, places: [{ file: "src/divider.scss", lines: [3] }], sources: ["style file"], match: { kind: "none" } }],
    });
    const [set] = mergeTokens([repo("a", section)]);
    if (!set) throw new Error("no set");
    const problems = problemsOf(set);
    expect(problems.map((p) => [p.kind, p.severity])).toEqual([["direct", 4], ["no-token", 6]]);
    expect(problems.at(-1)?.action).toBe("2 hard-coded 100px: no token has this value; add one or use the nearest");
    const [prompt] = fixPrompts(problems, { setName: "PIE", commits: new Map() });
    expect(prompt?.text).not.toContain("100px");
    expect(fixPrompts(problems.filter((p) => p.kind === "no-token"), { setName: "PIE", commits: new Map() })).toEqual([]);
  });
});
