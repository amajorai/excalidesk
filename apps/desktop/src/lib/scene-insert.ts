import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import type {
  BinaryFileData,
  DataURL,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

/**
 * Shared "insert an image asset into the live Excalidraw scene" mechanism used
 * by the icon and logo pickers. The flow follows the official pattern:
 *
 *   1. Mint a stable fileId and register the asset via `api.addFiles` so the
 *      BinaryFiles map carries the dataURL (this is what `scene-storage.ts`
 *      persists, so the insert survives save/load).
 *   2. Build an Excalidraw `image` element referencing that fileId, centered in
 *      the current viewport (derived from appState scroll/zoom + canvas size).
 *   3. Push it with `api.updateScene`, appending to the existing elements.
 */

export interface InsertImageArgs {
  /** Data URL for the asset (SVG utf8/base64, or PNG base64). */
  dataURL: string;
  /** MIME type — "image/svg+xml" for SVG, "image/png" for raster/APNG frame. */
  mimeType: BinaryFileData["mimeType"];
  /** Natural width of the asset in canvas units. */
  width: number;
  /** Natural height of the asset in canvas units. */
  height: number;
}

/** Crypto-backed unique id; falls back to a timestamped random for old hosts. */
function makeFileId(): FileId {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return id as FileId;
}

/**
 * Compute the scene-space center of the current viewport. Excalidraw stores
 * `scrollX/scrollY` such that scene point `(-scrollX, -scrollY)` maps to the
 * top-left of the canvas, and `zoom.value` scales scene units to screen pixels.
 */
function getViewportCenter(
  appState: { scrollX: number; scrollY: number; zoom: { value: number } },
  canvasWidth: number,
  canvasHeight: number
): { centerX: number; centerY: number } {
  const zoom = appState.zoom.value || 1;
  const centerX = -appState.scrollX + canvasWidth / 2 / zoom;
  const centerY = -appState.scrollY + canvasHeight / 2 / zoom;
  return { centerX, centerY };
}

/**
 * Insert an image asset into the scene held by `api`. Returns the id of the
 * created element, or `null` if the API was unavailable.
 */
export function insertImageIntoScene(
  api: ExcalidrawImperativeAPI,
  { dataURL, mimeType, width, height }: InsertImageArgs
): string | null {
  const fileId = makeFileId();

  api.addFiles([
    {
      id: fileId,
      mimeType,
      dataURL: dataURL as DataURL,
      created: Date.now(),
    },
  ]);

  const appState = api.getAppState();
  // Best-effort canvas size; appState carries width/height of the canvas area.
  const canvasWidth = appState.width || window.innerWidth;
  const canvasHeight = appState.height || window.innerHeight;
  const { centerX, centerY } = getViewportCenter(
    appState,
    canvasWidth,
    canvasHeight
  );

  const [imageElement] = convertToExcalidrawElements([
    {
      type: "image",
      fileId,
      x: centerX - width / 2,
      y: centerY - height / 2,
      width,
      height,
    },
  ]);

  api.updateScene({
    elements: [...api.getSceneElements(), imageElement],
  });

  return imageElement?.id ?? null;
}
