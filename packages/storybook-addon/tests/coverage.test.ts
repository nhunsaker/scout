import { describe, expect, it } from "vitest";
import { combinationCoverage, combinationFor, deprecationText, findEntry, propCoverage, storiesOf, storyCode, storyName, storyPrompt } from "../src/coverage.js";
import { isUsageFile, type StoryFacts, type UsageEntry, type UsageFile } from "../src/usage.js";

const button: UsageEntry = {
  package: "@ds/button",
  tag: "ds-button",
  names: ["DsButton", "ds-button"],
  uses: 40,
  repos: 3,
  versions: [{ version: "2.0.0", repos: 2 }, { version: "1.9.0", repos: 1 }],
  newestVersion: "2.0.0",
  reposBehind: 1,
  deprecation: null,
  props: [
    { name: "size", set: 12, defaulted: 28, default: "medium", values: [{ value: "medium", count: 28, isDefault: true }, { value: "xsmall", count: 10 }, { value: "large", count: 2 }], dynamic: 0 },
    { name: "isFullWidth", set: 3, defaulted: 0, values: [{ value: "true", count: 3 }], dynamic: 0 },
    { name: "name", set: 5, defaulted: 0, values: [{ value: "cheese", count: 5 }, { value: "other", count: 4 }], dynamic: 0 },
  ],
  unusedProps: ["isLoading"],
  combinations: [{ props: { size: "xsmall" }, count: 8 }, { props: { isFullWidth: "true", size: "large" }, count: 2 }],
  trend: [],
};
const textInput: UsageEntry = { ...button, package: "@ds/text-input", tag: "ds-text-input", names: ["DsTextInput", "ds-text-input"], deprecation: { kind: "retired", reason: "Use a native input" }, props: [], combinations: [] };
const file: UsageFile = { format: "scout-usage/1", builtAt: "2026-12-12T22:40:00.000Z", source: "https://scout.example", packages: "@ds/*", repoNames: false, components: [button, textInput] };

const story = (id: string, args: Record<string, unknown>, over: Partial<StoryFacts> = {}): StoryFacts => ({
  id,
  name: id,
  title: "Components/Button",
  component: "ds-button",
  args,
  options: { size: ["xsmall", "small", "medium", "large"] },
  fileName: "./stories/button.stories.ts",
  ...over,
});

describe("findEntry", () => {
  it("matches a story by its component tag, or the wrapper's name", () => {
    expect(findEntry(file, { component: "ds-button", title: "Anything" })).toBe(button);
    expect(findEntry(file, { component: "DsButton", title: "Anything" })).toBe(button);
  });

  it("falls back to the title when the story names no component", () => {
    expect(findEntry(file, { component: null, title: "Components/Text Input" })).toBe(textInput);
    expect(findEntry(file, { component: null, title: "Components/Button" })).toBe(button);
    expect(findEntry(file, { component: null, title: "Docs/Colour swatch" })).toBeNull();
  });

  it("finds nothing for a component no product uses", () => {
    expect(findEntry(file, { component: "ds-popover", title: "Components/Popover" })).toBeNull();
  });
});

describe("propCoverage", () => {
  const stories = [story("primary", { size: "medium" }), story("large", { size: "large" }), story("bare", {})];

  it("marks each value products pass as shown by a story or not", () => {
    const rows = propCoverage(button, stories);
    const row = (prop: string, value: string) => rows.find((r) => r.prop === prop && r.value === value);
    expect(row("size", "xsmall")?.storyIds).toEqual([]);
    expect(row("size", "large")?.storyIds).toEqual(["large"]);
    expect(row("isFullWidth", "true")?.storyIds).toEqual([]);
  });

  it("counts a story that leaves a prop unset as showing its default", () => {
    expect(propCoverage(button, stories).find((r) => r.value === "medium")?.storyIds).toEqual(["primary", "bare"]);
  });

  it("leaves out free text, and values outside the declared options", () => {
    const values = propCoverage(button, [story("a", {}, { options: { size: ["xsmall", "medium", "large"], name: ["email", "password"] } })]).map((r) => `${r.prop}=${r.value}`);
    expect(values).not.toContain("name=other");
    expect(values).not.toContain("name=cheese");
    expect(values).toContain("isFullWidth=true");
  });

  it("matches booleans and numbers written as text", () => {
    expect(propCoverage(button, [story("wide", { isFullWidth: true })]).find((r) => r.prop === "isFullWidth")?.storyIds).toEqual(["wide"]);
  });
});

describe("combinations", () => {
  it("finds the stories that show every value of a combination", () => {
    const rows = combinationCoverage(button, [story("wide-large", { size: "large", isFullWidth: true }), story("large", { size: "large" })]);
    expect(rows.map((r) => r.storyIds)).toEqual([[], ["wide-large"]]);
  });

  it("offers the most used real combination holding a gap's value, else the value alone", () => {
    expect(combinationFor(button, { prop: "size", value: "xsmall", uses: 10 })).toEqual({ props: { size: "xsmall" }, uses: 8 });
    expect(combinationFor(button, { prop: "isFullWidth", value: "true", uses: 3 })).toEqual({ props: { isFullWidth: "true", size: "large" }, uses: 2 });
    expect(combinationFor(button, { prop: "size", value: "medium", uses: 28 })).toEqual({ props: { size: "medium" }, uses: 28 });
  });
});

describe("the story to add", () => {
  it("names it from its values", () => {
    expect(storyName({ size: "small-productive", variant: "secondary" })).toBe("SmallProductiveSecondary");
    expect(storyName({ isFullWidth: "true", size: "large" })).toBe("FullWidthLarge");
    expect(storyName({ columns: "3" })).toBe("Columns3");
  });

  it("writes plain story code with typed args", () => {
    expect(storyCode({ isFullWidth: "true", size: "large" }, 2, file.builtAt)).toBe(
      ["// From real usage: 2 uses in products (Scout usage built 2026-12-12).", "export const FullWidthLarge = {", "  args: {", "    isFullWidth: true,", '    size: "large",', "  },", "};", ""].join("\n"),
    );
  });

  it("writes a prompt that names the file, the args and why", () => {
    const prompt = storyPrompt({ entry: button, props: { size: "xsmall" }, uses: 8, fileName: "./stories/button.stories.ts", builtAt: file.builtAt });
    expect(prompt).toContain("Add one story to `stories/button.stories.ts` for the `ds-button` component.");
    expect(prompt).toContain('- size: "xsmall"');
    expect(prompt).toContain("Name it Xsmall");
    expect(prompt).toContain("products pass this combination 8 times, and no story shows it yet");
    expect(storyPrompt({ entry: button, props: { size: "xsmall" }, uses: 1, fileName: null, builtAt: file.builtAt })).toContain("the stories file for `ds-button`");
  });
});

describe("helpers", () => {
  it("describes a deprecation", () => {
    expect(deprecationText(textInput)).toEqual({ label: "Retired", note: "Use a native input" });
    expect(deprecationText({ ...button, deprecation: { kind: "superseded", by: "@ds/action" } })).toEqual({ label: "Superseded", note: "Use @ds/action instead." });
    expect(deprecationText(button)).toBeNull();
  });

  it("keeps an entry's own stories", () => {
    const own = storiesOf(button, [story("b", {}), story("t", {}, { component: "ds-text-input", title: "Components/Text Input" })], file);
    expect(own.map((s) => s.id)).toEqual(["b"]);
  });

  it("accepts only scout-usage/1 files", () => {
    expect(isUsageFile(file)).toBe(true);
    expect(isUsageFile({ ...file, format: "scout-usage/2" })).toBe(false);
    expect(isUsageFile({ format: "scout-usage/1" })).toBe(false);
    expect(isUsageFile("<html>")).toBe(false);
  });
});
