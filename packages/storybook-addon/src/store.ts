/** The manager's state, shared by the panel and its tab title: the usage file, every story, and the open story. */
import { DEFAULT_FILE } from "./constants.js";
import { isUsageFile, type StoryFacts, type UsageFile } from "./usage.js";

export type FileState = { state: "loading" } | { state: "ready"; file: UsageFile } | { state: "missing"; path: string } | { state: "invalid"; path: string; reason: string };

type State = { file: FileState; stories: StoryFacts[] | null; current: StoryFacts | null };

let state: State = { file: { state: "loading" }, stories: null, current: null };
const listeners = new Set<() => void>();

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const store = {
  get: (): State => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setStories: (stories: StoryFacts[]) => set({ stories }),
  setCurrent: (current: StoryFacts) => set({ current }),
};

let loading: Promise<void> | null = null;

/** Loads the usage file from the Storybook's static files, once. */
export function loadUsageFile(path = window.__SCOUTUI_ADDON__?.file ?? DEFAULT_FILE, fetchImpl: typeof fetch = fetch): Promise<void> {
  loading ??= (async () => {
    try {
      const res = await fetchImpl(path, { cache: "no-store" });
      if (res.status === 404) return set({ file: { state: "missing", path } });
      if (!res.ok) return set({ file: { state: "invalid", path, reason: `HTTP ${res.status}` } });
      const body: unknown = await res.json().catch(() => null);
      if (!isUsageFile(body)) return set({ file: { state: res.headers.get("content-type")?.includes("html") ? "missing" : "invalid", path, reason: "not a scout-usage/1 file" } as FileState });
      set({ file: { state: "ready", file: body } });
    } catch (error) {
      set({ file: { state: "invalid", path, reason: error instanceof Error ? error.message : String(error) } });
    }
  })();
  return loading;
}
