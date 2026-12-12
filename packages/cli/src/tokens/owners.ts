/**
 * Which component a token use or hard-coded value belongs to (FigJam draft 4,
 * "How a use gets its component"):
 *  - a Vue style block belongs to the component in that `.vue` file
 *  - a stylesheet imported by one component belongs to it; imported by
 *    several, to each of them (CSS modules, `import "./x.scss"`, Angular
 *    `styleUrl`/`styleUrls`, Vue `<style src>`)
 *  - Tailwind classes and inline styles belong to the component file they're in
 *  - anything else is global styles: no owner, never guessed
 *
 * A file's components come from the scan's own component list (repository
 * declarations), so a use points at the same component the dashboard shows.
 */
import { readFileSync } from "node:fs";
import { basename, dirname, extname, join, normalize } from "node:path";

export interface ScannedComponent {
  id: string;
  name: string;
  /** The declaring file, relative to the repo root (POSIX). */
  filePath: string;
}

export interface Owner {
  key: string;
  name: string;
  file: string;
  componentId?: string;
}

const COMPONENT_FILE = /\.(tsx|jsx|vue)$|\.component\.ts$|\.ts$/;
const IMPORT = /(?:import\s+(?:[\w*{}\s,]+\s+from\s+)?|require\()\s*['"]([^'"]+\.(?:s?css|less))['"]/g;
const STYLE_URL = /styleUrl\s*:\s*['"]([^'"]+)['"]/g;
const STYLE_URLS = /styleUrls\s*:\s*\[([^\]]*)\]/g;
const STYLE_SRC = /<style[^>]*\bsrc=["']([^"']+)["']/g;

const posixJoin = (from: string, rel: string) => normalize(join(dirname(from), rel)).split("\\").join("/");

export class OwnerIndex {
  private readonly owners = new Map<string, Owner>();
  private readonly byFile = new Map<string, Owner[]>();
  private readonly importers = new Map<string, Set<string>>();

  constructor(
    private readonly root: string,
    files: string[],
    components: ScannedComponent[],
  ) {
    const declared = new Map<string, ScannedComponent[]>();
    for (const c of components) {
      const list = declared.get(c.filePath) ?? [];
      list.push(c);
      declared.set(c.filePath, list);
    }
    for (const file of files) {
      if (!COMPONENT_FILE.test(file)) continue;
      let src: string;
      try {
        src = readFileSync(join(this.root, file), "utf8");
      } catch {
        continue;
      }
      const found = declared.get(file);
      // A plain .ts file owns styles only when it imports some (an Angular component).
      const styleRefs = [...src.matchAll(IMPORT), ...src.matchAll(STYLE_URL), ...src.matchAll(STYLE_SRC)].map((m) => m[1] ?? "");
      for (const m of src.matchAll(STYLE_URLS)) for (const q of (m[1] ?? "").matchAll(/['"]([^'"]+)['"]/g)) styleRefs.push(q[1] ?? "");
      const isMarkup = /\.(tsx|jsx|vue)$/.test(file);
      if (!found && !isMarkup && styleRefs.length === 0) continue;
      // A file that declares several components gives its styles to the one named
      // like the file (or its folder, for index files), else to the first.
      const fileName = fileComponentName(file).toLowerCase().replace(/[-_]/g, "");
      const main = found?.find((c) => c.name.toLowerCase().replace(/[-_]/g, "") === fileName) ?? found?.[0];
      const owners = [this.owner(main ?? { id: "", name: fileComponentName(file), filePath: file })];
      this.byFile.set(file, owners);
      // App shells (Next.js layout or _app, a root App) load global styles; they don't own them.
      const shell = /^(layout|_app|_document|app|main|root|App)$/.test(basename(file, extname(file)));
      for (const ref of shell ? [] : styleRefs) {
        if (!ref.startsWith(".")) continue;
        const target = posixJoin(file, ref);
        const set = this.importers.get(target) ?? new Set<string>();
        set.add(file);
        this.importers.set(target, set);
      }
    }
  }

  private owner(c: ScannedComponent): Owner {
    const key = `${c.filePath}#${c.name}`;
    let o = this.owners.get(key);
    if (!o) {
      o = { key: `c${this.owners.size}`, name: c.name, file: c.filePath, ...(c.id ? { componentId: c.id } : {}) };
      this.owners.set(key, o);
    }
    return o;
  }

  /** The components a file's styles belong to; empty for global styles. */
  ownersOf(file: string): Owner[] {
    const own = this.byFile.get(file);
    if (own) return own;
    const importers = this.importers.get(file);
    if (!importers) return [];
    return [...importers].flatMap((f) => this.byFile.get(f) ?? []);
  }

  /** Every owner that something was attributed to, for the section's index. */
  used(keys: Set<string>): Owner[] {
    return [...this.owners.values()].filter((o) => keys.has(o.key));
  }
}

/** `src/app/components/custom-tag/index.tsx` → `custom-tag`; `Button.vue` → `Button`. */
function fileComponentName(file: string): string {
  const ext = extname(file);
  const base = basename(file, ext).replace(/\.component$/, "");
  return base === "index" || base === "page" ? basename(dirname(file)) : base;
}
