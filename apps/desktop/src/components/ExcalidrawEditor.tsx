import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { ComponentProps } from "react";

type RenderTopRightUI = ComponentProps<typeof Excalidraw>["renderTopRightUI"];

export type ExcalidrawSceneChange = (
  elements: readonly OrderedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles
) => void;

interface ExcalidrawEditorProps {
  /** Initial scene data to load. A blank canvas is shown when omitted. */
  initialData?: ExcalidrawInitialDataState | null;
  /** Fired on every scene mutation so a later unit can persist the scene. */
  onChange?: ExcalidrawSceneChange;
  /** Receives the imperative API once Excalidraw has mounted. */
  onApiReady?: (api: ExcalidrawImperativeAPI) => void;
  /** Theme passthrough for the canvas chrome. */
  theme?: "light" | "dark";
  /** Custom UI rendered in the canvas top-right corner (launcher buttons). */
  renderTopRightUI?: RenderTopRightUI;
}

/**
 * Thin wrapper around the open-source Excalidraw canvas. Excalidraw requires a
 * parent with an explicit height, so the wrapper owns a full-size flex container.
 */
export function ExcalidrawEditor({
  initialData,
  onChange,
  onApiReady,
  theme,
  renderTopRightUI,
}: ExcalidrawEditorProps) {
  return (
    <div className="flex h-full min-h-0 w-full flex-1">
      <Excalidraw
        excalidrawAPI={onApiReady}
        initialData={initialData ?? undefined}
        onChange={onChange}
        renderTopRightUI={renderTopRightUI}
        theme={theme}
      />
    </div>
  );
}
