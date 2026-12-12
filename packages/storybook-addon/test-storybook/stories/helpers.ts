import { html, type TemplateResult } from "lit";

/** PIE's story helper: a template, its default args, then overrides per story. */
export const createStory =
  <A extends Record<string, unknown>>(template: (args: A) => TemplateResult, defaultArgs: A) =>
  (overrides: Partial<A> = {}) => ({ render: (args: A) => template(args), args: { ...defaultArgs, ...overrides } });

/** Stand-ins for PIE's components: the panel reads tags and args, not what renders. */
export const box = (label: string, attrs: Record<string, unknown>) =>
  html`<div style="font:14px system-ui;padding:12px 16px;border:1px solid #ccc;border-radius:8px;display:inline-block">${label}<br /><code style="font-size:12px;color:#666">${JSON.stringify(attrs)}</code></div>`;
