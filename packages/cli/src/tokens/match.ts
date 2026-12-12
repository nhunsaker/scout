/**
 * Matching a raw value to the token set (spike plan T2). Exact means the same
 * value; close means a colour difference under CLOSE_DELTA_E, or a dimension
 * within CLOSE_PX or CLOSE_RATIO, whichever is smaller. Suggestions put the
 * tokens that give a value meaning (alias/semantic) before primitives, and
 * prefer names that suit the property.
 */
import { groupHintFor } from "./properties.js";
import type { Token, TokenSet } from "./token-set.js";
import { deltaE2000, parseColor } from "./values.js";

export const CLOSE_DELTA_E = 3;
export const EXACT_DELTA_E = 0.5;
export const CLOSE_PX = 2;
export const CLOSE_RATIO = 0.125;

export interface Match {
  kind: "exact" | "close" | "none";
  token?: string;
  distance?: number;
  alternatives: number;
}

// Semantic tokens first (they give a value meaning), then primitives; another
// component's token is a poor suggestion, so it comes last.
const tierScore = (t: Token) => (t.tier === "semantic" ? 3 : t.tier === "primitive" ? 1 : t.tier === "component" ? -1 : t.aliasOf ? 1 : 0);

function rankTokens(cands: Token[], property: string): Token[] {
  const hint = groupHintFor(property);
  const score = (t: Token) => tierScore(t) + (hint?.test(t.name) ? 1 : 0) - (t.deprecated ? 3 : 0);
  // Ties go to a token whose tier is known, then by name.
  return [...cands].sort((a, b) => score(b) - score(a) || Number(Boolean(b.tier)) - Number(Boolean(a.tier)) || a.name.localeCompare(b.name));
}

export interface Matcher {
  match(type: string, normalized: string, property: string): Match;
}

export function makeMatcher(set: TokenSet): Matcher {
  const colors = [...set.tokens.values()].filter((t) => t.resolved?.color);
  const dims = [...set.tokens.values()].filter((t) => t.resolved?.px !== undefined);
  const durs = [...set.tokens.values()].filter((t) => t.resolved?.ms !== undefined);
  return {
    match(type, normalized, property) {
      if (type === "color") {
        const c = parseColor(normalized);
        if (!c) return { kind: "none", alternatives: 0 };
        const scored = colors.map((t) => ({ t, d: deltaE2000(c, t.resolved?.color ?? c) }));
        const exact = scored.filter((s) => s.d < EXACT_DELTA_E).map((s) => s.t);
        if (exact.length) {
          const best = rankTokens(exact, property)[0];
          return { kind: "exact", ...(best ? { token: best.name } : {}), distance: 0, alternatives: exact.length };
        }
        const close = scored.filter((s) => s.d < CLOSE_DELTA_E).sort((a, b) => a.d - b.d);
        if (close[0]) return { kind: "close", token: close[0].t.name, distance: Math.round(close[0].d * 10) / 10, alternatives: close.length };
        return { kind: "none", alternatives: 0 };
      }
      if (type === "dimension" || type === "duration") {
        const v = Number.parseFloat(normalized);
        const pool = type === "dimension" ? dims : durs;
        const val = (t: Token) => (type === "dimension" ? t.resolved?.px : t.resolved?.ms) ?? Number.NaN;
        // A size only matches tokens meant for that kind of property (a padding
        // never suggests a font-size token), when the property has a hint.
        const hint = groupHintFor(property);
        const fits = hint && type === "dimension" ? pool.filter((t) => hint.test(t.name)) : pool;
        const exact = fits.filter((t) => val(t) === v);
        if (exact.length) {
          const best = rankTokens(exact, property)[0];
          return { kind: "exact", ...(best ? { token: best.name } : {}), distance: 0, alternatives: exact.length };
        }
        if (type === "dimension" && fits.length) {
          // A value inside the scale of its kind of token (a 12px radius between the
          // 10px and 16px radius tokens) gets the nearest step as a close match. Past
          // either end of the scale, only a small gap counts: CLOSE_PX or CLOSE_RATIO.
          const values = fits.map(val).filter((n) => Number.isFinite(n));
          const inside = values.length > 1 && v > Math.min(...values) && v < Math.max(...values);
          const limit = inside ? Number.POSITIVE_INFINITY : Math.min(CLOSE_PX, Math.abs(v) * CLOSE_RATIO);
          const close = fits
            .map((t) => ({ t, d: Math.abs(val(t) - v) }))
            .filter((s) => s.d <= limit)
            .sort((a, b) => a.d - b.d || tierScore(b.t) - tierScore(a.t) || val(a.t) - val(b.t));
          const best = close[0];
          if (best) return { kind: "close", token: best.t.name, distance: Math.round(best.d * 100) / 100, alternatives: close.length };
        }
        return { kind: "none", alternatives: 0 };
      }
      return { kind: "none", alternatives: 0 };
    },
  };
}
