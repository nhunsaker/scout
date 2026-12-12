import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Component, Occurrence } from "@scoutui/scan-format";
import { PostgresDriver, type StorageDriver, type UsageExportFile } from "@scoutui/web-shared";
import { artifact, component, packageExport, resolvedAt, tag } from "../../../../packages/web-shared/tests/helpers/builders.ts";
import type { Identity } from "../../src/lib/access.ts";
import { resetRateLimitState } from "../../src/lib/rate-limit.ts";
import { publishScan } from "../../src/lib/scan-projection.ts";
import { withReadModelDatabase } from "../helpers/read-model-db.ts";

const { DATABASE_URL: databaseUrl } = process.env;

let driver: StorageDriver;
let database: Pool;
let caller: Identity | null = { kind: "person", userId: "ds", email: "ds@example.com", name: null, role: "viewer", roleSource: "people" };
const seen: unknown[] = [];
vi.mock("@/lib/storage", () => ({ getStorage: () => driver }));
vi.mock("@/db/client", () => ({ getPool: () => database }));
vi.mock("@/lib/identity", () => ({
  identify: async (c: unknown) => {
    seen.push(c);
    return caller;
  },
}));

const { GET } = await import("@/app/api/usage/route");

/** One repo's scan using the button: the React wrapper in `shop/web`, the custom element in `help/site`. */
function scan(repoId: string, scanId: string, at: string, version: string, kind: "react" | "element", uses: number) {
  const props: Component["props"] = {
    variant: { values: [{ provenance: "written", value: "primary", count: uses - 1 }, { provenance: "written", value: "ghost", count: 1 }], dynamic: 0, omitted: 0 },
    label: { values: [{ provenance: "written", value: "Buy now", count: uses }], dynamic: 0, omitted: 0 },
  };
  const button =
    kind === "react"
      ? component(packageExport("@ds/button", "DsButton"), { version, usage: "direct", props })
      : component(tag("ds-button"), {
          version,
          usage: "direct",
          props,
          attribution: { status: "resolved", target: { kind: "package", packageName: "@ds/button" }, confidence: "observed", evidence: [] },
        });
  const occurrences: Occurrence[] = Array.from({ length: uses }, (_, i) =>
    resolvedAt(button, "src/page.tsx", i + 1, {
      occurrenceId: `use-${i}`,
      props: { variant: { tier: "written", value: i === 0 ? "ghost" : "primary" }, label: { tier: "written", value: "Buy now" } },
      trace: kind === "react" ? [{ kind: "import", specifier: "@ds/button", name: "DsButton" }] : [{ kind: "tag", written: "ds-button" }],
    }),
  );
  const result = artifact({ repoId, scanId, scannedAt: at, components: [button], occurrences });
  result.meta.repo.branch = "main";
  result.meta.repo.commit = scanId;
  return result;
}

async function seed(pool: Pool) {
  for (const a of [
    scan("shop/web", "web-1", "2026-10-01T00:00:00Z", "1.2.0", "react", 2),
    scan("shop/web", "web-2", "2026-11-01T00:00:00Z", "1.2.0", "react", 3),
    scan("help/site", "site-1", "2026-11-15T00:00:00Z", "1.3.0", "element", 2),
  ]) await publishScan(pool, a, { uploadedByUserId: null });
  driver = new PostgresDriver(pool);
  database = pool;
  await driver.createGovernance({ grain: "package", targetPackage: "@ds/button", targetExport: null, disposition: { kind: "retired", reason: "Use a native button" } });
}

const request = (query: string, headers: Record<string, string> = {}) => new Request(`http://scout.test/api/usage${query}`, { headers });

afterEach(() => {
  caller = { kind: "person", userId: "ds", email: "ds@example.com", name: null, role: "viewer", roleSource: "people" };
  seen.length = 0;
  resetRateLimitState();
});

describe.skipIf(!databaseUrl)("GET /api/usage", () => {
  it("returns one entry per component across repos, from a CLI session, with counts only", async () => {
    await withReadModelDatabase(async (pool) => {
      await seed(pool);
      const res = await GET(request("?package=%40ds%2F*", { authorization: "Bearer scout_u_x" }));
      expect(res.status).toBe(200);
      expect(seen).toEqual([{ bearer: "Bearer scout_u_x" }]);
      const file = (await res.json()) as UsageExportFile;
      expect(file).toMatchObject({ format: "scout-usage/1", packages: "@ds/*", repoNames: false, source: "http://scout.test" });
      expect(file.components).toHaveLength(1);
      const [button] = file.components;
      expect(button).toMatchObject({
        package: "@ds/button",
        tag: "ds-button",
        names: ["DsButton", "ds-button"],
        uses: 5,
        repos: 2,
        newestVersion: "1.3.0",
        reposBehind: 1,
        deprecation: { kind: "retired", reason: "Use a native button" },
      });
      expect(button?.props.find((p) => p.name === "variant")?.values).toEqual([{ value: "primary", count: 3 }, { value: "ghost", count: 2 }]);
      expect(button?.props.find((p) => p.name === "label")?.values).toEqual([{ value: "other", count: 5 }]);
      expect(button?.combinations).toEqual([{ props: { variant: "primary" }, count: 3 }, { props: { variant: "ghost" }, count: 2 }]);
      expect(button?.trend).toEqual([{ month: "2026-10", uses: 2 }, { month: "2026-11", uses: 5 }]);
      const text = JSON.stringify(file);
      for (const secret of ["shop/web", "help/site", "src/page.tsx", "web-2", "Buy now"]) expect(text).not.toContain(secret);
    });
  });

  it("adds repo names with repos=1", async () => {
    await withReadModelDatabase(async (pool) => {
      await seed(pool);
      const file = (await (await GET(request("?package=%40ds%2Fbutton&repos=1"))).json()) as UsageExportFile;
      expect(seen).toEqual([{ browser: true }]);
      expect(file.components[0]?.repoNames).toEqual(["help/site", "shop/web"]);
      expect(file.components[0]?.versions).toEqual([{ version: "1.3.0", repos: 1, repoNames: ["help/site"] }, { version: "1.2.0", repos: 1, repoNames: ["shop/web"] }]);
    });
  });

  it("refuses nobody, a repo upload token, and a missing or match-everything pattern", async () => {
    await withReadModelDatabase(async (pool) => {
      await seed(pool);
      caller = null;
      expect((await GET(request("?package=%40ds%2F*"))).status).toBe(401);
      caller = { kind: "repo-token", repoId: "shop/web" };
      expect((await GET(request("?package=%40ds%2F*", { authorization: "Bearer scout_r_x" }))).status).toBe(403);
      caller = { kind: "guest" };
      expect((await GET(request("?package=%40ds%2F*"))).status).toBe(200);
      expect((await GET(request(""))).status).toBe(400);
      expect((await GET(request("?package=*"))).status).toBe(400);
    });
  });

  it("returns no components for a pattern that matches no package", async () => {
    await withReadModelDatabase(async (pool) => {
      await seed(pool);
      const file = (await (await GET(request("?package=%40other%2F*"))).json()) as UsageExportFile;
      expect(file.components).toEqual([]);
    });
  });
});
