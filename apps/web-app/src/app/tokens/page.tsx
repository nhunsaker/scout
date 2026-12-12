import { getStorage } from "@/lib/storage";
import { readModelPage } from "@/lib/read-model-page";
import { ReadModelState } from "@/components/read-model-state";
import { PreviewGate } from "@/components/tokens/preview-gate";
import { TokensExplorer } from "@/components/tokens/tokens-explorer";

export const dynamic = "force-dynamic"; // always re-read storage
export const metadata = { title: "Tokens" };

/** Design tokens (preview): shown only when the `tokens` preview flag is on in this browser. */
export default async function TokensPage() {
  const page = await readModelPage(getStorage(), snapshot => snapshot.listTokens());
  return (
    <PreviewGate flag="tokens" title="Tokens">
      {page.state !== "ready" ? <ReadModelState {...page} heading={{ title: "Tokens" }} /> : <TokensExplorer repos={page.value} />}
    </PreviewGate>
  );
}
