/**
 * Single source of truth for every persisted-data schema version in the app.
 * Both backup export and backup import read from this map, so they can't drift.
 * The CLAUDE.md contract requires every versioned surface to be enumerated here.
 */
export const DATA_SCHEMA_VERSIONS = {
  layers: 1,
  recovery: 1,
  revisions: 1,
  scenes: 1,
} as const;

export type DataSchemaKey = keyof typeof DATA_SCHEMA_VERSIONS;

/**
 * Surfaces that this app version no longer reads or writes but that older
 * backups may still carry in their manifest's `dataSchemaVersions`. They are
 * TOLERATED (skipped) on import rather than rejected, so a backup produced by
 * an app version that still shipped these surfaces restores cleanly — the
 * backwards-compatibility guarantee in the CLAUDE.md data-versioning contract.
 *
 * The retired DATA is removed on extract (see the Rust `import_backup` skip
 * rules), so a tolerated key never resurrects an obsolete file on disk.
 */
export const RETIRED_DATA_SCHEMA_KEYS = ["aiProjects", "embeddings"] as const;

/**
 * Top-level appdata directories included in backup export and removed by wipe.
 * Add a new directory in ONE place, not two.
 */
export const APP_DATA_DIRS = [
  "thumbnails",
  "trash",
  "revisions",
  "recovery",
  "scenes",
] as const;

/**
 * Top-level appdata files that the export ZIPs and the wipe removes. Only
 * `gallery.db` is backed up — its `-wal`/`-shm` sidecars are intentionally
 * NOT exported: the export checkpoints the WAL into the main file first, and
 * Rust regenerates fresh sidecars on the next launch. (The legacy
 * `embeddings.db` surface is gone and is no longer bundled.)
 */
export const APP_DATA_FILES = [
  "gallery.db",
  "settings.json",
  "license.json",
] as const;
