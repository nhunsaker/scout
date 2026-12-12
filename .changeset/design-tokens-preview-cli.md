---
"@scoutui/cli": minor
"@scoutui/scan-format": minor
---

Preview: `scout scan --tokens`, or a `tokens` block in `scout.config.json`, also reads design tokens. Scout finds token uses (`var(--x)`, SCSS variables and Tailwind theme classes) and hard-coded colours, sizes, shadows and transition times in CSS, SCSS, Vue style blocks and Tailwind classes. It matches each hard-coded value to the token that gives it meaning, and flags deprecated tokens and primitive tokens used directly where a semantic token points at them (PIE's "global used directly"). `tokens.isDesignSystem: true` marks a design system's own repo, whose primitives aren't flagged. Tokens come from a DTCG file, PIE's installed token package, or the repo's own CSS variables. Tiers come from the set, from a `tiers` map in the config, or from detection. Each token use, flag and hard-coded value names the component it belongs to, and flags keep their file and line. The scan file gets an optional `tokens` section. Without `--tokens` or a `tokens` block, scans are unchanged.
