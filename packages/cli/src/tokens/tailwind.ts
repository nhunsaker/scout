/**
 * Tailwind classes in markup and class strings (spike T0: a text pass over
 * quoted strings, not the syntax tree). Three buckets:
 *  - theme class: `bg-primary` where the token set defines `primary`
 *  - arbitrary value: `bg-[#ff8000]`, `p-[13px]`: a raw value
 *  - scale class: `p-4`, `bg-red-500`: Tailwind's own scale, neither
 */
import type { TokenType } from "./properties.js";
import { parseColor, parseDimension } from "./values.js";

const COLOR_PREFIX = ["bg", "text", "border", "ring", "fill", "stroke", "outline", "from", "to", "via", "divide", "placeholder", "caret", "accent", "decoration", "shadow"];
const DIM_PREFIX = ["p", "px", "py", "pt", "pr", "pb", "pl", "ps", "pe", "m", "mx", "my", "mt", "mr", "mb", "ml", "ms", "me", "gap", "gap-x", "gap-y", "space-x", "space-y", "rounded", "rounded-t", "rounded-b", "rounded-l", "rounded-r", "rounded-tl", "rounded-tr", "rounded-bl", "rounded-br", "text", "leading"];
const PREFIXES = [...new Set([...COLOR_PREFIX, ...DIM_PREFIX])].sort((a, b) => b.length - a.length);

export interface TailwindHit {
  file: string;
  line: number;
  className: string;
  bucket: "theme" | "arbitrary" | "scale";
  utility: string;
  name: string;
  type?: TokenType;
  normalized?: string;
}

const SCALE = /^(\d+(\.\d+)?|px|full|auto|none|sm|md|lg|xl|\d?xl|base|xs|tight|snug|normal|relaxed|loose)$/;
const PALETTE = /^(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white|transparent|current|inherit)(-\d{2,3})?(\/\d+)?$/;

/** Finds Tailwind-looking classes in quoted strings of a source file. */
export function extractTailwind(source: string, file: string, themeNames: Set<string>, remBase: number): TailwindHit[] {
  const out: TailwindHit[] = [];
  const strRe = /(["'`])((?:(?!\1)[^\\\n]|\\.){2,400})\1/g;
  const lineStarts: number[] = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") lineStarts.push(i + 1);
  const lineOf = (idx: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= idx) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  for (let m = strRe.exec(source); m; m = strRe.exec(source)) {
    const text = m[2] ?? "";
    if (!/\s|^[a-z]+-/.test(text)) continue;
    for (const raw of text.split(/\s+/)) {
      const cls = raw.replace(/^!/, "");
      const base = cls.split(":").pop() ?? cls; // drop hover:, md:, dark:
      const prefix = PREFIXES.find((p) => base.startsWith(`${p}-`));
      if (!prefix) continue;
      const rest = base.slice(prefix.length + 1);
      if (!rest) continue;
      const line = lineOf(m.index);
      if (rest.startsWith("[") && rest.endsWith("]")) {
        const v = rest.slice(1, -1).replace(/_/g, " ");
        if (v.startsWith("var(") || v.startsWith("--")) {
          out.push({ file, line, className: cls, bucket: "theme", utility: prefix, name: v });
          continue;
        }
        const color = COLOR_PREFIX.includes(prefix) ? parseColor(v.replace(/^color:/, "")) : undefined;
        if (color) {
          const h = (n: number) => n.toString(16).padStart(2, "0");
          out.push({ file, line, className: cls, bucket: "arbitrary", utility: prefix, name: v, type: "color", normalized: `#${h(color.r)}${h(color.g)}${h(color.b)}${color.a < 1 ? h(Math.round(color.a * 255)) : ""}` });
          continue;
        }
        const px = DIM_PREFIX.includes(prefix) ? parseDimension(v, remBase) : undefined;
        if (px !== undefined && px >= 4) out.push({ file, line, className: cls, bucket: "arbitrary", utility: prefix, name: v, type: "dimension", normalized: `${px}px` });
        continue;
      }
      const name = rest.split("/")[0] ?? rest;
      if (themeNames.has(name)) {
        out.push({ file, line, className: cls, bucket: "theme", utility: prefix, name });
        continue;
      }
      if (SCALE.test(name) || PALETTE.test(name)) out.push({ file, line, className: cls, bucket: "scale", utility: prefix, name });
    }
  }
  return out;
}
