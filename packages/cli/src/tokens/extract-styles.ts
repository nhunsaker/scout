/**
 * Reads one stylesheet (CSS or SCSS, or a Vue style block) and records:
 *  - custom property and SCSS variable definitions (the repo's own tokens)
 *  - token references: `var(--x)` and `$x`
 *  - raw values in properties a token type covers
 *
 * Rules (spike plan T2): a definition's value is never a raw value; the
 * fallback in `var(--x, #fff)` is not flagged; a number inside a calc() that
 * also uses a variable is a unit conversion, not a raw value; SCSS values
 * built by functions or maths are "computed" and not matched.
 */
import postcss, { type Root } from "postcss";
import postcssScss from "postcss-scss";
import valueParser, { type Node as ValueNode } from "postcss-value-parser";
import { NEVER_FLAG, type TokenType, typesFor } from "./properties.js";
import { parseColor, parseDimension, parseDuration } from "./values.js";

export interface Loc {
  file: string;
  line: number;
}

export interface Definition extends Loc {
  name: string;
  value: string;
  selector: string;
  syntax: "css-var" | "scss-var";
}

export interface Reference extends Loc {
  name: string;
  kind: "var" | "scss-var" | "tailwind";
  property: string;
}

export interface RawValue extends Loc {
  property: string;
  type: TokenType;
  value: string;
  normalized: string;
}

export interface StyleFacts {
  definitions: Definition[];
  references: Reference[];
  raw: RawValue[];
  computed: number;
  declarations: number;
  parseErrors: number;
}

export function emptyFacts(): StyleFacts {
  return { definitions: [], references: [], raw: [], computed: 0, declarations: 0, parseErrors: 0 };
}

/** Dimensions below this many px are never flagged (rule B). */
export const MIN_FLAGGED_PX = 4;

const COLOR_FNS = new Set(["rgb", "rgba", "hsl", "hsla", "oklch"]);
const SCSS_FNS = new Set([
  "darken",
  "lighten",
  "mix",
  "rgba",
  "transparentize",
  "fade-out",
  "fade-in",
  "shade",
  "tint",
  "map-get",
  "math.div",
  "color.adjust",
  "color.scale",
]);

function hasVar(nodes: ValueNode[]): boolean {
  let found = false;
  valueParser.walk(nodes, (n) => {
    if (n.type === "function" && n.value === "var") found = true;
    if (n.type === "word" && n.value.startsWith("$")) found = true;
  });
  return found;
}

export function extractStylesheet(
  source: string,
  file: string,
  syntax: "css" | "scss",
  out: StyleFacts,
  remBase: number,
  lineOffset = 0,
): void {
  let root: Root;
  try {
    root = syntax === "scss" ? postcssScss.parse(source, { from: file }) : postcss.parse(source, { from: file });
  } catch {
    out.parseErrors++;
    return;
  }
  root.walkDecls((decl) => {
    const line = (decl.source?.start?.line ?? 1) + lineOffset;
    const prop = decl.prop;
    const value = decl.value;
    const selector = decl.parent && "selector" in decl.parent ? String(decl.parent.selector) : "";
    out.declarations++;
    const parsed = valueParser(value);

    // Definitions: their values are links or literals, never raw values.
    if (prop.startsWith("--") || prop.startsWith("$")) {
      out.definitions.push({ file, line, name: prop, value: value.trim(), selector, syntax: prop.startsWith("$") ? "scss-var" : "css-var" });
      return;
    }
    if (prop.includes("#{")) return;

    const types = typesFor(prop);
    const recordRaw = (text: string) => {
      const lower = text.toLowerCase();
      if (NEVER_FLAG.has(lower)) return;
      for (const type of types) {
        if (type === "color") {
          const c = parseColor(text);
          if (c) {
            out.raw.push({ file, line, property: prop, type, value: text, normalized: rgbaString(c) });
            return;
          }
        } else if (type === "dimension") {
          const px = parseDimension(text, remBase);
          // Rules A and B (T0): negative values and sizes under 4px are
          // alignment nudges far more often than design decisions.
          if (px !== undefined && px !== 0 && px > 0 && px >= MIN_FLAGGED_PX) {
            out.raw.push({ file, line, property: prop, type, value: text, normalized: `${round(px)}px` });
            return;
          }
        } else if (type === "duration") {
          const ms = parseDuration(text);
          if (ms !== undefined && ms !== 0) {
            out.raw.push({ file, line, property: prop, type, value: text, normalized: `${round(ms)}ms` });
            return;
          }
        }
      }
    };

    // A whole shadow with no variable in it is one raw shadow value.
    if (types.includes("shadow") && !hasVar(parsed.nodes) && !NEVER_FLAG.has(value.trim().toLowerCase())) {
      out.raw.push({ file, line, property: prop, type: "shadow", value: value.trim(), normalized: value.trim().replace(/\s+/g, " ").toLowerCase() });
    }

    const visit = (nodes: ValueNode[], inVarCalc: boolean) => {
      for (const n of nodes) {
        if (n.type === "function") {
          const fn = n.value.toLowerCase();
          if (fn === "var") {
            const name = n.nodes.find((c) => c.type === "word")?.value;
            if (name) out.references.push({ file, line, name, kind: "var", property: prop });
            continue; // the fallback is never flagged
          }
          if (COLOR_FNS.has(fn) && syntax === "scss" && n.nodes.some((c) => c.type === "word" && c.value.startsWith("$"))) {
            out.computed++;
            visit(n.nodes, true);
            continue;
          }
          if (COLOR_FNS.has(fn)) {
            if (hasVar(n.nodes)) {
              visit(n.nodes, true);
              continue;
            }
            if (!types.includes("shadow")) recordRaw(valueParser.stringify(n));
            continue;
          }
          if (syntax === "scss" && SCSS_FNS.has(fn)) {
            out.computed++;
            visit(n.nodes, true);
            continue;
          }
          if (fn === "calc" || fn === "min" || fn === "max" || fn === "clamp") {
            visit(n.nodes, inVarCalc || hasVar(n.nodes));
            continue;
          }
          visit(n.nodes, inVarCalc);
          continue;
        }
        if (n.type === "word") {
          if (n.value.startsWith("$")) {
            out.references.push({ file, line, name: n.value.replace(/[),;]+$/, ""), kind: "scss-var", property: prop });
            continue;
          }
          if (inVarCalc) continue;
          if (types.includes("shadow")) continue;
          recordRaw(n.value);
        }
      }
    };
    visit(parsed.nodes, false);
  });
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function rgbaString(c: { r: number; g: number; b: number; a: number }): string {
  const h = (n: number) => n.toString(16).padStart(2, "0");
  const base = `#${h(c.r)}${h(c.g)}${h(c.b)}`;
  return c.a >= 1 ? base : `${base}${h(Math.round(c.a * 255))}`;
}

/** Pulls `<style>` blocks out of a Vue SFC, with the line each starts on. */
export function vueStyleBlocks(source: string): { content: string; lang: "css" | "scss"; line: number }[] {
  const out: { content: string; lang: "css" | "scss"; line: number }[] = [];
  const re = /<style([^>]*)>([\s\S]*?)<\/style>/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const attrs = m[1] ?? "";
    const lang = /lang=["'](scss|sass)["']/.test(attrs) ? "scss" : "css";
    const line = source.slice(0, m.index).split("\n").length - 1;
    out.push({ content: m[2] ?? "", lang, line });
  }
  return out;
}
