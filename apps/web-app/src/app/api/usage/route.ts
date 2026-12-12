import { NextResponse } from "next/server";
import { can } from "@/lib/access";
import { identify } from "@/lib/identity";
import { clientKey, logRateLimitRejection, rateLimit } from "@/lib/rate-limit";
import { readModelPage } from "@/lib/read-model-page";
import { getStorage } from "@/lib/storage";
import { readUsageFile, TooManyPackagesError } from "@/lib/usage-export";

const LIMIT = 30;
const WINDOW_MS = 600_000;

/**
 * GET /api/usage?package=<glob>[&repos=1]: how products use the packages the glob names, as the usage file a design
 * system's Storybook reads (`scout export --usage`). Read only. A CLI session (`Authorization: Bearer`) or a browser
 * that may view the dashboard can read it; a repo upload token can't. Repo names only with `repos=1`.
 *
 * The middleware leaves this path to the route, as it does `/api/scans`, so a CLI bearer isn't sent to the login page.
 */
export async function GET(req: Request) {
  const bearer = req.headers.get("authorization");
  const identity = await identify(bearer === null ? { browser: true } : { bearer });
  if (identity === null) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  if (!can(identity, "view")) return NextResponse.json({ error: "Upload tokens can't read usage. Sign in with scout auth login." }, { status: 403 });

  const key = `usage:${identity.kind === "person" ? identity.userId : clientKey(req)}`;
  const limited = rateLimit(key, LIMIT, WINDOW_MS);
  if (!limited.ok) {
    logRateLimitRejection("/api/usage", key);
    return NextResponse.json({ error: "Too many usage exports; try again shortly." }, { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } });
  }

  const url = new URL(req.url);
  const glob = url.searchParams.get("package")?.trim() ?? "";
  if (!glob || glob === "*") return NextResponse.json({ error: "package is required, for example package=@acme/ui-*" }, { status: 400 });
  const includeRepos = url.searchParams.get("repos") === "1";

  try {
    const page = await readModelPage(getStorage(), (snapshot) => readUsageFile(snapshot, { glob, includeRepos, source: url.origin }));
    if (page.state !== "ready") return NextResponse.json(page, { status: 503, headers: { "Retry-After": "30" } });
    return NextResponse.json(page.value, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof TooManyPackagesError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
