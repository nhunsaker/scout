// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useFlag } from "@/lib/flags";

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("preview flags", () => {
  it("is off unless local storage names the flag", () => {
    expect(renderHook(() => useFlag("tokens")).result.current).toBe(false);
    window.localStorage.setItem("scout:flags", "tokens");
    expect(renderHook(() => useFlag("tokens")).result.current).toBe(true);
  });

  it("turns a flag on with ?flags=tokens and off with ?flags=-tokens, and keeps the choice", () => {
    window.history.replaceState(null, "", "/tokens?flags=tokens");
    const on = renderHook(() => useFlag("tokens"));
    expect(on.result.current).toBe(true);
    expect(window.localStorage.getItem("scout:flags")).toBe("tokens");
    on.unmount();

    window.history.replaceState(null, "", "/tokens?flags=-tokens");
    const off = renderHook(() => useFlag("tokens"));
    act(() => {});
    expect(off.result.current).toBe(false);
    expect(window.localStorage.getItem("scout:flags")).toBe("");
  });

  it("ignores names that aren't flags", () => {
    window.history.replaceState(null, "", "/?flags=everything");
    expect(renderHook(() => useFlag("tokens")).result.current).toBe(false);
    expect(window.localStorage.getItem("scout:flags")).toBe("");
  });
});
