/**
 * Value parsing for the token pass: colours (hex, rgb, hsl, oklch, a few
 * names), dimensions in px or rem, and the colour difference used to call a
 * raw value "close" to a token.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type ParsedValue =
  | { kind: "color"; rgba: Rgba; normalized: string }
  | { kind: "dimension"; px: number; normalized: string }
  | { kind: "duration"; ms: number; normalized: string };

const NAMED: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  gray: "#808080",
  grey: "#808080",
  orange: "#ffa500",
  yellow: "#ffff00",
  purple: "#800080",
  silver: "#c0c0c0",
};

const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
const hex2 = (n: number) => clamp255(n).toString(16).padStart(2, "0");

export function rgbaToString({ r, g, b, a }: Rgba): string {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return a >= 1 ? base : `${base}${hex2(a * 255)}`;
}

function parseHex(s: string): Rgba | undefined {
  const m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (!m?.[1]) return undefined;
  let h = m[1];
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (h.length !== 6 && h.length !== 8) return undefined;
  const n = (i: number) => Number.parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

function num(part: string, scale = 1): number {
  const t = part.trim();
  if (t.endsWith("%")) return (Number.parseFloat(t) / 100) * scale;
  return Number.parseFloat(t);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function oklchToRgb(L: number, C: number, H: number): [number, number, number] {
  const hr = (H * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const gamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255;
  return [gamma(lin[0] ?? 0), gamma(lin[1] ?? 0), gamma(lin[2] ?? 0)];
}

/** Parses a colour written as hex, rgb(), hsl(), oklch() or a common name. */
export function parseColor(input: string): Rgba | undefined {
  const s = input.trim().toLowerCase();
  if (s.startsWith("#")) return parseHex(s);
  const named = NAMED[s];
  if (named) return parseHex(named);
  const fn = /^(rgba?|hsla?|oklch)\(([^)]*)\)$/.exec(s);
  if (!fn?.[1] || fn[2] === undefined) return undefined;
  if (fn[2].includes("var(")) return undefined;
  const [main = "", alphaPart] = fn[2].split("/");
  const parts = main.includes(",") ? main.split(",") : main.trim().split(/\s+/);
  const alpha = alphaPart !== undefined ? num(alphaPart, 1) : parts[3] !== undefined ? num(parts[3], 1) : 1;
  if (parts.length < 3) return undefined;
  const [p0 = "0", p1 = "0", p2 = "0"] = parts;
  let rgb: [number, number, number];
  if (fn[1].startsWith("rgb")) rgb = [num(p0, 255), num(p1, 255), num(p2, 255)];
  else if (fn[1].startsWith("hsl")) rgb = hslToRgb(Number.parseFloat(p0), num(p1, 1), num(p2, 1));
  else rgb = oklchToRgb(num(p0, 1), num(p1, 0.4), Number.parseFloat(p2));
  if (rgb.some((v) => Number.isNaN(v)) || Number.isNaN(alpha)) return undefined;
  return { r: clamp255(rgb[0]), g: clamp255(rgb[1]), b: clamp255(rgb[2]), a: alpha };
}

/** Parses `12px`, `0.75rem` or a bare number (read as px) into px. */
export function parseDimension(input: string, remBase: number, allowUnitless = false): number | undefined {
  const m = /^(-?\d*\.?\d+)(px|rem)?$/.exec(input.trim());
  if (!m?.[1]) return undefined;
  if (!m[2] && !allowUnitless) return undefined;
  const n = Number.parseFloat(m[1]);
  return m[2] === "rem" ? n * remBase : n;
}

export function parseDuration(input: string): number | undefined {
  const m = /^(\d*\.?\d+)(ms|s)$/.exec(input.trim());
  if (!m?.[1]) return undefined;
  const n = Number.parseFloat(m[1]);
  return m[2] === "s" ? n * 1000 : n;
}

// sRGB → CIELAB (D65), then CIEDE2000.
function toLab({ r, g, b }: Rgba): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

export function deltaE2000(c1: Rgba, c2: Rgba): number {
  const [L1, a1, b1] = toLab(c1);
  const [L2, a2, b2] = toLab(c2);
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h = (b: number, a: number) => {
    const v = Math.atan2(b, a) / rad;
    return v < 0 ? v + 360 : v;
  };
  const h1p = h(b1, a1p);
  const h2p = h(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * rad) / 2);
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360;
    hbp /= 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hbp - 30) * rad) +
    0.24 * Math.cos(2 * hbp * rad) +
    0.32 * Math.cos((3 * hbp + 6) * rad) -
    0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  const alphaPenalty = Math.abs(c1.a - c2.a) * 100;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh)) + alphaPenalty;
}
