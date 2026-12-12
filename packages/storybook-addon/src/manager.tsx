/** The manager half: registers the Scout panel beside Controls and keeps its store up to date from the preview. */
// biome-ignore lint/correctness/noUnusedImports: classic JSX compiles to React.createElement
import React from "react";
import { addons, types } from "storybook/manager-api";
import { AddonPanel } from "storybook/internal/components";
import { ADDON_ID, EVENT_CURRENT, EVENT_REQUEST_STORIES, EVENT_STORIES, PANEL_ID } from "./constants.js";
import { loadUsageFile, store } from "./store.js";
import { Panel, Title } from "./panel.js";
import type { StoryFacts } from "./usage.js";

addons.register(ADDON_ID, () => {
  const channel = addons.getChannel();
  channel.on(EVENT_CURRENT, (current: StoryFacts) => store.setCurrent(current));
  channel.on(EVENT_STORIES, (stories: StoryFacts[]) => store.setStories(stories));
  // The tab title needs the file even before the panel is opened.
  void loadUsageFile();
  channel.emit(EVENT_REQUEST_STORIES);
  addons.add(PANEL_ID, {
    type: types.PANEL,
    title: Title,
    render: ({ active }) => (
      <AddonPanel active={Boolean(active)}>
        <Panel active={Boolean(active)} />
      </AddonPanel>
    ),
  });
});
