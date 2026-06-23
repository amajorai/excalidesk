import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";
import { ExcalidrawEditor } from "@/components/ExcalidrawEditor";
import { logger } from "@/lib/logger";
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

  if (!loaded) {
    return null;
  }

  return (
    <ExcalidrawEditor
      initialData={initialData}
      onChange={handleChange}
      theme={theme}
    />
  );
}
