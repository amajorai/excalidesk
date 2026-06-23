import { Button } from "@repo/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { Input } from "@repo/ui/input";
import { TooltipProvider } from "@repo/ui/tooltip";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { sileo } from "sileo";
import { ArchivePage } from "@/components/ArchivePage";
import { BottomToolbar } from "@/components/BottomToolbar";
import { CommandPalette } from "@/components/CommandPalette";
import { ExportDialog } from "@/components/ExportDialog";
import { TabBar } from "@/components/editor/TabBar";
import { FolderColorPicker } from "@/components/FolderColorPicker";
import { Gallery } from "@/components/Gallery";
import { NewProjectDialog } from "@/components/gallery/NewProjectDialog";
import { ImageEditor } from "@/components/ImageEditor";
import { SettingsPage } from "@/components/SettingsPage";
import { TrashPage } from "@/components/TrashPage";
import { ResizablePanel } from "@/components/ui/resizable-panel";
import { Toaster } from "@/components/ui/sonner";
import { useAppUpdater } from "@/hooks/use-app-updater";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { useWindowBounds } from "@/hooks/use-window-bounds";
import { setAxiomLoggingEnabled } from "@/lib/logger";
import { runMigrations } from "@/lib/migration";
import { initPostHog, trackPage } from "@/lib/posthog";
import * as sounds from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useFolderStore } from "@/stores/use-folder-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useNavigationStore } from "@/stores/use-navigation-store";
import { useSelectionStore } from "@/stores/use-selection-store";
import { useTabsStore } from "@/stores/use-tabs-store";

export type ViewMode = "3" | "4" | "5" | "row";
export type Page = "gallery" | "trash" | "settings" | "archive";

function UpdateChecker() {
  useAppUpdater();
  return null;
}

function WindowBoundsManager() {
  useWindowBounds();
  return null;
}

export default function App() {
  const [viewMode, setViewMode] = usePersistedViewMode(
    "view-mode:gallery",
    "4"
  );
  const [commandOpen, setCommandOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderColor, setNewFolderColor] = useState<string | null>(null);
  const [exportingThumbnail, setExportingThumbnail] =
    useState<ThumbnailItem | null>(null);
  const [exportingThumbnails, setExportingThumbnails] = useState<
    ThumbnailItem[]
  >([]);
  const [editorRightPanel, setEditorRightPanel] = useState<"settings" | null>(
    null
  );

  const saveProject = useGalleryStore((s) => s.saveProject);
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const isGalleryLoaded = useGalleryStore((s) => s.isLoaded);

  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const openTab = useTabsStore((s) => s.openTab);
  const openPageTab = useTabsStore((s) => s.openPageTab);

  // The tab strip is the single source of truth for what's on screen. `page` and
  // `editorVisible` are derived from the active tab so every existing
  // `page === X && !editorVisible` guard below keeps working unchanged.
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const editorVisible = activeTab?.kind === "project";
  const page: Page = activeTab?.kind === "page" ? activeTab.page : "gallery";

  // Keep the editor mounted for the most recently active project tab even while
  // a page tab is showing, so switching back preserves its in-memory UI state
  // (per-tab chrome, scroll, selection) instead of remounting from a snapshot.
  const lastProjectTabIdRef = useRef<string | null>(null);
  if (activeTab?.kind === "project") {
    lastProjectTabIdRef.current = activeTab.id;
  }
  const editorTabRaw = tabs.find((t) => t.id === lastProjectTabIdRef.current);
  const editorTab = editorTabRaw?.kind === "project" ? editorTabRaw : undefined;

  const { loadSettings, isInitialLoadDone, analyticsEnabled, loggingEnabled } =
    useAppSettingsStore();

  useEffect(() => {
    // App-data migration must finish first — it moves files from the old
    // appdata dir to the current one. Reading settings before it completes can
    // show stale data on upgrade from the rebranded build.
    (async () => {
      try {
        await runMigrations();
      } catch {
        // best-effort migration; still load settings
      }
      loadSettings();
    })();
  }, [loadSettings]);

  useEffect(() => {
    if (!isInitialLoadDone) return;
    initPostHog(analyticsEnabled);
    setAxiomLoggingEnabled(loggingEnabled);
  }, [isInitialLoadDone, analyticsEnabled, loggingEnabled]);

  useEffect(() => {
    trackPage(page);
  }, [page]);

  // Restore persisted tabs once gallery and settings are ready
  useEffect(() => {
    if (!(isInitialLoadDone && isGalleryLoaded)) return;
    void useTabsStore.getState().restorePersistedTabs();
  }, [isInitialLoadDone, isGalleryLoaded]);

  const { pendingPage, clearPending } = useNavigationStore();
  useEffect(() => {
    if (!pendingPage) return;
    openPageTab(pendingPage);
    clearPending();
  }, [pendingPage, clearPending, openPageTab]);

  if (!isInitialLoadDone) {
    return (
      <div className="flex h-screen items-center justify-center bg-muted">
        <div className="flex flex-col items-center gap-4">
          <div className="size-8 animate-spin rounded-full border-4 border-foreground border-t-transparent" />
          <p className="text-muted-foreground text-sm">Loading...</p>
        </div>
      </div>
    );
  }

  const requestExportThumbnail = (thumbnail: ThumbnailItem) => {
    setExportingThumbnail(thumbnail);
  };

  const requestExportThumbnails = (items: ThumbnailItem[]) => {
    setExportingThumbnails(items);
  };

  const handleExportSelected = () => {
    const { selectedIds } = useSelectionStore.getState();
    const { thumbnails: allThumbnails } = useGalleryStore.getState();
    const selected = allThumbnails.filter((t) => selectedIds.has(t.id));
    if (selected.length === 1) {
      requestExportThumbnail(selected[0]);
    } else if (selected.length > 1) {
      requestExportThumbnails(selected);
    }
  };

  const handleEditThumbnail = (thumbnail: ThumbnailItem) => {
    openTab(thumbnail);
  };

  // Single entry point for "navigate to a page" used by the tab strip's + menu
  // and the command palette.
  const goToPage = (p: Page) => {
    openPageTab(p);
  };

  const handleCreateProject = async (
    width: number,
    height: number,
    name: string
  ) => {
    const bgLayer: any = {
      id: crypto.randomUUID(),
      type: "shape",
      shapeType: "rect",
      name: "Background Layer",
      locked: true,
      visible: true,
      x: 0,
      y: 0,
      width,
      height,
      fill: "#ffffff",
      stroke: "",
      strokeWidth: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      cornerRadius: 0,
    };

    const previewDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdj+P///38ACfsD/QVkeKcAAAAASUVORK5CYII=";

    const id = await saveProject(
      null,
      name,
      previewDataUrl,
      [bgLayer],
      width,
      height
    );

    const newThumbnail = useGalleryStore
      .getState()
      .thumbnails.find((t) => t.id === id);
    if (newThumbnail) {
      handleEditThumbnail(newThumbnail);
    }
  };

  const contentClass =
    "relative mx-1 flex flex-1 flex-col overflow-hidden rounded-xl border-2 border-border bg-background";

  const editorThumbnail = editorTab
    ? thumbnails.find((t) => t.id === editorTab.thumbnailId)
    : null;

  const showGallery = page === "gallery" && !editorVisible;

  return (
    <TooltipProvider>
      <div
        className="flex h-screen min-h-0 flex-1 flex-col bg-muted"
        style={{ "--sidebar-width": "29rem" } as CSSProperties}
      >
        <div className="flex h-screen min-w-0 flex-1 flex-col bg-muted">
          <TabBar onPageChange={goToPage} />

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Main content column */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Gallery — always mounted so scroll/state survives navigation */}
              <div
                className={contentClass}
                data-dialog-container={showGallery ? "active" : undefined}
                style={{ display: showGallery ? "flex" : "none" }}
              >
                <Gallery
                  onExportClick={requestExportThumbnail}
                  onNewFolderClick={() => setNewFolderOpen(true)}
                  onNewProjectClick={() => setNewProjectOpen(true)}
                  onThumbnailClick={handleEditThumbnail}
                  viewMode={viewMode}
                />
              </div>

              {/* Editor — stays mounted while a project tab exists; right panel for settings */}
              {editorTab && editorThumbnail && (
                <div
                  className="mx-1 mb-1 flex flex-1 overflow-hidden"
                  style={{ display: editorVisible ? "flex" : "none" }}
                >
                  <div
                    className="relative flex flex-1 flex-col overflow-hidden rounded-xl border-2 border-border bg-background"
                    data-dialog-container={editorVisible ? "active" : undefined}
                  >
                    <ImageEditor
                      onClose={() => openPageTab("gallery")}
                      onExport={() => requestExportThumbnail(editorThumbnail)}
                      onOpenSettings={() =>
                        setEditorRightPanel((panel) =>
                          panel === "settings" ? null : "settings"
                        )
                      }
                      snapshot={editorTab.snapshot}
                      tabId={editorTab.id}
                      thumbnail={editorThumbnail}
                    />
                  </div>

                  {editorRightPanel === "settings" && (
                    <ResizablePanel
                      className="ml-1"
                      defaultWidth={600}
                      maxWidth={1100}
                      minWidth={400}
                      side="right"
                    >
                      <SettingsPage onClose={() => setEditorRightPanel(null)} />
                    </ResizablePanel>
                  )}
                </div>
              )}

              {/* Trash */}
              {page === "trash" && !editorVisible && (
                <TrashPage onClose={() => openPageTab("gallery")} />
              )}

              {/* Archive */}
              {page === "archive" && !editorVisible && (
                <ArchivePage onClose={() => openPageTab("gallery")} />
              )}

              {/* Settings */}
              {page === "settings" && !editorVisible && (
                <SettingsPage onClose={() => openPageTab("gallery")} />
              )}

              {showGallery && (
                <div className="mx-1 mb-1">
                  <BottomToolbar
                    onArchiveClick={() => openPageTab("archive")}
                    onExportSelected={handleExportSelected}
                    onNewFolderClick={() => setNewFolderOpen(true)}
                    onNewProjectClick={() => setNewProjectOpen(true)}
                    onSettingsClick={() => openPageTab("settings")}
                    onTrashClick={() => openPageTab("trash")}
                    onViewModeChange={setViewMode}
                    viewMode={viewMode}
                  />
                </div>
              )}
            </div>
          </div>

          {exportingThumbnail && (
            <ExportDialog
              onClose={() => setExportingThumbnail(null)}
              thumbnail={exportingThumbnail}
              useCurrentEditorState={editorVisible}
            />
          )}
          {exportingThumbnails.length > 0 && (
            <ExportDialog
              onClose={() => setExportingThumbnails([])}
              thumbnails={exportingThumbnails}
            />
          )}
          <NewProjectDialog
            onCreate={handleCreateProject}
            onOpenChange={setNewProjectOpen}
            open={newProjectOpen}
          />
          <Dialog
            onOpenChange={(open) => {
              open ? sounds.dialogOpen() : sounds.dialogClose();
              setNewFolderOpen(open);
              if (!open) {
                setNewFolderName("");
                setNewFolderColor(null);
              }
            }}
            open={newFolderOpen}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New Folder</DialogTitle>
              </DialogHeader>
              <Input
                autoFocus
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === "Enter" && newFolderName.trim()) {
                    await useFolderStore
                      .getState()
                      .createFolder(newFolderName.trim(), newFolderColor);
                    sileo.success({
                      title: `Folder "${newFolderName.trim()}" created`,
                    });
                    setNewFolderName("");
                    setNewFolderColor(null);
                    setNewFolderOpen(false);
                  }
                }}
                placeholder="Folder name"
                value={newFolderName}
              />
              <FolderColorPicker
                onChange={setNewFolderColor}
                value={newFolderColor}
              />
              <DialogFooter>
                <DialogClose
                  render={<Button onClick={sounds.click} variant="ghost" />}
                >
                  Cancel
                </DialogClose>
                <Button
                  disabled={!newFolderName.trim()}
                  onClick={async () => {
                    if (!newFolderName.trim()) return;
                    sounds.success();
                    await useFolderStore
                      .getState()
                      .createFolder(newFolderName.trim(), newFolderColor);
                    sileo.success({
                      title: `Folder "${newFolderName.trim()}" created`,
                    });
                    setNewFolderName("");
                    setNewFolderColor(null);
                    setNewFolderOpen(false);
                  }}
                >
                  Create
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <CommandPalette
            onNewFolder={() => setNewFolderOpen(true)}
            onNewProject={() => setNewProjectOpen(true)}
            onOpenChange={setCommandOpen}
            onPageChange={goToPage}
            open={commandOpen}
          />
          <Toaster />
          <UpdateChecker />
          <WindowBoundsManager />
        </div>
      </div>
    </TooltipProvider>
  );
}
