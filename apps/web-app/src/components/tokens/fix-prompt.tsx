"use client";
/**
 * "Copy fix prompt" (FigJam "fix with an agent"): copies a prompt for the
 * team's coding agent straight away, with a short confirmation, and a Preview
 * beside it. One prompt per repo; with problems in several repos it copies the
 * first repo's and says so. Scout writes the prompt only.
 */
import { useEffect, useState } from "react";
import { Copy, Eye } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fixPrompts, type MergedSet, type Problem } from "@/lib/tokens-model";
import { cn } from "@/lib/utils";

type Props = { set: MergedSet; problems: Problem[]; commits: Map<string, string | undefined>; label?: string; primary?: boolean; preview?: boolean };

export function CopyFixPrompt({ set, problems, commits, label = "Copy fix prompt", primary = false, preview = true }: Props) {
  const [toast, setToast] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);
  if (!problems.some((p) => p.kind !== "no-token")) return null;
  const prompts = fixPrompts(problems, { setName: set.name, ...(set.versions[0] ? { version: set.versions[0] } : {}), commits });
  const first = prompts[0];
  if (!first) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(first.text);
      const more = prompts.length > 1 ? ` These problems span ${prompts.length} repos; this one is for ${first.repo}.` : "";
      setToast(`Copied: a fix prompt for ${first.problems} ${first.problems === 1 ? "problem" : "problems"}, ${first.places} ${first.places === 1 ? "place" : "places"}. Paste it into your coding agent.${more}`);
    } catch {
      setOpen(true);
    }
  };

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={copy}
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium",
          primary ? "border-foreground bg-foreground text-background hover:opacity-90" : "border-border bg-background hover:bg-muted",
        )}
      >
        <Copy aria-hidden className="size-3.5" />
        {label}
      </button>
      {preview ? (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground">
          <Eye aria-hidden className="size-3.5" />
          Preview
        </button>
      ) : null}
      {toast ? (
        <output className="fixed bottom-6 left-1/2 z-50 max-w-xl -translate-x-1/2 rounded-lg bg-foreground px-4 py-3 text-sm text-background shadow-lg">{toast}</output>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85vh] w-full max-w-3xl flex-col gap-3">
          <DialogTitle>Fix prompt for {first.repo}</DialogTitle>
          <DialogDescription>Paste it into your coding agent (Claude Code, Copilot, Cursor). Scout doesn't change any code itself.</DialogDescription>
          <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed">{first.text}</pre>
          {prompts.length > 1 ? <p className="text-xs text-muted-foreground">There are problems in {prompts.length - 1} more {prompts.length === 2 ? "repo" : "repos"}; filter by repo to copy theirs.</p> : null}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await copy();
                setOpen(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background"
            >
              <Copy aria-hidden className="size-3.5" />
              Copy prompt
            </button>
            <DialogClose className="rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">Close</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </span>
  );
}

/** A severity label: a word and a colour, so it reads without colour too. */
export function SeverityLabel({ severity }: { severity: Problem["severity"] }) {
  const label = severity === 1 ? "Will break" : severity >= 5 ? "Review" : "Fix";
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
        severity === 1 ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" : severity >= 5 ? "bg-muted text-muted-foreground" : "bg-status-warn-tint text-status-warn-text",
      )}
    >
      {label}
    </span>
  );
}
