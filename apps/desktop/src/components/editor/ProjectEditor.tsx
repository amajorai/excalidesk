import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { History, ImageIcon, Shapes } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExcalidrawEditor } from "@/components/ExcalidrawEditor";
import { IconPicker } from "@/components/editor/IconPicker";
import { LogoPicker } from "@/components/editor/LogoPicker";
import { RevisionsPanel } from "@/components/editor/RevisionsPanel";
import { logger } from "@/lib/logger";
import {
  deleteRecovery,
  loadRecovery,
  saveRecovery,
} from "@/lib/revision-storage";
import { type InsertImageArgs, insertImageIntoScene } from "@/lib/scene-insert";
import { buildPersistedScene, loadScene, saveScene } from "@/lib/scene-storage";
import { exportSceneThumbnail } from "@/lib/scene-thumbnail";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useRevisionStore } from "@/stores/use-revision-store";

const SAVE_DEBOUNCE_MS = 500;

/**
 * Throttle for revision capture. A revision snapshot is only taken on a
 * successful save when at least this long has elapsed since the last one, so the
 * 500ms debounce doesn't flood `revisions/{projectId}/` with near-identical
 * snapshots. Combined with the store's MAX_REVISIONS=10 ring buffer this keeps
 * history bounded (roughly the last ~50 minutes of active editing).
 */
const REVISION_THROTTLE_MS = 5 * 60 * 1000;

interface ProjectEditorProps {
  /** The project (thumbnail) id whose scene is loaded and persisted. */
  projectId: string;
  theme?: "light" | "dark";
}

/**
 * Owns the load/persist lifecycle for a single project's Excalidraw scene.
 * Mounts once per project tab (App keys this by tab id). On mount it loads the
 * saved scene from `scenes/{projectId}/scene.json` (blank for a new project),
 * then debounces canvas changes back to disk, including the BinaryFiles map so
 * embedded images survive a reload.
 */
export function ProjectEditor({ projectId, theme }: ProjectEditorProps) {
  const [initialData, setInitialData] =
    useState<ExcalidrawInitialDataState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const [revisionsPanelOpen, setRevisionsPanelOpen] = useState(false);

  // Live imperative API. Held in a ref so the insert helper always sees the
  // current instance without re-rendering the canvas.
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Hold the latest snapshot so the debounced flush always writes current data.
  const latestRef = useRef<{
    elements: readonly OrderedExcalidrawElement[];
    appState: Partial<AppState>;
    files: BinaryFiles;
  } | null>(null);
  // Timestamp of the last captured revision; gates the throttle below.
  const lastRevisionAtRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Recovery policy: the flush order is write-recovery -> saveScene ->
      // deleteRecovery, so a recovery file only survives if the last flush
      // crashed before the save completed. On open we therefore auto-load any
      // leftover recovery (it is by definition newer than scene.json) and fall
      // back to the saved scene otherwise. This protects the last *debounced*
      // snapshot; the in-flight 500ms window before a debounce fires is not
      // captured, which is acceptable per Issue #8.
      const recovery = await loadRecovery(projectId);
      const scene = recovery
        ? {
            elements: recovery.scene.elements,
            appState: recovery.scene.appState,
            files: recovery.scene.files,
          }
        : await loadScene(projectId);
      if (recovery) {
        logger.info(
          { projectId, savedAt: recovery.savedAt },
          "[ProjectEditor] Recovered unsaved scene from crash recovery"
        );
      }
      if (!cancelled) {
        setInitialData(scene);
        setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Flush any pending save when the editor unmounts (tab closed / switched away)
  // so the last edits are never lost to the debounce window.
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = latestRef.current;
      if (pending) {
        void saveScene(
          projectId,
          pending.elements,
          pending.appState,
          pending.files
        ).catch((err) => {
          logger.error(
            { err, projectId },
            "[ProjectEditor] Failed to flush scene on unmount"
          );
        });
      }
    };
  }, [projectId]);

  const handleChange = (
    elements: readonly OrderedExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles
  ) => {
    latestRef.current = { elements, appState, files };
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      const snapshot = latestRef.current;
      if (!snapshot) {
        return;
      }
      (async () => {
        // Build the versioned scene once; reused for recovery, save, and the
        // optional revision capture so all three see identical data.
        const scene = buildPersistedScene(
          snapshot.elements,
          snapshot.appState,
          snapshot.files
        );
        try {
          // 1. Write crash recovery FIRST (cheap, single JSON file) so an
          //    interruption during the save leaves a recoverable snapshot.
          await saveRecovery(projectId, scene);
          // 2. Persist the canonical scene.
          await saveScene(
            projectId,
            snapshot.elements,
            snapshot.appState,
            snapshot.files
          );
          // 3. Save succeeded — recovery is no longer needed; clear it so the
          //    next open loads the saved scene rather than auto-recovering.
          await deleteRecovery(projectId);
          // 4. Capture a throttled revision snapshot (ring-buffered, capped).
          const now = Date.now();
          if (now - lastRevisionAtRef.current >= REVISION_THROTTLE_MS) {
            lastRevisionAtRef.current = now;
            await useRevisionStore.getState().createRevision(projectId, scene);
          }
          // Refresh the gallery thumbnail from the current scene. A scene with no
          // visible elements returns null, so we leave the placeholder in place
          // and just bump updatedAt for the gallery sort.
          const thumbnailDataUrl = await exportSceneThumbnail(
            snapshot.elements,
            snapshot.appState,
            snapshot.files
          );
          if (thumbnailDataUrl) {
            await useGalleryStore
              .getState()
              .updateThumbnail(projectId, thumbnailDataUrl);
          } else {
            await useGalleryStore.getState().touchUpdatedAt(projectId);
          }
        } catch (err) {
          logger.error(
            { err, projectId },
            "[ProjectEditor] Failed to persist scene"
          );
        }
      })();
    }, SAVE_DEBOUNCE_MS);
  };

  // Insert an image asset (icon/logo) into the live scene. Returns false when
  // the canvas API has not mounted yet so callers can keep the picker open.
  const handleInsertImage = useCallback((args: InsertImageArgs): boolean => {
    const api = apiRef.current;
    if (!api) {
      logger.warn("[ProjectEditor] Insert requested before API ready");
      return false;
    }
    try {
      insertImageIntoScene(api, args);
      return true;
    } catch (err) {
      logger.error(
        { err },
        "[ProjectEditor] Failed to insert image into scene"
      );
      return false;
    }
  }, []);

  // Restore a past revision into the live canvas and persist it as the current
  // scene. Excalidraw takes elements/appState via updateScene and the embedded
  // images separately via addFiles. After applying we save immediately so the
  // restored state becomes the canonical scene (and clear stale recovery).
  const handleRestoreRevision = useCallback(
    async (revisionId: string): Promise<boolean> => {
      const api = apiRef.current;
      if (!api) {
        logger.warn("[ProjectEditor] Restore requested before API ready");
        return false;
      }
      try {
        const scene = await useRevisionStore
          .getState()
          .restoreRevision(revisionId, projectId);
        if (!scene) {
          return false;
        }
        const fileList = Object.values(scene.files);
        if (fileList.length > 0) {
          api.addFiles(fileList);
        }
        // The persisted appState is a curated Partial; updateScene merges it
        // onto the live appState, so a partial is safe at runtime. Cast through
        // unknown to satisfy SceneData's stricter (non-partial) appState type.
        api.updateScene({
          elements: scene.elements,
          appState: scene.appState as unknown as Pick<AppState, keyof AppState>,
        });
        await saveScene(projectId, scene.elements, scene.appState, scene.files);
        await deleteRecovery(projectId);
        return true;
      } catch (err) {
        logger.error(
          { err, projectId, revisionId },
          "[ProjectEditor] Failed to restore revision"
        );
        return false;
      }
    },
    [projectId]
  );

  if (!loaded) {
    return null;
  }

  return (
    <>
      <ExcalidrawEditor
        initialData={initialData}
        onApiReady={(api) => {
          apiRef.current = api;
        }}
        onChange={handleChange}
        renderTopRightUI={() => (
          <div className="flex items-center gap-1">
            <button
              aria-label="Insert icon"
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 font-medium text-sm transition-colors hover:bg-muted"
              onClick={() => setIconPickerOpen(true)}
              title="Insert icon"
              type="button"
            >
              <Shapes className="size-4" />
              Icon
            </button>
            <button
              aria-label="Insert logo"
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 font-medium text-sm transition-colors hover:bg-muted"
              onClick={() => setLogoPickerOpen(true)}
              title="Insert logo"
              type="button"
            >
              <ImageIcon className="size-4" />
              Logo
            </button>
            <button
              aria-label="Revision history"
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 font-medium text-sm transition-colors hover:bg-muted"
              onClick={() => setRevisionsPanelOpen(true)}
              title="Revision history"
              type="button"
            >
              <History className="size-4" />
              History
            </button>
          </div>
        )}
        theme={theme}
      />
      <IconPicker
        onInsertImage={handleInsertImage}
        onOpenChange={setIconPickerOpen}
        open={iconPickerOpen}
      />
      <LogoPicker
        onInsertImage={handleInsertImage}
        onOpenChange={setLogoPickerOpen}
        open={logoPickerOpen}
        theme={theme}
      />
      <RevisionsPanel
        onOpenChange={setRevisionsPanelOpen}
        onRestore={handleRestoreRevision}
        open={revisionsPanelOpen}
        projectId={projectId}
      />
    </>
  );
}
