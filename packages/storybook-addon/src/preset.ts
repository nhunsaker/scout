/**
 * Storybook preset for `@scoutui/storybook-addon`. Storybook loads the package's `./manager` and `./preview` exports
 * itself; the preset only passes the add-on's options to the manager page.
 *
 *   addons: ["@scoutui/storybook-addon"]                      // reads ./scout-usage.json from staticDirs
 *   addons: [{ name: "@scoutui/storybook-addon", options: { file: "usage/pie.json" } }]
 */
import type { AddonOptions } from "./constants.js";

export const managerHead = (head: string | undefined, options: AddonOptions = {}): string => {
  const config: AddonOptions = typeof options.file === "string" ? { file: options.file } : {};
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  return `${head ?? ""}<script>window.__SCOUTUI_ADDON__ = ${json};</script>`;
};
