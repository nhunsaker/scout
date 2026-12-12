import {
  buildUsageFile,
  packageGlobMatcher,
  type ScanSummary,
  type StorageDriver,
  type UsageExportFile,
  type UsageExportPackageInput,
  type UsageExportRepoInput,
} from "@scoutui/web-shared";
import { componentHistory } from "@/lib/component-panel";

/** The most packages one request reads; a broader glob is refused rather than read slowly. */
export const USAGE_PACKAGE_LIMIT = 200;

export class TooManyPackagesError extends Error {
  constructor(readonly count: number) {
    super(`The package pattern matches ${count} packages; narrow it to ${USAGE_PACKAGE_LIMIT} or fewer.`);
  }
}

/**
 * The usage file for the packages `glob` matches, read through one snapshot: each package's components, and for each
 * repo using a component, its latest scan's props, its uses' props and its history.
 */
export async function readUsageFile(
  snapshot: StorageDriver,
  opts: { glob: string; includeRepos: boolean; source: string; now?: Date },
): Promise<UsageExportFile> {
  const matches = packageGlobMatcher(opts.glob);
  const names = (await snapshot.listPackages()).map((p) => p.packageName).filter(matches).sort();
  if (names.length > USAGE_PACKAGE_LIMIT) throw new TooManyPackagesError(names.length);
  const scans = new Map<string, Promise<ScanSummary[]>>();
  const scansOf = (repoId: string) => {
    if (!scans.has(repoId)) scans.set(repoId, snapshot.listScans(repoId));
    return scans.get(repoId) as Promise<ScanSummary[]>;
  };
  const packages: UsageExportPackageInput[] = [];
  for (const packageName of names) {
    const pkg = await snapshot.getPackage(packageName);
    if (!pkg) continue;
    const repoIds = [...new Set(pkg.cells.map((c) => c.repoId))];
    const components: UsageExportPackageInput["components"] = [];
    for (const row of pkg.components) {
      const repos: UsageExportRepoInput[] = [];
      for (const repoId of repoIds) {
        const head = await snapshot.getComponentDetailHead(repoId, row.componentId);
        if (!head) continue;
        const [occurrences, digests, repoScans] = await Promise.all([
          snapshot.getComponentUsage(repoId, row.componentId),
          snapshot.listScanDigests(repoId, { componentIds: [row.componentId] }),
          scansOf(repoId),
        ]);
        const latest = repoScans.find((s) => s.ready)?.scanId;
        repos.push({
          repoId,
          head,
          uses: occurrences.map((o) => o.props),
          history: latest ? componentHistory(repoScans, digests, latest) : [],
        });
      }
      components.push({ row, repos });
    }
    packages.push({ packageName, cells: pkg.cells, components });
  }
  return buildUsageFile({
    packages,
    governance: await snapshot.listGovernance(),
    packageGlob: opts.glob,
    source: opts.source,
    builtAt: (opts.now ?? new Date()).toISOString(),
    includeRepos: opts.includeRepos,
  });
}
