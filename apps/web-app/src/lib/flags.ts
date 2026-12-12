"use client";
/**
 * Preview flags: hide or show unfinished screens per browser, without a
 * deploy. A flag lives in local storage under `scout:flags` as a comma list;
 * visiting a page with `?flags=tokens` turns one on and `?flags=-tokens`
 * turns it off, so a link can switch a preview on for one person.
 *
 * Flags hide screens only. They are not access control: anyone signed in can
 * still reach the data behind a hidden screen.
 */
import { useEffect, useSyncExternalStore } from "react";

export const FLAGS = ["tokens"] as const;
export type Flag = (typeof FLAGS)[number];

const STORAGE_KEY = "scout:flags";
const EVENT = "scout:flags-changed";

function read(): Set<Flag> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? "";
    return new Set(raw.split(",").filter((f): f is Flag => (FLAGS as readonly string[]).includes(f)));
  } catch {
    return new Set();
  }
}

function write(flags: Set<Flag>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, [...flags].sort().join(","));
  } catch {
    // Storage can be blocked (private windows, site data off): the flag then lasts for this page only.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Applies `?flags=a,-b` from the address bar, once per page load. */
function applyUrlParam(): void {
  const param = new URLSearchParams(window.location.search).get("flags");
  if (!param) return;
  const flags = read();
  for (const item of param.split(",")) {
    const off = item.startsWith("-");
    const name = off ? item.slice(1) : item;
    if (!(FLAGS as readonly string[]).includes(name)) continue;
    if (off) flags.delete(name as Flag);
    else flags.add(name as Flag);
  }
  write(flags);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Whether a preview flag is on: `undefined` until the browser has been read
 * (on the server and in the first client render), so a gated screen can
 * render nothing instead of flashing.
 */
export function useFlag(flag: Flag): boolean | undefined {
  useEffect(applyUrlParam, []);
  const value = useSyncExternalStore(
    subscribe,
    () => (read().has(flag) ? "on" : "off"),
    () => "unknown",
  );
  return value === "unknown" ? undefined : value === "on";
}
