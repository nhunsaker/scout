export const ADDON_ID = "scoutui/usage";
export const PANEL_ID = `${ADDON_ID}/panel`;
/** Preview → manager: the open story and its component. */
export const EVENT_CURRENT = `${ADDON_ID}/current`;
/** Preview → manager: every story's component, args and options. */
export const EVENT_STORIES = `${ADDON_ID}/stories`;
/** Manager → preview: send the stories again (the panel mounted after the first send). */
export const EVENT_REQUEST_STORIES = `${ADDON_ID}/request-stories`;
export const DEFAULT_FILE = "scout-usage.json";

/** What the preset passes the manager through the page head. */
export type AddonOptions = { file?: string };
declare global {
  interface Window {
    __SCOUTUI_ADDON__?: AddonOptions;
  }
}
