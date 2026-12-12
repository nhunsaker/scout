import type { StorybookConfig } from "@storybook/web-components-vite";

/** The add-on's own test Storybook: three stories written the way PIE writes them, and a real usage file. */
const config: StorybookConfig = {
  stories: ["../stories/*.stories.ts"],
  framework: { name: "@storybook/web-components-vite", options: {} },
  addons: ["@scoutui/storybook-addon"],
  staticDirs: ["../static"],
  core: { disableTelemetry: true },
};

export default config;
