/**
 * Tier detection (spike plan T1a). Each variable is scored on four signals:
 * links, names, files and (for the set as a whole) shape. A tier is given
 * only when the signals agree; the rest stay unassigned. When the set as a
 * whole doesn't look tiered, the result is "no tiers" and the dashboard uses
 * its fallback view.
 */
import type { Tier, TokenSet } from "./token-set.js";

export interface Detection {
  tiered: boolean;
  reason: string;
  assigned: Map<string, Tier>;
  unassigned: string[];
  counts: Record<Tier | "unassigned", number>;
  downwardShare: number;
}

const SCALE_END = /-(\d{1,4}|0\d|\d{1,3}x|xs|s|m|l|xl|\d?xl|[a-g](-small|-large)?)$/;
const ROLE = /(^|-)(bg|background|text|content|fg|foreground|border|divider|surface|container|interactive|primary|secondary|tertiary|accent|muted|brand|success|warning|error|danger|info|focus|disabled|hover|active|pressed|selected|inverse|subtle|strong|default|overlay|elevation|ring|input|card|popover|highlight|special|theme)(-|$)/;
/** Type-scale roles: a literal-valued token named for one of these is semantic (T0 question 2). */
const TYPE_ROLE = /(^|-)(heading|body|display|caption|label|title|subtitle|paragraph|lead|overline)(-|$)/;
const TYPE_PROP = /(font-size|line-height|letter-spacing|font-weight|font-family|weight|size)$/;
const PRIMITIVE_FILE = /(ramp|palette|primitive|core|global|base|colors?-raw|spacing|radius|typography)/i;

function depth(set: TokenSet, name: string): number {
  let d = 0;
  let cur = set.tokens.get(name);
  const seen = new Set<string>();
  while (cur?.aliasOf && !seen.has(cur.name)) {
    seen.add(cur.name);
    d++;
    cur = set.tokens.get(cur.aliasOf);
  }
  return d;
}

/** How far the top tier's score must lead the next before a tier is given. */
export const MARGIN = 1;

/**
 * `componentDirs`: folders that hold a component's own source file (`.tsx`,
 * `.vue`, `.component.ts`). A variable defined in a stylesheet in one of them
 * belongs to that component.
 */
export function detectTiers(set: TokenSet, componentNames: Set<string>, margin = MARGIN, componentDirs: Set<string> = new Set()): Detection {
  const assigned = new Map<string, Tier>();
  const unassigned: string[] = [];
  for (const t of set.tokens.values()) {
    const score: Record<Tier, number> = { primitive: 0, semantic: 0, component: 0 };
    const bare = t.name.replace(/^--/, "");
    // Links (worth 2).
    const d = depth(set, t.name);
    if (d === 0) score.primitive += 2;
    else if (d === 1) {
      score.semantic += 2;
    } else {
      score.component += 1;
      score.semantic += 1;
    }
    // Names.
    // A component's name leads the variable name (`--button-radius`, `--field-padding-inline`).
    const comp = [...componentNames].some((c) => bare.startsWith(`${c}-`));
    if (comp) score.component += 3;
    if (SCALE_END.test(bare) && !ROLE.test(bare)) score.primitive += 1;
    if (ROLE.test(bare)) score.semantic += 1;
    if (d === 0 && TYPE_ROLE.test(bare) && TYPE_PROP.test(bare)) score.semantic += 3;
    // Files.
    if (t.file && PRIMITIVE_FILE.test(t.file.split("/").pop() ?? "")) score.primitive += 1;
    if (t.file && componentDirs.has(t.file.split("/").slice(0, -1).join("/"))) score.component += 2;
    const ranked = (Object.entries(score) as [Tier, number][]).sort((a, b) => b[1] - a[1]);
    const [top, second] = ranked;
    if (top && second && top[1] >= 2 && top[1] - second[1] >= margin) assigned.set(t.name, top[0]);
    else unassigned.push(t.name);
  }
  // Shape: enough variables per tier, and links that point downward.
  const order: Record<Tier, number> = { primitive: 0, semantic: 1, component: 2 };
  let links = 0;
  let down = 0;
  for (const t of set.tokens.values()) {
    if (!t.aliasOf) continue;
    const a = assigned.get(t.name);
    const b = assigned.get(t.aliasOf);
    if (!a || !b) continue;
    links++;
    if (order[a] > order[b]) down++;
  }
  const counts = { primitive: 0, semantic: 0, component: 0, unassigned: unassigned.length };
  for (const tier of assigned.values()) counts[tier]++;
  const total = set.tokens.size;
  const tiersWithEnough = (["primitive", "semantic", "component"] as Tier[]).filter((t) => counts[t] >= 5 && counts[t] / total >= 0.05);
  const downwardShare = links ? down / links : 0;
  let tiered = true;
  let reason = "two or more tiers, links point downward";
  if (total < 20) {
    tiered = false;
    reason = `only ${total} variables`;
  } else if (tiersWithEnough.length < 2) {
    tiered = false;
    reason = "fewer than two tiers with enough variables";
  } else if (links < 10) {
    tiered = false;
    reason = `only ${links} links between assigned variables`;
  } else if (downwardShare < 0.8) {
    tiered = false;
    reason = `links point downward only ${Math.round(downwardShare * 100)}% of the time`;
  }
  return { tiered, reason, assigned, unassigned, counts, downwardShare };
}
