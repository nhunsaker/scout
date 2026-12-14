# AEM spike: see AEM components in Scout

Research code from 2026-12-13, not part of Scout's scanner. It checks whether Adobe Experience Manager (AEM) projects
map onto Scout's model before a real framework adapter is built.

`read-aem.mjs` reads an AEM project from git and writes a standard Scout scan file:

| AEM | Scout |
|---|---|
| A component folder under `jcr_root/apps/**/components` | A component: `repository-declaration` identity (the folder as `filePath`), framework `htl` |
| `_cq_dialog` fields | Declared props |
| A content node with `sling:resourceType` (exported pages, templates) | A use, with the node's properties as prop values and the enclosing component node as owner |
| `data-sly-resource … resourceType='…'` in HTL | A use in code |
| Core Components referenced directly | Package components of `com.adobe.cq/core.wcm.components`, at the version in `pom.xml` |

No scan-format change is needed. On Adobe's WKND sample site (`adobe/aem-guides-wknd`, MIT) it finds 45 site
components and 2,371 uses from the sample pages.

## Run it
```sh
yarn workspace @scoutui/scan-format build
git clone --depth 1 https://github.com/adobe/aem-guides-wknd.git /tmp/wknd
node scripts/aem-spike/read-aem.mjs /tmp/wknd adobe/aem-guides-wknd /tmp/wknd-scan.json

# view it in a local dashboard
createdb scout_aem_spike
(cd apps/web-app && DATABASE_URL=postgres://localhost/scout_aem_spike yarn db:migrate)
(cd apps/web-app && ../../node_modules/.bin/tsx --tsconfig tsconfig.json scripts/aem-spike-publish.mts /tmp/wknd-scan.json postgres://localhost/scout_aem_spike)
(cd apps/web-app && DATABASE_URL=postgres://localhost/scout_aem_spike SCOUTUI_GUEST_VIEW=true yarn dev -p 3312)
```
The dashboard also needs the usual `apps/web-app/.env.local` (see `.env.local.example`).

## Known gaps
- **Proxies aren't linked.** Site components are proxies of Core Components (`sling:resourceSuperType`), but Scout
  has no "proxy of" link, so Core Components reached only through proxies are left out.
- **Few declared props.** Most site components inherit Core Components' dialogs, which aren't in the repo.
- **Long copy is hidden.** Rich text and copy over 80 characters are recorded as dynamic, not as values.
- **Content only from git.** Projects that don't export authored content to git show template and code uses only.
