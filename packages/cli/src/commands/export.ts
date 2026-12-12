import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { getStoredSession, NoHostError, NotSignedInError, resolveHost } from "../auth/session.js";
import { loadStore } from "../auth/store.js";
import { CliError } from "../cli/parse.js";
import { ConfigError, loadConfig } from "../config/loader.js";
import { Logger } from "../util/log.js";

export type ExportUsageOptions = {
  packageGlob: string;
  out: string;
  includeRepos: boolean;
  host?: string | undefined;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  storeFilePath?: string;
  fetch?: typeof fetch;
  log?: Logger;
};

type UsageSummary = { format?: unknown; components?: { uses?: unknown }[] };

/**
 * `scout export --usage`: fetch how products use the design system's packages from the dashboard, in one request, and
 * write the usage file its Storybook reads (`scout-usage.json`, served from the Storybook's static files).
 */
export async function runExportUsage(opts: ExportUsageOptions): Promise<number> {
  const log = opts.log ?? new Logger();
  const cwd = opts.cwd ?? process.cwd();
  if (!opts.packageGlob.trim() || opts.packageGlob.trim() === "*") {
    throw new CliError("--package is required, for example --package '@acme/ui-*'.");
  }
  let configHost: string | undefined;
  try {
    configHost = (await loadConfig(resolve(cwd, "scout.config.json"))).host;
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    if (e.code === "CONFIG_INVALID") throw new CliError(e.message, 2, e.detail !== undefined ? { detail: e.detail } : {});
  }
  const store = await loadStore(opts.storeFilePath);
  let base: string;
  try {
    base = resolveHost({ flagHost: opts.host, configHost, env: opts.env ?? process.env, store });
  } catch (e) {
    if (e instanceof NoHostError) throw new CliError("No dashboard to read from. Run scout auth login --host <url> first, or pass --host.", 1);
    throw e;
  }
  let token: string;
  try {
    token = (await getStoredSession(base, opts.storeFilePath !== undefined ? { filePath: opts.storeFilePath } : {})).token;
  } catch (e) {
    if (e instanceof NotSignedInError) throw new CliError(`Not signed in to ${base}. Run scout auth login --host ${base} first.`, 1);
    throw e;
  }

  const url = new URL("/api/usage", base);
  url.searchParams.set("package", opts.packageGlob.trim());
  if (opts.includeRepos) url.searchParams.set("repos", "1");
  const doFetch = opts.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  } catch (e) {
    throw new CliError(`Couldn't reach ${base}. Check your connection and try again.`, 1, { cause: e });
  }
  const text = await res.text();
  if (res.status === 401) throw new CliError(`Your session for ${base} has ended. Run scout auth login --host ${base} again.`, 1);
  if (!res.ok) {
    let message = text.slice(0, 300);
    try {
      const body = JSON.parse(text) as { error?: unknown; state?: unknown };
      message = typeof body.error === "string" ? body.error : body.state === "preparing" ? "the dashboard is still preparing its data; try again in a minute" : message;
    } catch {
      // Not JSON: keep the start of the body.
    }
    throw new CliError(`Couldn't export usage from ${base}: ${message}`, 1, { detail: `HTTP ${res.status} from ${url.pathname}` });
  }
  let body: UsageSummary;
  try {
    body = JSON.parse(text) as UsageSummary;
  } catch (e) {
    throw new CliError(`Couldn't export usage: ${base} sent a reply that isn't JSON.`, 1, { cause: e });
  }
  if (typeof body.format !== "string" || !body.format.startsWith("scout-usage/") || !Array.isArray(body.components)) {
    throw new CliError(`Couldn't export usage: ${base} doesn't serve the usage export. Update the dashboard.`, 1);
  }
  const out = resolve(cwd, opts.out);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(body, null, 1)}\n`);
  const uses = body.components.reduce((n, c) => n + (typeof c.uses === "number" ? c.uses : 0), 0);
  if (body.components.length === 0) log.warn(`No components matched ${opts.packageGlob} on ${base}. Check the package pattern.`);
  log.success(`Wrote ${opts.out}: ${body.components.length} components, ${uses} uses${opts.includeRepos ? ", with repo names" : ""}.`);
  return 0;
}
