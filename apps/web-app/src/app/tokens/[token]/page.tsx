import { getStorage } from "@/lib/storage";
import { readModelPage } from "@/lib/read-model-page";
import { ReadModelState } from "@/components/read-model-state";
import { PreviewGate } from "@/components/tokens/preview-gate";
import { TokenPage } from "@/components/tokens/token-page";

export const dynamic = "force-dynamic"; // always re-read storage

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }) {
  return { title: decodeURIComponent((await params).token) };
}

/** One token (design tokens preview): how it resolves, which components use it, and the values that match it. */
export default async function Page({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ set?: string }> }) {
  const token = decodeURIComponent((await params).token);
  const { set } = await searchParams;
  const page = await readModelPage(getStorage(), snapshot => snapshot.listTokens());
  return (
    <PreviewGate flag="tokens" title={token}>
      {page.state !== "ready" ? <ReadModelState {...page} heading={{ title: token }} /> : <TokenPage repos={page.value} token={token} setId={set ?? ""} />}
    </PreviewGate>
  );
}
