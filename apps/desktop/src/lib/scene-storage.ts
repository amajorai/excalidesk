import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, readFile, remove, writeFile } from "@tauri-apps/plugin-fs";
import { ensureDir } from "@/lib/fs-utils";
import { logger } from "@/lib/logger";
import { migrate } from "@/lib/schema-migration";

/**
 * Local persistence for a project's full Excalidraw scene.
 *
 * Layout: one file per project at `scenes/{projectId}/scene.json` under the
 * Tauri app-data directory. The scene is the single versioned surface for the
 * canvas — elements + a curated appState subset + the BinaryFiles map (embedded
 * images, base64 dataURLs). It is registered in `lib/data-versions.ts` as
 * `scenes`.
 *
 * Per the data-versioning contract every persisted scene carries
 * `schemaVersion`. `migrate()` runs on read so a scene written by an older app
 * version always loads, and missing fields default to the old behavior.
 *
 * The (de)serialization and migration logic below is intentionally PURE: it
 * imports Excalidraw only for types (erased at build) and never touches the
 * Excalidraw runtime, the DOM, or Tauri. That keeps it unit-testable without a
 * browser/Tauri host. The file-IO wrappers at the bottom add persistence.
 */

export const SCENE_SCHEMA_VERSION = 1;

const SCENES_DIR = "scenes";
const SCENE_FILE = "scene.json";

/**
 * The appState fields we persist with a scene. This is the "persistable subset"
 * — view + drawing-tool preferences that should survive a reload. Transient
 * fields (collaborators, cursorButton, selection, editing handles, dragging
 * state, etc.) are deliberately excluded so reopening a project never restores
 * a half-finished interaction. Anything not listed here falls back to
 * Excalidraw's defaults on load, which is the desired "missing means default"
 * behavior from the contract.
 */
const PERSISTED_APP_STATE_KEYS = [
  "viewBackgroundColor",
  "currentItemStrokeColor",
  "currentItemBackgroundColor",
  "currentItemFillStyle",
  "currentItemStrokeWidth",
  "currentItemStrokeStyle",
  "currentItemRoughness",
  "currentItemOpacity",
  "currentItemFontFamily",
  "currentItemFontSize",
  "currentItemTextAlign",
  "currentItemStartArrowhead",
  "currentItemEndArrowhead",
  "currentItemRoundness",
  "currentItemArrowType",
  "gridSize",
  "gridModeEnabled",
  "scrollX",
  "scrollY",
  "zoom",
  "frameRendering",
  "objectsSnapModeEnabled",
] as const;

type PersistedAppState = Partial<
  Pick<AppState, (typeof PERSISTED_APP_STATE_KEYS)[number]>
>;

/** The on-disk shape of a persisted scene (schemaVersion === current). */
export interface PersistedSceneV1 {
  schemaVersion: 1;
  elements: OrderedExcalidrawElement[];
  appState: PersistedAppState;
  files: BinaryFiles;
}

export type PersistedScene = PersistedSceneV1;

/**
 * Sequential migration pipeline. Keyed by the version a function upgrades FROM.
 * `0` handles pre-version blobs (no schemaVersion) by stamping v1 and filling
 * any missing field with its empty/default value, so older or partial data
 * still loads. Add `1: migrateV1ToV2` here when a v2 lands — never remove or
 * rename an existing field.
 */
const sceneMigrations = {
  0: (d: Record<string, unknown>): Record<string, unknown> => ({
    schemaVersion: SCENE_SCHEMA_VERSION,
    elements: Array.isArray(d.elements) ? d.elements : [],
    appState: d.appState && typeof d.appState === "object" ? d.appState : {},
    files: d.files && typeof d.files === "object" ? d.files : {},
  }),
} as const;

/** Pick only the persistable appState keys, dropping `undefined` values. */
function pickPersistedAppState(appState: Partial<AppState>): PersistedAppState {
  const out: Record<string, unknown> = {};
  for (const key of PERSISTED_APP_STATE_KEYS) {
    const value = appState[key];
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as PersistedAppState;
}

/**
 * PURE. Build the versioned, serializable scene object from a live editor
 * snapshot. Returns a plain object (not a JSON string) so callers can inspect
 * it; use `serializeSceneToJSON` for the on-disk string.
 */
export function buildPersistedScene(
  elements: readonly OrderedExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles
): PersistedSceneV1 {
  return {
    schemaVersion: SCENE_SCHEMA_VERSION,
    elements: elements.slice() as OrderedExcalidrawElement[],
    appState: pickPersistedAppState(appState),
    files: { ...files },
  };
}

/** PURE. Serialize a live snapshot to the on-disk JSON string. */
export function serializeSceneToJSON(
  elements: readonly OrderedExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles
): string {
  return JSON.stringify(buildPersistedScene(elements, appState, files));
}

/**
 * PURE. Normalize an arbitrary on-disk blob into a current-version scene by
 * running the migration pipeline. Safe to call on unknown/legacy/partial data.
 */
export function migrateScene(raw: unknown): PersistedSceneV1 {
  return migrate<PersistedSceneV1>(raw, sceneMigrations, SCENE_SCHEMA_VERSION);
}

/**
 * PURE. Parse + migrate a JSON string and shape it as Excalidraw initial data.
 * Returns `null` for empty/invalid input so callers can fall back to a blank
 * canvas. The Excalidraw runtime's `restore()` still runs in the live app via
 * Excalidraw's own initialData handling; this keeps the load path pure/testable.
 */
export function deserializeScene(
  json: string | null | undefined
): ExcalidrawInitialDataState | null {
  if (!json) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const scene = migrateScene(raw);
  return {
    elements: scene.elements,
    appState: scene.appState,
    files: scene.files,
  };
}

// ----- File IO (Tauri) -----

async function getSceneDir(projectId: string): Promise<string> {
  const appData = await appDataDir();
  return await join(appData, SCENES_DIR, projectId);
}

async function getScenePath(projectId: string): Promise<string> {
  const dir = await getSceneDir(projectId);
  return await join(dir, SCENE_FILE);
}

/**
 * Persist a project's scene to `scenes/{projectId}/scene.json`. The full
 * BinaryFiles map is written inline (dataURLs are already strings) so embedded
 * images round-trip with the scene.
 */
export async function saveScene(
  projectId: string,
  elements: readonly OrderedExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles
): Promise<void> {
  const dir = await getSceneDir(projectId);
  await ensureDir(dir);
  const path = await join(dir, SCENE_FILE);
  const json = serializeSceneToJSON(elements, appState, files);
  await writeFile(path, new TextEncoder().encode(json));
}

/**
 * Load a project's scene as Excalidraw initial data, or `null` if none exists
 * (new/empty project). Runs the migrate pipeline on read.
 */
export async function loadScene(
  projectId: string
): Promise<ExcalidrawInitialDataState | null> {
  try {
    const path = await getScenePath(projectId);
    if (!(await exists(path))) {
      return null;
    }
    const bytes = await readFile(path);
    const json = new TextDecoder().decode(bytes);
    return deserializeScene(json);
  } catch (error) {
    logger.error(
      { err: error, projectId },
      "[SceneStorage] Failed to load scene"
    );
    return null;
  }
}

/** Delete a project's scene directory (e.g. on permanent delete). */
export async function deleteScene(projectId: string): Promise<void> {
  try {
    const dir = await getSceneDir(projectId);
    if (await exists(dir)) {
      await remove(dir, { recursive: true });
    }
  } catch (error) {
    logger.error(
      { err: error, projectId },
      "[SceneStorage] Failed to delete scene"
    );
  }
}
