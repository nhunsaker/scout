"use client";
import { FlaskConical } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { type Flag, useFlag } from "@/lib/flags";

/**
 * Shows a preview screen only when its flag is on in this browser. Renders
 * nothing until the flag has been read, so the screen never flashes.
 */
export function PreviewGate({ flag, title, children }: { flag: Flag; title: string; children: React.ReactNode }) {
  const on = useFlag(flag);
  if (on === undefined) return null;
  if (!on) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-semibold tracking-display">{title}</h1>
        <EmptyState
          icon={<FlaskConical className="size-6" />}
          title={`${title} is a preview feature.`}
          description={`To try it in this browser, open this page with ?flags=${flag} at the end of the address. Open it with ?flags=-${flag} to hide it again.`}
        />
      </div>
    );
  }
  return <>{children}</>;
}
