import { describe, expect, it } from "vitest";
import type { ComponentDetailHead, GovernanceRecord, PackageComponentRow, PropUsage } from "../src/dto.js";
import { buildUsageFile, isOptionValue, monthlyTrend, packageGlobMatcher, tagOf, type UsageExportInput, type UsageExportRepoInput } from "../src/usage-export.js";

function prop(name: string, over: Partial<PropUsage> = {}): PropUsage {
  return { name, written: [], references: [], dynamicCount: 0, omittedCount: 0, truncatedWrittenCount: 0, status: null, declared: null, ...over };
}

function repo(repoId: string, calls: number, props: PropUsage[], over: Partial<UsageExportRepoInput> = {}): UsageExportRepoInput {
  const head = { props, events: [], hasDeclaredApi: false, summary: { footprint: { callCount: calls } } } as unknown as Pick<ComponentDetailHead, "props" | "events" | "hasDeclaredApi" | "summary">;
  return { repoId, head, uses: [], history: [], ...over };
}

function row(displayName: string, kind: string, over: Partial<PackageComponentRow> = {}): PackageComponentRow {
  return { componentId: `${kind}:${displayName}`, displayName, kind, disambiguator: null, totalOccurrences: 0, consumerCount: 0, deprecated: false, usage: "direct", ...over };
}

function input(over: Partial<UsageExportInput> = {}): UsageExportInput {
  return {
    packages: [
      {
        packageName: "@ds/button",
        cells: [
          { repoId: "shop/web", version: "1.2.0", occurrenceCount: 3, committedAt: "2026-06-01" },
          { repoId: "shop/app", version: "1.3.0", occurrenceCount: 2, committedAt: "2026-06-01" },
          { repoId: "help/site", version: "1.3.0", occurrenceCount: 1, committedAt: "2026-06-01" },
        ],
        components: [
          {
            row: row("DsButton", "react-component"),
            repos: [
              repo("shop/web", 3, [
                prop("variant", { written: [{ value: "primary", count: 2 }, { value: "ghost", count: 1 }] }),
                prop("label", { written: [{ value: "Buy now", count: 2 }, { value: "go", count: 1 }] }),
                prop("onClick", { dynamicCount: 3 }),
              ], {
                uses: [
                  [{ kind: "literal", name: "variant", value: "primary" }, { kind: "literal", name: "label", value: "Buy now" }],
                  [{ kind: "literal", name: "variant", value: "primary" }],
                  [{ kind: "literal", name: "variant", value: "ghost" }],
                ],
                history: [{ t: "2026-04-03T00:00:00Z", value: 2 }, { t: "2026-06-01T00:00:00Z", value: 3 }],
              }),
              repo("shop/app", 2, [prop("variant", { written: [{ value: "Shop with us today!", count: 1 }], omittedCount: 1, defaultCount: 1, declared: { type: null, required: null, default: "primary", hasDefault: true } })], {
                history: [{ t: "2026-05-10T00:00:00Z", value: 2 }],
              }),
            ],
          },
          { row: row("ds-button", "custom-element"), repos: [repo("help/site", 1, [prop("variant", { written: [{ value: "ghost", count: 1 }] })])] },
        ],
      },
    ],
    governance: [],
    packageGlob: "@ds/*",
    source: "https://scout.example",
    builtAt: "2026-12-12T00:00:00.000Z",
    includeRepos: false,
    ...over,
  };
}

describe("buildUsageFile", () => {
  it("merges the React wrapper and the custom element into one entry, summing uses and counting each repo once", () => {
    const file = buildUsageFile(input());
    expect(file.format).toBe("scout-usage/1");
    expect(file.components).toHaveLength(1);
    const [button] = file.components;
    expect(button).toMatchObject({ package: "@ds/button", tag: "ds-button", names: ["DsButton", "ds-button"], uses: 6, repos: 3 });
  });

  it("lists versions newest first with how many repos are behind", () => {
    const [button] = buildUsageFile(input()).components;
    expect(button?.versions).toEqual([{ version: "1.3.0", repos: 2 }, { version: "1.2.0", repos: 1 }]);
    expect(button?.newestVersion).toBe("1.3.0");
    expect(button?.reposBehind).toBe(1);
  });

  it("publishes no repo names by default, and adds them with includeRepos", () => {
    const plain = JSON.stringify(buildUsageFile(input()));
    for (const name of ["shop/web", "shop/app", "help/site"]) expect(plain).not.toContain(name);
    const [button] = buildUsageFile(input({ includeRepos: true })).components;
    expect(button?.repoNames).toEqual(["help/site", "shop/app", "shop/web"]);
    expect(button?.versions[0]?.repoNames).toEqual(["help/site", "shop/app"]);
  });

  it("folds free text into other and keeps option values, with the default counted on its value", () => {
    const [button] = buildUsageFile(input()).components;
    const variant = button?.props.find((p) => p.name === "variant");
    expect(variant?.values).toEqual([{ value: "primary", count: 3, isDefault: true }, { value: "ghost", count: 2 }, { value: "other", count: 1 }]);
    expect(variant?.default).toBe("primary");
    const label = button?.props.find((p) => p.name === "label");
    expect(label?.values).toEqual([{ value: "other", count: 3 }]);
    expect(JSON.stringify(button)).not.toContain("Buy now");
    expect(JSON.stringify(button)).not.toContain("Shop with us");
  });

  it("counts a prop as set only on uses that pass it, and a defaulted prop no use passes as not set", () => {
    const base = input();
    const shopApp = base.packages[0]?.components[0]?.repos[1];
    if (!shopApp) throw new Error("fixture");
    shopApp.head.props.push(prop("disabled", { status: "unused", verdict: "unused", omittedCount: 0, defaultCount: 2, declared: { type: null, required: null, default: "false", hasDefault: true } }));
    const [button] = buildUsageFile(base).components;
    expect(button?.props.find((p) => p.name === "variant")?.set).toBe(5);
    expect(button?.props.find((p) => p.name === "disabled")).toMatchObject({ set: 0, defaulted: 2, values: [{ value: "false", count: 2, isDefault: true }] });
    expect(button?.props.map((p) => p.name)).toEqual(["variant", "label", "disabled"]);
  });

  it("leaves events and attributes out of props", () => {
    const [button] = buildUsageFile(input()).components;
    expect(button?.props.map((p) => p.name)).not.toContain("onClick");
  });

  it("counts the most common option combinations, without free-text props", () => {
    const [button] = buildUsageFile(input()).components;
    expect(button?.combinations).toEqual([{ props: { variant: "primary" }, count: 2 }, { props: { variant: "ghost" }, count: 1 }]);
  });

  it("names a retired component's reason, and a superseded one's successor", () => {
    const retired: GovernanceRecord = { id: "r", grain: "component", targetPackage: "@ds/button", targetExport: "ds-button", disposition: { kind: "retired", reason: "Use a native button" }, createdAt: "t", updatedAt: "t" };
    expect(buildUsageFile(input({ governance: [retired] })).components[0]?.deprecation).toEqual({ kind: "retired", reason: "Use a native button" });
    const superseded: GovernanceRecord = { ...retired, grain: "package", targetExport: null, disposition: { kind: "superseded", by: { packageName: "@ds/action" } } };
    expect(buildUsageFile(input({ governance: [superseded] })).components[0]?.deprecation).toEqual({ kind: "superseded", by: "@ds/action" });
    expect(buildUsageFile(input()).components[0]?.deprecation).toBeNull();
  });

  it("marks a component deprecated in its package even without a governance record", () => {
    const base = input();
    const pkg = base.packages[0];
    if (!pkg?.components[1]) throw new Error("fixture");
    pkg.components[1].row = { ...pkg.components[1].row, deprecated: true };
    expect(buildUsageFile(base).components[0]?.deprecation).toEqual({ kind: "deprecated" });
  });
});

describe("monthlyTrend", () => {
  it("carries each repo forward from its last scan, month by month", () => {
    expect(monthlyTrend([
      [{ t: "2026-04-03T00:00:00Z", value: 2 }, { t: "2026-06-01T00:00:00Z", value: 3 }],
      [{ t: "2026-05-10T00:00:00Z", value: 2 }],
    ])).toEqual([{ month: "2026-04", uses: 2 }, { month: "2026-05", uses: 4 }, { month: "2026-06", uses: 5 }]);
  });

  it("keeps the last twelve months, across a year end", () => {
    const trend = monthlyTrend([[{ t: "2025-01-15T00:00:00Z", value: 1 }, { t: "2026-03-15T00:00:00Z", value: 4 }]]);
    expect(trend).toHaveLength(12);
    expect(trend[0]).toEqual({ month: "2025-04", uses: 1 });
    expect(trend[11]).toEqual({ month: "2026-03", uses: 4 });
  });
});

describe("helpers", () => {
  it("turns a wrapper name into its tag", () => {
    expect(tagOf({ displayName: "PieButton", kind: "react-component" })).toBe("pie-button");
    expect(tagOf({ displayName: "PieTextInput", kind: "react-component" })).toBe("pie-text-input");
    expect(tagOf({ displayName: "pie-button", kind: "custom-element" })).toBe("pie-button");
  });

  it("matches package globs literally apart from *", () => {
    const m = packageGlobMatcher("@justeattakeaway/pie-*");
    expect(m("@justeattakeaway/pie-button")).toBe(true);
    expect(m("@justeattakeaway/pie-webc")).toBe(true);
    expect(m("@justeattakeaway/piexbutton")).toBe(false);
    expect(m("@other/pie-button")).toBe(false);
  });

  it("publishes only option-like values for props that aren't free text", () => {
    expect(isOptionValue("variant", "primary-alternative")).toBe(true);
    expect(isOptionValue("isFullWidth", "true")).toBe(true);
    expect(isOptionValue("size", "12")).toBe(true);
    expect(isOptionValue("variant", "Buy now")).toBe(false);
    expect(isOptionValue("href", "home")).toBe(false);
    expect(isOptionValue("name", "cheese")).toBe(false);
    expect(isOptionValue("aria-label", "close")).toBe(false);
    expect(isOptionValue("variant", "https://example.com")).toBe(false);
  });
});
