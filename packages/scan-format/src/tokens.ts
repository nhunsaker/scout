/**
 * The optional `tokens` section of a scan file (design tokens preview).
 *
 * Optional and ignorable: a dashboard that doesn't know it still reads the
 * rest of the scan correctly, so adding it isn't a format change
 * (CODING_STANDARDS.md, "Changing the scan format"). The compact shape groups
 * uses per token and raw values per value, which T0 measured at about a tenth
 * of a per-file grouping.
 */
import { z } from "zod";

const name = z.string().min(1);
const count = z.number().int().nonnegative();

export const tokenDefinitionSchema = z.object({
  name,
  value: z.string(),
  aliasOf: name.optional(),
  /** Scout's tier: primitive, semantic or component. */
  tier: z.string().optional(),
  /** The system's own tier name, when it has one (PIE: global, alias). */
  systemTier: z.string().optional(),
  deprecated: z.object({ replacement: name.optional() }).optional(),
  /** The resolved literal, after following aliases, in the default mode. */
  resolved: z.string().optional(),
  /** The resolved value in each other mode the set defines (PIE: highcontrast, dark, highcontrast-dark), when it has them. */
  modes: z.record(z.string(), z.string()).optional(),
});

export const tokenSetSchema = z.object({
  name,
  /** How Scout read the set: pie, dtcg, css-vars (an open list). */
  adapter: name,
  package: name.optional(),
  version: name.optional(),
  /** Where the tiers came from: declared, known, detected or none. */
  tiers: z.string(),
  /** Why detection found no tiers, when it didn't. */
  tiersReason: z.string().optional(),
  /** How many tokens the set has; `tokens` holds only those this repository uses or matches, and what they point at. */
  tokenCount: count,
  tokens: z.array(tokenDefinitionSchema),
});

/** A component a token use or hard-coded value belongs to, referred to by `key` elsewhere in the section. */
export const tokenComponentSchema = z.object({
  key: name,
  name,
  /** The file that declares it, relative to the repo root. */
  file: name,
  /** Scout's component id, when the scan found the component there. */
  componentId: name.optional(),
});

const place = z.object({
  file: name,
  lines: z.array(z.number().int().positive()),
  /** Keys into `components`; absent for global styles that no component imports. */
  components: z.array(name).optional(),
});

export const tokenUseSchema = z.object({
  token: name,
  /** var, scss-var, tailwind (an open list). */
  kind: name,
  /** The set the token belongs to; absent for a local or unknown variable. */
  set: name.optional(),
  count,
  files: count,
  /** How many uses each component accounts for; the rest are global styles. */
  components: z.array(z.object({ key: name, count })).optional(),
});

export const rawValueSchema = z.object({
  /** color, dimension, shadow, duration (an open list). */
  type: name,
  value: z.string(),
  count,
  /** Up to 20 files, each with up to 5 lines. */
  places: z.array(place),
  /** Where it was found: style file, component style, tailwind. */
  sources: z.array(name),
  match: z.object({
    kind: z.enum(["exact", "close", "none"]),
    token: name.optional(),
    distance: z.number().nonnegative().optional(),
  }),
});

export const tokenFlagSchema = z.object({
  /** global-direct (PIE's own word), primitive-direct, or deprecated (an open list). */
  kind: name,
  token: name,
  count,
  files: count,
  /** What to use instead: aliases for a global, the replacement for a deprecated token. */
  suggest: z.array(name),
  /** Where, so each can be fixed: up to 20 files, each with up to 5 lines. */
  places: z.array(place).optional(),
});

export const tokensSectionSchema = z.object({
  sets: z.array(tokenSetSchema),
  /** The components that uses, flags and hard-coded values refer to by key. */
  components: z.array(tokenComponentSchema).optional(),
  uses: z.array(tokenUseSchema),
  raw: z.array(rawValueSchema),
  flags: z.array(tokenFlagSchema),
  /** Files read for token uses and raw values. */
  filesRead: count,
  /** The repo is the design system itself (config `tokens.isDesignSystem`), so primitive uses aren't flagged. */
  isDesignSystem: z.boolean().optional(),
});

export type TokensSection = z.infer<typeof tokensSectionSchema>;
