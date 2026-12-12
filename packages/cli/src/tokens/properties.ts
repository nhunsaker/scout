/**
 * Which CSS properties count for which token type. A raw value is counted
 * only in a property a token type covers (decision 6 in the spike plan);
 * everything else is skipped, so `width: 320px` or a media query never shows
 * up as a missing token.
 */

export type TokenType = "color" | "dimension" | "shadow" | "duration";

const COLOR = new Set([
  "color",
  "background",
  "background-color",
  "border-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-block-color",
  "border-inline-color",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "outline",
  "outline-color",
  "fill",
  "stroke",
  "caret-color",
  "text-decoration-color",
  "accent-color",
]);

const DIMENSION = new Set([
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "padding-block",
  "padding-inline",
  "padding-block-start",
  "padding-block-end",
  "padding-inline-start",
  "padding-inline-end",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "margin-block",
  "margin-inline",
  "margin-block-start",
  "margin-block-end",
  "margin-inline-start",
  "margin-inline-end",
  "gap",
  "row-gap",
  "column-gap",
  "grid-gap",
  "border-radius",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-left-radius",
  "border-bottom-right-radius",
  "font-size",
  "line-height",
]);

const SHADOW = new Set(["box-shadow", "text-shadow"]);
// Rule D (T0): keyframe `animation` timings are bespoke, so only transitions count.
const DURATION = new Set(["transition", "transition-duration"]);

/** The token types a property can take a raw value for, or none when it is skipped. */
export function typesFor(property: string): TokenType[] {
  const p = property.toLowerCase();
  const out: TokenType[] = [];
  if (COLOR.has(p)) out.push("color");
  if (DIMENSION.has(p)) out.push("dimension");
  if (SHADOW.has(p)) out.push("shadow");
  if (DURATION.has(p)) out.push("duration");
  return out;
}

/** Values never flagged as hard-coded, whatever the property. */
export const NEVER_FLAG = new Set([
  "0",
  "0px",
  "0rem",
  "auto",
  "inherit",
  "initial",
  "unset",
  "none",
  "100%",
  "1px",
  "currentcolor",
  "transparent",
]);

/** Which token name fragments suit which property, to rank suggestions. */
export function groupHintFor(property: string): RegExp | undefined {
  const p = property.toLowerCase();
  if (p.includes("radius")) return /radius|rounded/;
  if (p === "font-size") return /font-size|font.*size|text/;
  if (p === "line-height") return /line-height|leading/;
  if (p.startsWith("padding") || p.startsWith("margin") || p.includes("gap")) return /spac|space|gap|spacer|gutter/;
  if (p.startsWith("background")) return /background|bg|container|surface|fill/;
  if (p === "color") return /content|text|foreground|fg/;
  if (p.startsWith("border") || p.startsWith("outline")) return /border|divider|stroke|outline/;
  return undefined;
}
