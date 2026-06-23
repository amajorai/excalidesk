import { describe, expect, test } from "bun:test";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import {
  deserializeRecoveryFile,
  deserializeRevisionFile,
  migrateRevisionFile,
  RECOVERY_SCHEMA_VERSION,
  REVISION_SCHEMA_VERSION,
  serializeRecoveryFile,
  serializeRevisionFile,
} from "@/lib/revision-storage";
import { buildPersistedScene, SCENE_SCHEMA_VERSION } from "@/lib/scene-storage";

// A 1x1 transparent PNG dataURL — small enough to inline, real enough to prove
// the embedded BinaryFiles entry round-trips byte-for-byte through the wrapper.
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function sampleElement(): OrderedExcalidrawElement {
  return {
    id: "el-1",
    type: "image",
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    fileId: "file-1",
    index: "a0",
  } as unknown as OrderedExcalidrawElement;
}

function sampleFiles(): BinaryFiles {
  return {
    "file-1": {
      id: "file-1",
      mimeType: "image/png",
      dataURL: TINY_PNG_DATA_URL,
      created: 1_700_000_000_000,
    },
  } as unknown as BinaryFiles;
}

function sampleAppState(): Partial<AppState> {
  return {
    viewBackgroundColor: "#fafafa",
    currentItemStrokeColor: "#ff0000",
    // Transient field that must NOT survive into the persisted subset.
    collaborators: new Map(),
  } as unknown as Partial<AppState>;
}

function sampleScene() {
  return buildPersistedScene(
    [sampleElement()],
    sampleAppState(),
    sampleFiles()
  );
}

describe("revision-storage round-trip", () => {
  test("revision file serializes and deserializes the scene intact", () => {
    const scene = sampleScene();
    const json = serializeRevisionFile(scene, 1_700_000_000_123);
    const restored = deserializeRevisionFile(json);

    expect(restored).not.toBeNull();
    if (!restored) {
      throw new Error("restored revision was null");
    }
    expect(restored.schemaVersion).toBe(REVISION_SCHEMA_VERSION);
    expect(restored.savedAt).toBe(1_700_000_000_123);
    expect(restored.scene.schemaVersion).toBe(SCENE_SCHEMA_VERSION);
    expect(restored.scene.elements).toHaveLength(1);
    // Embedded image survives byte-for-byte.
    expect(String(restored.scene.files["file-1"]?.dataURL)).toBe(
      TINY_PNG_DATA_URL
    );
    expect(restored.scene.appState.viewBackgroundColor).toBe("#fafafa");
    // Transient field dropped by the scene's persisted subset.
    expect("collaborators" in restored.scene.appState).toBe(false);
  });

  test("recovery file serializes and deserializes the scene intact", () => {
    const scene = sampleScene();
    const json = serializeRecoveryFile(scene, 1_700_000_000_456);
    const restored = deserializeRecoveryFile(json);

    expect(restored).not.toBeNull();
    if (!restored) {
      throw new Error("restored recovery was null");
    }
    expect(restored.schemaVersion).toBe(RECOVERY_SCHEMA_VERSION);
    expect(restored.savedAt).toBe(1_700_000_000_456);
    expect(restored.scene.elements).toHaveLength(1);
    expect(String(restored.scene.files["file-1"]?.dataURL)).toBe(
      TINY_PNG_DATA_URL
    );
  });

  test("migrates a pre-version (schemaVersion-less) revision blob", () => {
    const legacy = {
      savedAt: 42,
      scene: {
        elements: [sampleElement()],
        appState: { viewBackgroundColor: "#000000" },
        files: sampleFiles(),
      },
    };
    const migrated = migrateRevisionFile(legacy);

    expect(migrated.schemaVersion).toBe(REVISION_SCHEMA_VERSION);
    expect(migrated.savedAt).toBe(42);
    expect(migrated.scene.schemaVersion).toBe(SCENE_SCHEMA_VERSION);
    expect(migrated.scene.elements).toHaveLength(1);
    expect(String(migrated.scene.files["file-1"]?.dataURL)).toBe(
      TINY_PNG_DATA_URL
    );
  });

  test("discards a real Konva-era recovery blob instead of blanking the scene", () => {
    // The shipped Konva ImageEditor wrote recovery as
    // `{ schemaVersion: 1, savedAt, pages }` — it reused schemaVersion 1, so the
    // migrate loop's `version < current` guard skips the v0 handler. Such a blob
    // must deserialize to null so the reader falls back to the saved scene
    // rather than auto-recovering an EMPTY canvas over a good scene.json.
    const konva = JSON.stringify({
      schemaVersion: 1,
      savedAt: 99,
      pages: [{ id: "p1", layers: [] }],
    });

    expect(deserializeRecoveryFile(konva)).toBeNull();
    expect(deserializeRevisionFile(konva)).toBeNull();
  });

  test("version-less layer-model blob is also discarded", () => {
    // Defensive: a schemaVersion-less `{ pages }` blob is still layer data, not
    // a scene, and must not be converted into an empty scene.
    const legacy = JSON.stringify({ pages: [{ id: "p1" }] });
    expect(deserializeRecoveryFile(legacy)).toBeNull();
  });

  test("version-less scene-shaped revision blob still migrates", () => {
    // A pre-version envelope that DOES carry a scene (no `pages`) is real data
    // and must migrate normally, not be discarded.
    const migrated = migrateRevisionFile({
      savedAt: 7,
      scene: {
        elements: [sampleElement()],
        appState: {},
        files: sampleFiles(),
      },
    });
    expect(migrated.schemaVersion).toBe(REVISION_SCHEMA_VERSION);
    expect(migrated.scene.elements).toHaveLength(1);
  });

  test("returns null for empty or invalid input", () => {
    expect(deserializeRevisionFile(null)).toBeNull();
    expect(deserializeRevisionFile("")).toBeNull();
    expect(deserializeRevisionFile("{not json")).toBeNull();
    expect(deserializeRecoveryFile(null)).toBeNull();
    expect(deserializeRecoveryFile("{not json")).toBeNull();
  });
});
