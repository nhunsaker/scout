// AEM spike (2026-12-13): read an AEM project from git and write a Scout scan file, so AEM components can be seen in
// Scout's dashboard before the framework-adapter work (plan P5). Throwaway research code, not part of Scout.
//
//   node scripts/aem-spike/read-aem.mjs <aem repo> <repoId> <out.json> [--scan-format <dist dir>]
//
// Mapping (plan decision 2): each component folder under jcr_root/apps/**/components is a repository declaration
// (filePath = the folder, framework "htl"); its _cq_dialog fields are declared props. Every content node with
// sling:resourceType pointing at it is a use, with the node's properties as prop values and the nearest enclosing
// component node as its owner. data-sly-resource includes in HTL are uses in code. Core Components referenced
// directly become package components of the Maven package, at the pom's version.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep, posix } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [repo, repoId, out] = process.argv.slice(2);
const sfIdx = process.argv.indexOf("--scan-format");
// Defaults to this repo's built scan-format package (yarn workspace @scoutui/scan-format build).
const scanFormatDist = sfIdx > 0 ? process.argv[sfIdx + 1] : fileURLToPath(new URL("../../packages/scan-format/dist/", import.meta.url));
const { componentKey, validateArtifact, SCHEMA_VERSION } = await import(join(scanFormatDist, "index.js"));

const rel = (p) => relative(repo, p).split(sep).join(posix.sep);
function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "target" || name === ".git") continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

// ---- a small XML reader: elements with attributes, nesting, and line/column of each start tag ----
const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#xa;": "\n", "&#xd;": "", "&#x9;": "\t" };
const decodeEntities = (s) => s.replace(/&(amp|lt|gt|quot|apos|#xa|#xd|#x9);/g, (m) => ENT[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
function parseXml(src) {
  const root = { name: "#root", attrs: {}, children: [], line: 1, column: 1 };
  const stack = [root];
  const lineStarts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") lineStarts.push(i + 1);
  const pos = (i) => { let lo = 0; let hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= i) lo = mid; else hi = mid - 1; } return { line: lo + 1, column: i - lineStarts[lo] + 1 }; };
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    if (!m[2]) continue;
    const attrs = {};
    const ar = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (let a = ar.exec(m[3] ?? ""); a; a = ar.exec(m[3] ?? "")) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? "");
    const { line, column } = pos(m.index);
    const el = { name: m[2], attrs, children: [], line, column };
    stack[stack.length - 1].children.push(el);
    if (!m[4]) stack.push(el);
  }
  return root.children[0];
}

// AEM's typed XML values: {Boolean}true, {Long}5, {Double}1.5, {Date}..., [a,b] arrays.
function typed(raw) {
  const t = /^\{(\w+)\}([\s\S]*)$/.exec(raw);
  const type = t?.[1];
  const v = t ? t[2] : raw;
  if (v.startsWith("[") && v.endsWith("]")) {
    const items = v.slice(1, -1).split(/(?<!\\),/).map((s) => s.trim()).filter(Boolean).map((s) => typedScalar(type, s));
    return { valueSet: items };
  }
  return { value: typedScalar(type, v) };
}
function typedScalar(type, v) {
  if (type === "Boolean") return v === "true";
  if (type === "Long" || type === "Double" || type === "Decimal") { const n = Number(v); return Number.isFinite(n) ? n : v; }
  return v;
}
const RESERVED = /^(jcr:|sling:|cq:|xmlns|mix:|rep:)/;
const MAX_TEXT = 80;
function propValue(raw) {
  const tv = typed(raw);
  if ("valueSet" in tv) return { tier: "written", valueSet: tv.valueSet.map((x) => (typeof x === "string" && x.length > MAX_TEXT ? `${x.slice(0, MAX_TEXT)}…` : x)) };
  if (typeof tv.value === "string" && (tv.value.length > MAX_TEXT || /<[a-z][\s\S]*>/i.test(tv.value))) return { tier: "dynamic" }; // rich text and long copy: not a value worth listing
  return { tier: "written", value: tv.value };
}

// ---- 1. components: folders under jcr_root/apps/**/components/** with a cq:Component .content.xml ----
const files = walk(repo);
const xmlFiles = files.filter((f) => f.endsWith(".content.xml") || f.endsWith(".xml"));
const components = new Map(); // resourceType -> component record
const appsRe = /\/jcr_root\/apps\/(.+)\/\.content\.xml$/;
for (const f of files.filter((f) => f.endsWith("/.content.xml") && f.includes("/jcr_root/apps/") && f.includes("/components/"))) {
  const r = rel(f);
  if (r.startsWith("ui.apps.structure")) continue;
  let root;
  try { root = parseXml(readFileSync(f, "utf8")); } catch { continue; }
  if (!root || root.attrs["jcr:primaryType"] !== "cq:Component") continue;
  const resourceType = appsRe.exec(f)[1];
  const folder = posix.dirname(r);
  const name = resourceType.split("/").pop();
  const identity = { kind: "repository-declaration", repoId, filePath: folder, exportName: root.attrs["jcr:title"] || name };
  components.set(resourceType, {
    resourceType, identity, id: componentKey(identity), superType: root.attrs["sling:resourceSuperType"] ?? null,
    group: root.attrs.componentGroup ?? null, declared: readDialog(join(posix.dirname(f), "_cq_dialog", ".content.xml")),
    definitionLine: root.line, definitionColumn: root.column, uses: [],
  });
}
function readDialog(path) {
  if (!existsSync(path)) return null;
  let root; try { root = parseXml(readFileSync(path, "utf8")); } catch { return null; }
  const props = {};
  const visit = (el) => {
    const n = el.attrs.name;
    if (n?.startsWith("./") && !n.includes("@")) {
      const key = n.slice(2);
      const p = {};
      if (el.attrs.required === "{Boolean}true") p.required = true;
      if (el.attrs.value !== undefined) p.default = typed(el.attrs.value).value ?? null;
      props[key] = p;
    }
    el.children.forEach(visit);
  };
  visit(root);
  return Object.keys(props).length ? { props, hasRest: true } : null; // hasRest: proxies inherit Core Components' dialog fields
}

// ---- 2. packages: Core Components, version from the pom ----
const pom = existsSync(join(repo, "pom.xml")) ? readFileSync(join(repo, "pom.xml"), "utf8") : "";
const coreVersion = /<core\.wcm\.components\.version>([^<]+)</.exec(pom)?.[1] ?? null;
const CORE_PKG = "com.adobe.cq/core.wcm.components";
const packageComponents = new Map();
function coreComponent(resourceType) {
  // core/wcm/components/teaser/v2/teaser -> export "teaser/v2"
  const m = /^core\/wcm\/components\/(.+)\/(v\d+)\/[^/]+$/.exec(resourceType);
  if (!m) return null;
  const exportName = `${m[1]}/${m[2]}`;
  if (!packageComponents.has(exportName)) {
    const identity = { kind: "package-export", packageName: CORE_PKG, publicEntry: "", exportName };
    packageComponents.set(exportName, { resourceType, identity, id: componentKey(identity), uses: [] });
  }
  return packageComponents.get(exportName);
}
const resolve = (rt) => (rt ? components.get(rt) ?? (rt.startsWith("core/wcm/components/") ? coreComponent(rt) : null) : null);
for (const c of components.values()) if (c.superType) resolve(c.superType); // register Core Components the site proxies

// ---- 3. uses in content: every node with sling:resourceType that resolves to a component ----
const occurrences = [];
const unresolvedTypes = new Map();
const contentFiles = xmlFiles.filter((f) => f.includes("/jcr_root/content/") || f.includes("/jcr_root/conf/"));
for (const f of contentFiles) {
  let root; try { root = parseXml(readFileSync(f, "utf8")); } catch { continue; }
  if (!root) continue;
  const r = rel(f);
  const visit = (el, owner) => {
    const rt = el.attrs["sling:resourceType"];
    const comp = resolve(rt);
    let nextOwner = owner;
    if (comp) {
      const props = {};
      for (const [k, v] of Object.entries(el.attrs)) if (!RESERVED.test(k)) props[k] = propValue(v);
      const occ = { occurrenceId: `${r}:${el.line}:${el.column}`, resolution: { status: "resolved", componentId: comp.id }, filePath: r, line: el.line, column: el.column, credit: { kind: "render" }, trace: [], props };
      if (owner) occ.ownerComponentId = owner;
      occurrences.push(occ); comp.uses.push(occ);
      nextOwner = comp.id;
    } else if (rt?.includes("/components/") && !rt.startsWith("wcm/") && !rt.startsWith("cq/") && !rt.startsWith("foundation/")) {
      unresolvedTypes.set(rt, (unresolvedTypes.get(rt) ?? 0) + 1);
    }
    for (const ch of el.children) visit(ch, nextOwner);
  };
  visit(root, undefined);
}

// ---- 4. uses in code: data-sly-resource includes with a resourceType, in HTL ----
const htlFiles = files.filter((f) => f.endsWith(".html") && f.includes("/jcr_root/apps/"));
for (const f of htlFiles) {
  const src = readFileSync(f, "utf8");
  if (!src.includes("data-sly-")) continue;
  const r = rel(f);
  const ownerRt = /\/jcr_root\/apps\/(.+)\/[^/]+\.html$/.exec(f)?.[1];
  const owner = components.get(ownerRt);
  const re = /resourceType\s*=\s*'([^']+)'/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const comp = resolve(m[1]);
    if (!comp) continue;
    const before = src.slice(0, m.index); const line = before.split("\n").length; const column = m.index - before.lastIndexOf("\n");
    const occ = { occurrenceId: `${r}:${line}:${column}`, resolution: { status: "resolved", componentId: comp.id }, filePath: r, line, column, credit: { kind: "render" }, trace: [], props: {} };
    if (owner) occ.ownerComponentId = owner.id;
    occurrences.push(occ); comp.uses.push(occ);
  }
}

// ---- 5. roll up into Scout components ----
const TOP = 25;
function rollup(c, framework, extra) {
  const uses = c.uses;
  const propNames = new Set(uses.flatMap((u) => Object.keys(u.props)));
  const props = {};
  for (const name of propNames) {
    const buckets = new Map(); let dynamic = 0; let omitted = 0;
    for (const u of uses) {
      const pv = u.props[name];
      if (!pv) { omitted++; continue; }
      if (pv.tier === "dynamic") { dynamic++; continue; }
      const key = JSON.stringify("valueSet" in pv ? { valueSet: pv.valueSet } : { value: pv.value });
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
    const sorted = [...buckets].sort((a, b) => b[1] - a[1]);
    const values = sorted.slice(0, TOP).map(([k, count]) => ({ provenance: "written", ...JSON.parse(k), count }));
    const d = { values, dynamic, omitted };
    if (sorted.length > TOP) d.truncated = sorted.slice(TOP).reduce((n, [, c]) => n + c, 0);
    props[name] = d;
  }
  const rendersByCount = {};
  const renderedByCount = {};
  for (const o of occurrences) if (o.ownerComponentId === c.id) rendersByCount[o.resolution.componentId] = (rendersByCount[o.resolution.componentId] ?? 0) + 1;
  for (const u of uses) if (u.ownerComponentId) renderedByCount[u.ownerComponentId] = (renderedByCount[u.ownerComponentId] ?? 0) + 1;
  const isRootCount = uses.filter((u) => !u.ownerComponentId).length;
  return {
    id: c.id, identity: c.identity, framework,
    stats: { occurrenceCount: uses.length, fileCount: new Set(uses.map((u) => u.filePath)).size },
    usage: uses.length ? "direct" : "none", props,
    composition: { rendersByCount, renderedByCount, isRootCount, isLeafCount: Object.keys(rendersByCount).length ? 0 : uses.length },
    ...extra,
  };
}
const outComponents = [
  ...[...components.values()].map((c) => rollup(c, "htl", { ...(c.declared ? { declared: c.declared } : {}), definition: { line: c.definitionLine, column: c.definitionColumn }, version: null })),
  // Core Components reached only through the site's proxies would read as unused; keep the ones used directly.
  ...[...packageComponents.values()].filter((c) => c.uses.length).map((c) => rollup(c, "htl", { version: coreVersion })),
];

const [commit, committedAt] = execFileSync("git", ["-C", repo, "log", "-1", "--format=%H %cI"], { encoding: "utf8" }).trim().split(" ");
const artifact = {
  meta: {
    schemaVersion: SCHEMA_VERSION, scannerName: "scout-aem-spike", scannerVersion: "0.0.0-spike",
    scanId: `aem-spike-${commit.slice(0, 7)}`, scannedAt: new Date().toISOString(),
    repo: { id: repoId, gitRemote: execFileSync("git", ["-C", repo, "remote", "get-url", "origin"], { encoding: "utf8" }).trim(), commit, committedAt, initialCommit: null, branch: "main" },
  },
  components: outComponents, occurrences, diagnostics: [],
};
const v = validateArtifact(artifact);
if (!v.ok) { console.error(JSON.stringify(v).slice(0, 2000)); process.exit(1); }
const { writeFileSync } = await import("node:fs");
writeFileSync(out, JSON.stringify(artifact, null, 1));
const top = outComponents.filter((c) => c.stats.occurrenceCount).sort((a, b) => b.stats.occurrenceCount - a.stats.occurrenceCount);
console.log(`components ${outComponents.length} (${components.size} site, ${packageComponents.size} Core Components @ ${coreVersion}) · uses ${occurrences.length} · used ${top.length}`);
for (const c of top.slice(0, 12)) console.log(`  ${c.identity.exportName.padEnd(28)} ${String(c.stats.occurrenceCount).padStart(5)} uses in ${c.stats.fileCount} files · props ${Object.keys(c.props).length}${c.declared ? ` · dialog ${Object.keys(c.declared.props).length}` : ""}`);
console.log("unresolved component types:", [...unresolvedTypes].sort((a, b) => b[1] - a[1]).slice(0, 8));
