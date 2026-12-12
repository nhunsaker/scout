/**
 * The preview half: tells the panel which component the open story renders, and sends every story's component, args
 * and declared options once, so the panel can say which prop values no story shows.
 *
 * Every story's args come from the preview's story store (load all story files, then extract), as Storybook's own
 * test runner reads them. It isn't a documented add-on API; if it's missing or throws, the panel falls back to the
 * open story's args alone.
 */
import { addons } from "storybook/preview-api";
import { EVENT_CURRENT, EVENT_REQUEST_STORIES, EVENT_STORIES } from "./constants.js";
import type { StoryFacts } from "./usage.js";

type Extracted = Record<string, { id: string; name?: string; title: string; component?: unknown; args?: Record<string, unknown>; initialArgs?: Record<string, unknown>; argTypes?: Record<string, { options?: unknown }>; parameters?: { fileName?: unknown } }>;
type StoryStore = { cacheAllCSFFiles(): Promise<void>; extract(opts: { includeDocsOnly: boolean }): Extracted };
type PreviewGlobal = { storeInitializationPromise?: Promise<void>; storyStoreValue?: StoryStore };

const componentName = (c: unknown): string | null => (typeof c === "string" ? c : typeof c === "function" && c.name ? c.name : null);

function optionsOf(argTypes: Record<string, { options?: unknown }> | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [name, t] of Object.entries(argTypes ?? {})) {
    if (Array.isArray(t.options) && t.options.length) out[name] = t.options.map((o) => String(o));
  }
  return out;
}

/** Plain, serialisable args: functions and elements dropped. */
function plainArgs(args: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    if (v === null || ["string", "number", "boolean"].includes(typeof v)) out[k] = v;
  }
  return out;
}

let sent: StoryFacts[] | null = null;
let reading: Promise<StoryFacts[] | null> | null = null;

async function readStories(): Promise<StoryFacts[] | null> {
  const preview = (globalThis as { __STORYBOOK_PREVIEW__?: PreviewGlobal }).__STORYBOOK_PREVIEW__;
  try {
    await preview?.storeInitializationPromise;
    const store = preview?.storyStoreValue;
    if (!store?.cacheAllCSFFiles || !store.extract) return null;
    await store.cacheAllCSFFiles();
    return Object.values(store.extract({ includeDocsOnly: false })).map((s) => ({
      id: s.id,
      name: s.name ?? s.id,
      title: s.title,
      component: componentName(s.component),
      args: plainArgs(s.args ?? s.initialArgs),
      options: optionsOf(s.argTypes),
      fileName: typeof s.parameters?.fileName === "string" ? s.parameters.fileName : null,
    }));
  } catch (error) {
    console.warn("[scout] Couldn't read every story's args; the panel uses the open story's only.", error);
    return null;
  }
}

function sendStories(): void {
  const channel = addons.getChannel();
  if (sent) {
    channel.emit(EVENT_STORIES, sent);
    return;
  }
  reading ??= readStories();
  void reading.then((stories) => {
    sent = stories ?? [];
    channel.emit(EVENT_STORIES, sent);
  });
}

addons.getChannel().on(EVENT_REQUEST_STORIES, sendStories);

type Context = { id: string; name: string; title: string; component?: unknown; args: Record<string, unknown>; argTypes?: Record<string, { options?: unknown }>; parameters?: { fileName?: unknown }; viewMode?: string };

export const decorators = [
  <T>(storyFn: () => T, context: Context): T => {
    if (context.viewMode !== "docs") {
      const current: StoryFacts = {
        id: context.id,
        name: context.name,
        title: context.title,
        component: componentName(context.component),
        args: plainArgs(context.args),
        options: optionsOf(context.argTypes),
        fileName: typeof context.parameters?.fileName === "string" ? context.parameters.fileName : null,
      };
      addons.getChannel().emit(EVENT_CURRENT, current);
      if (!sent && !reading) sendStories();
    }
    return storyFn();
  },
];
