import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type {
  FileId,
  OrderedExcalidrawElement,
} from "@excalidraw/excalidraw/element/types";
import type {
  BinaryFileData,
  BinaryFiles,
  DataURL,
} from "@excalidraw/excalidraw/types";
import {
  buildPersistedScene,
  type PersistedSceneV1,
} from "@/lib/scene-storage";

/**
 * Build a scene-backed project from a single imported image. This is the
 * persistence counterpart to `scene-insert.ts` (which inserts into a LIVE
 * Excalidraw API): instead of an imperative API it produces a `PersistedScene`
 * that `saveScene` writes to `scenes/{id}/scene.json`, so opening the new
 * project's editor renders the image immediately.
 *
 * Kept out of `scene-storage.ts` on purpose — that module stays pure (Excalidraw
 * types only, erased at build) so it remains unit-testable without the Excalidraw
 * runtime. `convertToExcalidrawElements` is a pure export usable without a live
 * API, so this helper can run it directly.
 */

/** Fallback size for assets with no intrinsic dimensions (e.g. some SVGs). */
const DEFAULT_IMAGE_SIZE = 512;

const DATA_URL_MIME_REGEX = /^data:([^;,]+)[;,]/;

/** Crypto-backed unique id; falls back to a timestamped random for old hosts. */
function makeFileId(): FileId {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return id as FileId;
}

/** Parse the MIME type out of a data URL prefix, defaulting to PNG. */
function mimeTypeFromDataUrl(dataUrl: string): BinaryFileData["mimeType"] {
  const match = DATA_URL_MIME_REGEX.exec(dataUrl);
  return (match?.[1] ?? "image/png") as BinaryFileData["mimeType"];
}

/**
 * PURE. Build a versioned scene containing a single image element plus its
 * BinaryFiles entry. Natural width/height fall back to {@link DEFAULT_IMAGE_SIZE}
 * when zero/unknown (common for intrinsic-size-less SVGs).
 */
export function buildSceneFromImage(
  dataUrl: string,
  naturalWidth: number,
  naturalHeight: number
): PersistedSceneV1 {
  const fileId = makeFileId();
  const mimeType = mimeTypeFromDataUrl(dataUrl);
  const width = naturalWidth > 0 ? naturalWidth : DEFAULT_IMAGE_SIZE;
  const height = naturalHeight > 0 ? naturalHeight : DEFAULT_IMAGE_SIZE;

  const files: BinaryFiles = {
    [fileId]: {
      id: fileId,
      mimeType,
      dataURL: dataUrl as DataURL,
      created: Date.now(),
    },
  };

  const elements = convertToExcalidrawElements([
    {
      type: "image",
      fileId,
      x: 0,
      y: 0,
      width,
      height,
    },
  ]) as OrderedExcalidrawElement[];

  return buildPersistedScene(elements, {}, files);
}
