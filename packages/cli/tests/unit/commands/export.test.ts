import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliError } from "../../../src/cli/parse.js";
import { runExportUsage } from "../../../src/commands/export.js";
import { Logger } from "../../../src/util/log.js";

const BASE = "https://scout.example";
let dir: string;
let storeFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "scout-export-"));
  storeFile = join(dir, "hosts.json");
  // The token sits in the file, so the system keychain is never read.
  await writeFile(storeFile, JSON.stringify({ default: BASE, hosts: { [BASE]: { token: "scout_u_test", userEmail: "ds@example.com" } } }));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const usageFile = { format: "scout-usage/1", builtAt: "2026-12-12T00:00:00Z", source: BASE, packages: "@ds/*", repoNames: false, components: [{ tag: "ds-button", uses: 6 }, { tag: "ds-tag", uses: 4 }] };

function reply(status: number, body: unknown): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function run(over: Partial<Parameters<typeof runExportUsage>[0]> = {}, fetchImpl = vi.fn(async () => reply(200, usageFile))) {
  const log = new Logger({ quiet: true });
  return {
    fetchImpl,
    result: runExportUsage({ packageGlob: "@ds/*", out: "static/scout-usage.json", includeRepos: false, cwd: dir, env: {}, storeFilePath: storeFile, fetch: fetchImpl as unknown as typeof fetch, log, ...over }),
  };
}

describe("scout export --usage", () => {
  it("reads the usage in one request with the stored session, and writes the file", async () => {
    const { fetchImpl, result } = run();
    expect(await result).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe(`${BASE}/api/usage?package=%40ds%2F*`);
    expect((init.headers as { Authorization: string }).Authorization).toBe("Bearer scout_u_test");
    expect(JSON.parse(await readFile(join(dir, "static/scout-usage.json"), "utf8"))).toEqual(usageFile);
  });

  it("asks for repo names only with --include-repos", async () => {
    const { fetchImpl, result } = run({ includeRepos: true });
    await result;
    expect(String((fetchImpl.mock.calls[0] as unknown as [URL])[0])).toContain("repos=1");
  });

  it("refuses a missing or match-everything package pattern", async () => {
    await expect(run({ packageGlob: "*" }).result).rejects.toThrow(/--package is required/);
    await expect(run({ packageGlob: " " }).result).rejects.toBeInstanceOf(CliError);
  });

  it("says to sign in when there's no session for the dashboard", async () => {
    await expect(run({ host: "https://other.example" }).result).rejects.toThrow(/Not signed in to https:\/\/other.example/);
  });

  it("says to sign in again when the dashboard rejects the session", async () => {
    await expect(run({}, vi.fn(async () => reply(401, { error: "not_authenticated" }))).result).rejects.toThrow(/session for https:\/\/scout.example has ended/);
  });

  it("passes on the dashboard's error, and writes nothing", async () => {
    await expect(run({}, vi.fn(async () => reply(400, { error: "The package pattern matches 900 packages" }))).result).rejects.toThrow(/matches 900 packages/);
    await expect(readFile(join(dir, "static/scout-usage.json"), "utf8")).rejects.toThrow();
  });

  it("refuses a reply that isn't a usage file, as from an older dashboard", async () => {
    await expect(run({}, vi.fn(async () => reply(200, "<html>login</html>"))).result).rejects.toThrow(/isn't JSON/);
    await expect(run({}, vi.fn(async () => reply(200, { repos: [] }))).result).rejects.toThrow(/doesn't serve the usage export/);
  });
});
