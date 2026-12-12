/**
 * Renders what a token is (FigJam "token previews", P1): a swatch for a colour
 * (light and dark for aliases that change by mode), a bar for spacing, a box
 * for radius, "Aa" at the size or in the family for type. Scout never renders
 * the component itself.
 */
import type { Def } from "@/lib/tokens-model";
import { tokenType } from "@/lib/tokens-model";

const px = (v: string) => {
  const m = /^(-?\d*\.?\d+)(px|rem)?$/.exec(v.trim());
  if (!m?.[1]) return undefined;
  return Number.parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1);
};

function Swatch({ color, title }: { color: string; title: string }) {
  return <span title={title} className="inline-block size-4 rounded-sm border border-border" style={{ background: color }} />;
}

export function TokenPreview({ def }: { def: Def }) {
  const value = (def.resolved ?? def.value).trim();
  const type = tokenType(def);
  const name = def.name;
  if (type === "color") {
    const dark = (def.modes as { dark?: string } | undefined)?.dark;
    return (
      <span className="inline-flex items-center gap-1">
        <Swatch color={value} title={`default: ${value}`} />
        {dark && dark !== value ? <Swatch color={dark} title={`dark: ${dark}`} /> : null}
      </span>
    );
  }
  const n = px(value);
  if (n !== undefined && /radius|rounded/.test(name)) {
    return <span className="inline-block h-4 w-7 border border-primary/60 bg-primary/10" style={{ borderRadius: Math.min(n, 8) }} />;
  }
  if (n !== undefined && /line-height|leading/.test(name)) {
    return <span className="inline-flex h-5 items-center border-y border-primary/60 px-1 text-[10px] text-muted-foreground" style={{ height: Math.min(n, 24) }}>{n}</span>;
  }
  if (n !== undefined && /font|size|text/.test(name) && !/spac/.test(name)) {
    return <span style={{ fontSize: Math.min(n, 22) }} className="leading-none">Aa</span>;
  }
  if (n !== undefined) {
    return <span className="inline-block h-2 rounded-sm border border-primary/60 bg-primary/10" style={{ width: Math.max(2, Math.min(n, 64)) }} />;
  }
  if (/family/.test(name)) return <span className="font-semibold" style={{ fontFamily: value }}>Aa</span>;
  if (/weight/.test(name) && /^\d+$/.test(value)) return <span style={{ fontWeight: Number(value) }}>Aa</span>;
  return null;
}
