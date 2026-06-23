import { exportToBlob } from "@excalidraw/excalidraw";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { logger } from "@/lib/logger";
import { loadScene } from "@/lib/scene-storage";

/**
 * Max dimension (px) of the rendered gallery thumbnail. The scene is exported at
 * a scale that keeps the larger side at or below this so previews stay small;
 * `saveThumbnail` re-encodes to webp afterwards.
 */
const THUMBNAIL_MAX_DIMENSION = 1024;
const THUMBNAIL_BACKGROUND = "#ffffff";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () =>
      reject(new Error("Failed to read exported scene blob"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Render an Excalidraw scene to a PNG data URL for use as a gallery thumbnail.
 *
 * Returns `null` when the scene has no visible elements so callers keep the
 * clean placeholder state instead of storing a blank image. The export forces a
 * solid white background and caps the longest side at `THUMBNAIL_MAX_DIMENSION`.
 */
export async function exportSceneThumbnail(
  elements: readonly OrderedExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles
): Promise<string | null> {
  const visibleElements = elements.filter((el) => !el.isDeleted);
  if (visibleElements.length === 0) {
    return null;
  }

  try {
    const blob = await exportToBlob({
      elements: visibleElements,
      appState: {
        ...appState,
        exportBackground: true,
        viewBackgroundColor:
          appState.viewBackgroundColor ?? THUMBNAIL_BACKGROUND,
        exportWithDarkMode: false,
      },
      files,
      maxWidthOrHeight: THUMBNAIL_MAX_DIMENSION,
      mimeType: "image/png",
      quality: 0.92,
    });
    return await blobToDataUrl(blob);
  } catch (error) {
    logger.error({ err: error }, "[SceneThumbnail] Failed to export scene");
    return null;
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^\w.\- ]+/g, "_").trim();
  return cleaned.length > 0 ? cleaned : "drawing";
}

/**
 * Export a stored project's scene to a full-resolution PNG and let the user
 * choose where to save it. Returns `false` when the scene is empty or the user
 * cancels the save dialog. Used by the gallery's per-item "Export" action.
 */
export async function exportProjectAsPng(
  projectId: string,
  projectName: string
): Promise<boolean> {
  const scene = await loadScene(projectId);
  const elements = (scene?.elements ?? []) as OrderedExcalidrawElement[];
  const visibleElements = elements.filter((el) => !el.isDeleted);
  if (visibleElements.length === 0) {
    return false;
  }

  try {
    const blob = await exportToBlob({
      elements: visibleElements,
      appState: {
        ...(scene?.appState ?? {}),
        exportBackground: true,
        viewBackgroundColor:
          scene?.appState?.viewBackgroundColor ?? THUMBNAIL_BACKGROUND,
        exportWithDarkMode: false,
      },
      files: scene?.files ?? null,
      mimeType: "image/png",
      quality: 0.92,
    });

    const targetPath = await save({
      defaultPath: `${sanitizeFileName(projectName)}.png`,
      filters: [{ name: "PNG Image", extensions: ["png"] }],
    });
    if (!targetPath) {
      return false;
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    await writeFile(targetPath, bytes);
    return true;
  } catch (error) {
    logger.error(
      { err: error, projectId },
      "[SceneThumbnail] Failed to export project PNG"
    );
    return false;
  }
}
