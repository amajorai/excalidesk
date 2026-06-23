import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { History, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import * as sounds from "@/lib/sounds";
import {
  type RevisionMeta,
  useRevisionStore,
} from "@/stores/use-revision-store";

interface RevisionsPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The project whose revisions are listed. */
  projectId: string;
  /**
   * Restore a revision into the live canvas. Wired by ProjectEditor to its
   * `handleRestoreRevision`. Returns true on success.
   */
  onRestore: (revisionId: string) => Promise<boolean>;
}

/**
 * Lists a project's saved revisions (newest first) and restores the chosen one
 * into the live canvas. Replaces the former `window.__restoreRevision_{id}`
 * seam: restore is threaded entirely through React via the `onRestore` prop.
 */
export function RevisionsPanel({
  open,
  onOpenChange,
  projectId,
  onRestore,
}: RevisionsPanelProps) {
  const revisions = useRevisionStore((s) => s.revisions);
  const isLoading = useRevisionStore((s) => s.isLoading);
  const loadRevisions = useRevisionStore((s) => s.loadRevisions);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // The store's `revisions` array is a single global list, so refresh it for
  // this project whenever the panel opens (or the project changes).
  useEffect(() => {
    if (open) {
      void loadRevisions(projectId);
    }
  }, [open, projectId, loadRevisions]);

  const handleRestore = useCallback(
    async (revisionId: string) => {
      setRestoringId(revisionId);
      try {
        const ok = await onRestore(revisionId);
        if (ok) {
          sounds.click();
          onOpenChange(false);
        }
      } finally {
        setRestoringId(null);
      }
    },
    [onRestore, onOpenChange]
  );

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4" />
            Revision history
          </DialogTitle>
          <DialogDescription>
            Restore a previous version of this drawing into the canvas.
          </DialogDescription>
        </DialogHeader>

        <RevisionsBody
          isLoading={isLoading}
          onRestore={handleRestore}
          restoringId={restoringId}
          revisions={revisions}
        />
      </DialogContent>
    </Dialog>
  );
}

interface RevisionsBodyProps {
  isLoading: boolean;
  revisions: RevisionMeta[];
  restoringId: string | null;
  onRestore: (revisionId: string) => void;
}

/**
 * Renders one of three states (loading, empty, list) using early returns to
 * keep the parent free of nested ternaries.
 */
function RevisionsBody({
  isLoading,
  revisions,
  restoringId,
  onRestore,
}: RevisionsBodyProps) {
  if (isLoading && revisions.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground text-sm">
        <Loader2 className="size-4 animate-spin" />
        Loading revisions...
      </div>
    );
  }

  if (revisions.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground text-sm">
        <History className="size-6 opacity-50" />
        <p>No revisions yet</p>
        <p className="text-xs">
          Revisions are captured automatically as you edit.
        </p>
      </div>
    );
  }

  return (
    <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
      {revisions.map((revision) => {
        const isRestoring = restoringId === revision.id;
        return (
          <li key={revision.id}>
            <button
              className="flex w-full items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2 text-left transition-colors hover:bg-muted disabled:opacity-60"
              disabled={restoringId !== null}
              onClick={() => onRestore(revision.id)}
              type="button"
            >
              <span className="font-medium text-sm">
                {new Date(revision.createdAt).toLocaleString()}
              </span>
              {isRestoring ? (
                <Loader2 className="size-4 shrink-0 animate-spin" />
              ) : (
                <span className="shrink-0 font-medium text-muted-foreground text-xs">
                  Restore
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
