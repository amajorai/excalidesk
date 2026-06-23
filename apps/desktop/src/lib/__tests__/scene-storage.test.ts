import { describe, expect, test } from "bun:test";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import {
  buildPersistedScene,
  deserializeScene,
  migrateScene,
  SCENE_SCHEMA_VERSION,
  serializeSceneToJSON,
} from "@/lib/scene-storage";

// A 1x1 transparent PNG dataURL — small enough to inline, real enough to prove
// the BinaryFiles map round-trips byte-for-byte.
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function sampleElement(): OrderedExcalidrawElement {
  // Cast through unknown: a real Excalidraw element has many fields, but the
  // persistence layer treats elements opaquely, so a representative subset is
  // sufficient to prove they survive serialization intact.
  return {
    id: "el-1",
    type: "rectangle",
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
    zoom: { value: 1.5 as AppState["zoom"]["value"] },
    // A transient field that must NOT be persisted:
    collaborators: new Map(),
  } as unknown as Partial<AppState>;
}

describe("scene-storage round-trip", () => {
  test("serializes and deserializes elements and files intact", () => {
    const elements = [sampleElement()];
    const files = sampleFiles();
    const appState = sampleAppState();

    const json = serializeSceneToJSON(elements, appState, files);
    const restored = deserializeScene(json);

    expect(restored).not.toBeNull();
    if (!restored) {
      throw new Error("restored scene was null");
    }

    // Elements survive.
    expect(restored.elements).toHaveLength(1);
    expect(restored.elements?.[0]).toMatchObject({
      id: "el-1",
      type: "rectangle",
      fileId: "file-1",
    });

    // The files map (embedded image) survives byte-for-byte.
    expect(String(restored.files?.["file-1"]?.dataURL)).toBe(TINY_PNG_DATA_URL);
    expect(restored.files?.["file-1"]?.mimeType).toBe("image/png");
  });

  test("persists the appState subset and drops transient fields", () => {
    const scene = buildPersistedScene(
      [sampleElement()],
      sampleAppState(),
      sampleFiles()
    );

    expect(scene.schemaVersion).toBe(SCENE_SCHEMA_VERSION);
    expect(scene.appState.viewBackgroundColor).toBe("#fafafa");
    expect(scene.appState.currentItemStrokeColor).toBe("#ff0000");
    // Transient field excluded from the persisted subset.
    expect("collaborators" in scene.appState).toBe(false);
  });

  test("stamps the current schemaVersion", () => {
    const json = serializeSceneToJSON([], {}, {} as BinaryFiles);
    const parsed = JSON.parse(json) as { schemaVersion: number };
    expect(parsed.schemaVersion).toBe(SCENE_SCHEMA_VERSION);
  });

  test("migrates a pre-version (schemaVersion-less) blob to current", () => {
    const legacy = {
      elements: [sampleElement()],
      appState: { viewBackgroundColor: "#000000" },
      files: sampleFiles(),
    };

    const migrated = migrateScene(legacy);

    expect(migrated.schemaVersion).toBe(SCENE_SCHEMA_VERSION);
    expect(migrated.elements).toHaveLength(1);
    expect(String(migrated.files["file-1"]?.dataURL)).toBe(TINY_PNG_DATA_URL);
  });

  test("returns null for empty or invalid input so callers fall back to blank", () => {
    expect(deserializeScene(null)).toBeNull();
    expect(deserializeScene("")).toBeNull();
    expect(deserializeScene("{not json")).toBeNull();
  });
});
