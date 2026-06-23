import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { ImageIcon, Shapes } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExcalidrawEditor } from "@/components/ExcalidrawEditor";
import { IconPicker } from "@/components/editor/IconPicker";
import { LogoPicker } from "@/components/editor/LogoPicker";
import { logger } from "@/lib/logger";
import { type InsertImageArgs, insertImageIntoScene } from "@/lib/scene-insert";
import { loadScene, saveScene } from "@/lib/scene-storage";
import { exportSceneThumbnail } from "@/lib/scene-thumbnail";
import { useGalleryStore } from "@/stores/use-gallery-store";

const SAVE_DEBOUNCE_MS = 500;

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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const scene = await loadScene(projectId);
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
        try {
          await saveScene(
            projectId,
            snapshot.elements,
            snapshot.appState,
            snapshot.files
          );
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
    </>
  );
}
