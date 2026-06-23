import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  size as fsSize,
  readFile,
  remove,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { ensureDir } from "@/lib/fs-utils";
import { logger } from "@/lib/logger";
import { migrateScene, type PersistedScene } from "@/lib/scene-storage";
import { migrate } from "@/lib/schema-migration";

/**
 * Local persistence for revision history and crash recovery.
 *
 * Both surfaces now snapshot the same Excalidraw SCENE shape that
 * `scene-storage` persists (elements + a curated appState subset + the
 * BinaryFiles map). The Konva-era page/layer model is gone.
 *
 * Layout:
 *   - Revisions:  `revisions/{projectId}/{revisionId}.json`
 *   - Recovery:   `recovery/{projectId}.json`
 *
 * Both files wrap the scene: `{ schemaVersion, savedAt, scene }`. The inner
 * `scene` carries its OWN `schemaVersion` and is built/migrated by
 * scene-storage's pure helpers, so scene versioning is reused rather than
 * duplicated. The wrapper's migration pipeline only versions the outer
 * `{ schemaVersion, savedAt }` envelope.
 *
 * Per the data-versioning contract these are registered in
 * `lib/data-versions.ts` as `recovery` and `revisions`. `migrate()` runs on
 * read so a file written by an older app version always loads; missing fields
 * default to the old behavior. We never remove or rename a field — the
 * Konva-era `pages` field is simply dropped from the v0 (pre-version) blob and
 * replaced with an empty scene, because no Excalidraw-era revision data has
 * ever shipped and the task explicitly replaces the layer model (see the
 * desktop CLAUDE.md migration contract and Issue #8).
 *
 * The (de)serialize + migrate functions below are PURE: they import Excalidraw
 * only for types (erased at build) and never touch the runtime, the DOM, or
 * Tauri. The file-IO wrappers at the bottom add persistence.
 */

const RECOVERY_DIR = "recovery";
const REVISIONS_DIR = "revisions";

export const RECOVERY_SCHEMA_VERSION = 1;
export const REVISION_SCHEMA_VERSION = 1;

/** On-disk shape of a crash-recovery file (schemaVersion === current). */
export interface RecoveryFileV1 {
  schemaVersion: 1;
  savedAt: number;
  scene: PersistedScene;
}

/** On-disk shape of a revision snapshot (schemaVersion === current). */
export interface RevisionFileV1 {
  schemaVersion: 1;
  savedAt: number;
  scene: PersistedScene;
}

/**
 * Wrapper migration for the recovery envelope. `0` handles pre-version blobs
 * (Konva-era `{ savedAt, pages }` or any schemaVersion-less data) by stamping
 * v1, preserving `savedAt`, and replacing the obsolete `pages` with an empty
 * migrated scene. Add `1: migrateV1ToV2` here when a v2 envelope lands.
 */
const recoveryMigrations = {
  0: (d: Record<string, unknown>): Record<string, unknown> => ({
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    savedAt: typeof d.savedAt === "number" ? d.savedAt : 0,
    scene: migrateScene(d.scene),
  }),
} as const;

/**
 * Wrapper migration for the revision envelope. `0` handles pre-version blobs:
 * both the Konva-era `{ schemaVersion: 1, pages }` files (no `savedAt`, obsolete
 * `pages`) and any schemaVersion-less data. We stamp v1, default `savedAt`, and
 * normalize the payload to an empty migrated scene when no scene is present.
 */
const revisionMigrations = {
  0: (d: Record<string, unknown>): Record<string, unknown> => ({
    schemaVersion: REVISION_SCHEMA_VERSION,
    savedAt: typeof d.savedAt === "number" ? d.savedAt : 0,
    scene: migrateScene(d.scene),
  }),
} as const;

// ----- PURE: build / (de)serialize / migrate -----

/** PURE. Build a versioned recovery file object from a scene snapshot. */
export function buildRecoveryFile(
  scene: PersistedScene,
  savedAt: number
): RecoveryFileV1 {
  return { schemaVersion: RECOVERY_SCHEMA_VERSION, savedAt, scene };
}

/** PURE. Build a versioned revision file object from a scene snapshot. */
export function buildRevisionFile(
  scene: PersistedScene,
  savedAt: number
): RevisionFileV1 {
  return { schemaVersion: REVISION_SCHEMA_VERSION, savedAt, scene };
}

/** PURE. Serialize a recovery file to its on-disk JSON string. */
export function serializeRecoveryFile(
  scene: PersistedScene,
  savedAt: number
): string {
  return JSON.stringify(buildRecoveryFile(scene, savedAt));
}

/** PURE. Serialize a revision file to its on-disk JSON string. */
export function serializeRevisionFile(
  scene: PersistedScene,
  savedAt: number
): string {
  return JSON.stringify(buildRevisionFile(scene, savedAt));
}

/**
 * PURE. Normalize an arbitrary on-disk recovery blob into a current-version
 * file by running the wrapper migration; the inner scene is migrated too.
 */
export function migrateRecoveryFile(raw: unknown): RecoveryFileV1 {
  const data = migrate<RecoveryFileV1>(
    raw,
    recoveryMigrations,
    RECOVERY_SCHEMA_VERSION
  );
  // Defensively re-migrate the inner scene so an envelope already at the
  // current version still gets a normalized scene (missing-means-default).
  return { ...data, scene: migrateScene(data.scene) };
}

/**
 * PURE. Normalize an arbitrary on-disk revision blob into a current-version
 * file by running the wrapper migration; the inner scene is migrated too.
 */
export function migrateRevisionFile(raw: unknown): RevisionFileV1 {
  const data = migrate<RevisionFileV1>(
    raw,
    revisionMigrations,
    REVISION_SCHEMA_VERSION
  );
  return { ...data, scene: migrateScene(data.scene) };
}

/**
 * PURE. Detect a Konva-era (pre-Excalidraw) recovery/revision blob. Those files
 * were written as `{ schemaVersion: 1, savedAt, pages }` — note they reused
 * schemaVersion `1`, so the migration loop's `version < current` guard skips the
 * `0:` handler and they would otherwise pass through with an EMPTY scene. A blob
 * is legacy when it has no own `scene` field but does carry the obsolete `pages`
 * (or any layer-model leftover). We never convert layer data into a scene, so
 * such a blob is discarded by the readers below — for recovery this prevents an
 * empty scene from clobbering a good `scene.json`.
 */
function isLegacyLayerBlob(raw: unknown): boolean {
  if (raw == null || typeof raw !== "object") {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  const hasScene = "scene" in obj && obj.scene != null;
  const hasLayerPayload = "pages" in obj || "layers" in obj;
  return !hasScene && hasLayerPayload;
}

/**
 * PURE. Parse + migrate a recovery JSON string. Returns `null` for empty,
 * invalid, or legacy layer-model input so callers fall back to the saved scene
 * rather than auto-recovering an empty canvas.
 */
export function deserializeRecoveryFile(
  json: string | null | undefined
): RecoveryFileV1 | null {
  if (!json) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (isLegacyLayerBlob(raw)) {
    return null;
  }
  return migrateRecoveryFile(raw);
}

/**
 * PURE. Parse + migrate a revision JSON string. Returns `null` for empty,
 * invalid, or legacy layer-model input.
 */
export function deserializeRevisionFile(
  json: string | null | undefined
): RevisionFileV1 | null {
  if (!json) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (isLegacyLayerBlob(raw)) {
    return null;
  }
  return migrateRevisionFile(raw);
}

// ----- File IO (Tauri) -----

async function getRecoveryDir(): Promise<string> {
  const appData = await appDataDir();
  return join(appData, RECOVERY_DIR);
}

async function getRevisionsBaseDir(): Promise<string> {
  const appData = await appDataDir();
  return join(appData, REVISIONS_DIR);
}

/**
 * Write the latest unsaved scene to `recovery/{projectId}.json`. Called on the
 * debounced change before `saveScene`; cleared via `deleteRecovery` after a
 * successful save. A leftover file therefore means the last flush crashed
 * before the save completed.
 */
export async function saveRecovery(
  projectId: string,
  scene: PersistedScene
): Promise<void> {
  try {
    const dir = await getRecoveryDir();
    await ensureDir(dir);
    const filePath = await join(dir, `${projectId}.json`);
    const json = serializeRecoveryFile(scene, Date.now());
    await writeFile(filePath, new TextEncoder().encode(json));
  } catch (error) {
    logger.error({ err: error, projectId }, "[Recovery] Failed to save");
  }
}

/**
 * Load a crash-recovery snapshot for a project, or `null` if none exists. Runs
 * the migrate pipeline on read.
 */
export async function loadRecovery(
  projectId: string
): Promise<RecoveryFileV1 | null> {
  try {
    const dir = await getRecoveryDir();
    const filePath = await join(dir, `${projectId}.json`);
    if (!(await exists(filePath))) {
      return null;
    }
    const bytes = await readFile(filePath);
    const json = new TextDecoder().decode(bytes);
    return deserializeRecoveryFile(json);
  } catch (error) {
    logger.error({ err: error, projectId }, "[Recovery] Failed to load");
    return null;
  }
}

export async function deleteRecovery(projectId: string): Promise<void> {
  try {
    const dir = await getRecoveryDir();
    const filePath = await join(dir, `${projectId}.json`);
    if (await exists(filePath)) {
      await remove(filePath);
    }
  } catch (error) {
    logger.error({ err: error, projectId }, "[Recovery] Failed to delete");
  }
}

/** Persist a revision snapshot at `revisions/{projectId}/{revId}.json`. */
export async function saveRevisionData(
  projectId: string,
  revId: string,
  scene: PersistedScene
): Promise<void> {
  const base = await getRevisionsBaseDir();
  const projectDir = await join(base, projectId);
  await ensureDir(projectDir);
  const filePath = await join(projectDir, `${revId}.json`);
  const json = serializeRevisionFile(scene, Date.now());
  await writeFile(filePath, new TextEncoder().encode(json));
}

/** Load a revision's scene, or `null` if missing. Runs migrate on read. */
export async function loadRevisionData(
  projectId: string,
  revId: string
): Promise<PersistedScene | null> {
  try {
    const base = await getRevisionsBaseDir();
    const filePath = await join(base, projectId, `${revId}.json`);
    if (!(await exists(filePath))) {
      return null;
    }
    const bytes = await readFile(filePath);
    const json = new TextDecoder().decode(bytes);
    const data = deserializeRevisionFile(json);
    return data ? data.scene : null;
  } catch (error) {
    logger.error(
      { err: error, projectId, revId },
      "[Revisions] Failed to load revision data"
    );
    return null;
  }
}

export async function deleteRevisionData(
  projectId: string,
  revId: string
): Promise<void> {
  try {
    const base = await getRevisionsBaseDir();
    const filePath = await join(base, projectId, `${revId}.json`);
    if (await exists(filePath)) {
      await remove(filePath);
    }
  } catch (error) {
    logger.error(
      { err: error, projectId, revId },
      "[Revisions] Failed to delete revision file"
    );
  }
}

export async function deleteAllProjectRevisionData(
  projectId: string
): Promise<void> {
  try {
    const base = await getRevisionsBaseDir();
    const projectDir = await join(base, projectId);
    if (await exists(projectDir)) {
      await remove(projectDir, { recursive: true });
    }
  } catch (error) {
    logger.error(
      { err: error, projectId },
      "[Revisions] Failed to purge project revisions"
    );
  }
}

export async function deleteAllRevisionData(): Promise<void> {
  try {
    const base = await getRevisionsBaseDir();
    if (await exists(base)) {
      await remove(base, { recursive: true });
    }
  } catch (error) {
    logger.error(
      { err: error },
      "[Revisions] Failed to purge all revision data"
    );
  }
}

export async function getRevisionStorageSize(): Promise<number> {
  try {
    const base = await getRevisionsBaseDir();
    if (!(await exists(base))) {
      return 0;
    }
    return await fsSize(base);
  } catch {
    return 0;
  }
}

export async function getProjectStorageSize(
  projectId: string
): Promise<number> {
  const appData = await appDataDir();
  const paths = [
    await join(appData, "thumbnails", projectId),
    await join(appData, "revisions", projectId),
    await join(appData, "recovery", `${projectId}.json`),
    await join(appData, "scenes", projectId),
  ];
  let total = 0;
  for (const p of paths) {
    try {
      if (await exists(p)) {
        total += await fsSize(p);
      }
    } catch {
      // ignore per-path errors
    }
  }
  return total;
}
