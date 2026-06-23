import { Button } from "@repo/ui/button";
import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Switch } from "@repo/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { appDataDir, join } from "@tauri-apps/api/path";
import {
  open as openDialog,
  save as saveDialog,
} from "@tauri-apps/plugin-dialog";
import {
  exists,
  readDir,
  readFile,
  remove,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import JSZip from "jszip";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Loader2,
  MessageCircle,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { sileo } from "sileo";
import {
  getSeasonDisplayEmoji,
  SEASONS,
  type SeasonalTheme,
} from "@/components/snow-flakes";
import {
  checkForUpdate,
  downloadAndInstall,
  useUpdateStore,
} from "@/hooks/use-app-updater";
import {
  APP_DATA_DIRS,
  APP_DATA_FILES,
  DATA_SCHEMA_VERSIONS,
  RETIRED_DATA_SCHEMA_KEYS,
} from "@/lib/data-versions";
import { closeDb, getDb, getSqliteSchemaVersion } from "@/lib/db";
import * as sounds from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

interface SettingsPageProps {
  onClose: () => void;
}

type SettingsTab = "general" | "storage" | "updates" | "privacy";

const TABS: { value: SettingsTab; label: string }[] = [
  { value: "general", label: "General" },
  { value: "storage", label: "Storage" },
  { value: "updates", label: "Updates" },
  { value: "privacy", label: "Privacy" },
];

export function SettingsPage({ onClose }: SettingsPageProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [isTransferring, setIsTransferring] = useState(false);
  const appTheme = useAppSettingsStore((s) => s.theme);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Content card */}
      <div
        className="relative mx-1 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border-2 border-border bg-background"
        data-dialog-container="active"
      >
        <div className="min-h-0 flex-1 overflow-auto px-6 pt-10 pb-6">
          <div className="mx-auto max-w-2xl">
            {activeTab === "general" && <GeneralSettings />}
            {activeTab === "storage" && (
              <StorageSettings onTransferChange={setIsTransferring} />
            )}
            {activeTab === "updates" && <UpdateSettings />}
            {activeTab === "privacy" && <PrivacySettings />}
          </div>
        </div>
      </div>

      {/* Bottom bar */}
      <div className="mx-1 mb-1 shrink-0">
        <div className="relative flex h-12 items-center bg-muted px-4">
          <Button
            aria-label="Close settings"
            disabled={isTransferring}
            onClick={() => {
              sounds.click();
              onClose();
            }}
            size="icon-sm"
            title="Close settings"
            type="button"
            variant="ghost"
          >
            <ArrowLeft className="size-4" />
          </Button>
          {/* Centered tabs */}
          <div className="absolute left-1/2 flex -translate-x-1/2 gap-1">
            {TABS.map((tab) => (
              <button
                className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                  activeTab === tab.value
                    ? "bg-muted-foreground/15 font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                } disabled:pointer-events-none disabled:opacity-40`}
                disabled={isTransferring}
                key={tab.value}
                onClick={() => {
                  sounds.click();
                  setActiveTab(tab.value);
                }}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>
          {/* Feedback button — fixed to viewport bottom-right */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="fixed right-5 bottom-16 z-50 flex size-14 items-center justify-center rounded-full border border-border bg-muted text-foreground shadow-lg transition-all hover:scale-110"
                onClick={() => {
                  sounds.click();
                  // biome-ignore lint/suspicious/noExplicitAny: userjot sdk
                  const uj = (window as any).uj;
                  const resolved =
                    appTheme === "system"
                      ? window.matchMedia("(prefers-color-scheme: dark)")
                          .matches
                        ? "dark"
                        : "light"
                      : appTheme;
                  uj?.setTheme?.(resolved);
                  uj?.showWidget?.();
                }}
                type="button"
              >
                <MessageCircle className="size-6" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">Send feedback</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

interface SettingRowProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}

function SettingRow({ title, description, children }: SettingRowProps) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
      <div className="flex-1 pr-4">
        <p className="font-medium text-sm">{title}</p>
        {description && (
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            {description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
function OnboardingSettings() {
  const setOnboardingCompleted = useAppSettingsStore(
    (s) => s.setOnboardingCompleted
  );

  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">
        Onboarding
      </p>
      <div>
        <SettingRow
          description="Replay the getting-started tour to rediscover features."
          title="Reset onboarding"
        >
          <Button
            onClick={() => {
              sounds.click();
              setOnboardingCompleted(false);
            }}
            size="sm"
          >
            <RefreshCw className="mr-1.5 size-3.5" />
            Reset
          </Button>
        </SettingRow>
      </div>
    </div>
  );
}

function ExperimentalSettings() {
  const { experimentalFeaturesEnabled, setExperimentalFeaturesEnabled } =
    useAppSettingsStore();
  return (
    <div className="space-y-4">
      <p className="mb-3 pl-2 font-medium text-muted-foreground text-xs">
        Experimental
      </p>
      <div className="space-y-2">
        <SettingRow
          description="Enable early-access features that are still in development. Changes take effect immediately."
          title="Experimental features"
        >
          <Switch
            checked={experimentalFeaturesEnabled}
            onCheckedChange={(v) => {
              v ? sounds.switchOn() : sounds.switchOff();
              setExperimentalFeaturesEnabled(v);
            }}
          />
        </SettingRow>
      </div>
    </div>
  );
}

function SoundsSettings() {
  const { soundsEnabled, setSoundsEnabled } = useAppSettingsStore();
  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">Sound</p>
      <div className="space-y-2">
        <SettingRow
          description="Play sounds for clicks, dialogs, switches, and other interactions."
          title="Sound Effects"
        >
          <Switch
            checked={soundsEnabled}
            onCheckedChange={(v) => {
              v ? sounds.switchOn() : sounds.switchOff();
              setSoundsEnabled(v);
            }}
          />
        </SettingRow>
      </div>
    </div>
  );
}

function GeneralSettings() {
  return (
    <div className="space-y-6">
      <h2 className="pl-2 font-semibold text-lg">General</h2>
      <AppearanceSettings />
      <SoundsSettings />
      <OnboardingSettings />
      <ExperimentalSettings />
    </div>
  );
}

function AppearanceSettings() {
  const {
    seasonalEffectsEnabled,
    setSeasonalEffectsEnabled,
    theme,
    setTheme,
    persistTabs,
    setPersistTabs,
    rememberWindowBounds,
    setRememberWindowBounds,
    previewSeasonTheme,
    setPreviewSeasonTheme,
  } = useAppSettingsStore();

  const [selectedPreviewSeason, setSelectedPreviewSeason] =
    useState<SeasonalTheme>("christmas");

  const selectedSeasonConfig = SEASONS.find(
    (s) => s.id === selectedPreviewSeason
  );

  const [previewTimer, setPreviewTimer] = useState<ReturnType<
    typeof setTimeout
  > | null>(null);

  const handlePreviewSeason = useCallback(() => {
    if (previewTimer) clearTimeout(previewTimer);
    setPreviewSeasonTheme(selectedPreviewSeason);
    const t = setTimeout(() => {
      setPreviewSeasonTheme(null);
      setPreviewTimer(null);
    }, 5000);
    setPreviewTimer(t);
  }, [previewTimer, setPreviewSeasonTheme, selectedPreviewSeason]);

  const [launchAtStartup, setLaunchAtStartupState] = useState<boolean | null>(
    null
  );

  useEffect(() => {
    import("@tauri-apps/plugin-autostart").then(({ isEnabled }) => {
      isEnabled()
        .then((v) => setLaunchAtStartupState(v))
        .catch(() => setLaunchAtStartupState(false));
    });
  }, []);

  const handleLaunchAtStartup = useCallback(async (enabled: boolean) => {
    try {
      const { enable, disable } = await import("@tauri-apps/plugin-autostart");
      if (enabled) {
        await enable();
      } else {
        await disable();
      }
      setLaunchAtStartupState(enabled);
    } catch {
      sileo.error({ title: "Failed to update launch at startup" });
    }
  }, []);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <SettingRow
          description="Open Excalidesk automatically when you log in to your computer."
          title="Launch at startup"
        >
          <Switch
            checked={launchAtStartup ?? false}
            disabled={launchAtStartup === null}
            onCheckedChange={(v) => {
              v ? sounds.switchOn() : sounds.switchOff();
              handleLaunchAtStartup(v);
            }}
          />
        </SettingRow>
        <SettingRow
          description="Reopen your last open projects when launching the app."
          title="Restore tabs on startup"
        >
          <Switch
            checked={persistTabs}
            onCheckedChange={(v) => {
              v ? sounds.switchOn() : sounds.switchOff();
              setPersistTabs(v);
            }}
          />
        </SettingRow>
        <SettingRow
          description="Save and restore window position and size between sessions."
          title="Remember window position & size"
        >
          <Switch
            checked={rememberWindowBounds}
            onCheckedChange={(v) => {
              v ? sounds.switchOn() : sounds.switchOff();
              setRememberWindowBounds(v);
            }}
          />
        </SettingRow>
      </div>
      <p className="pl-2 font-medium text-muted-foreground text-xs">
        Appearance
      </p>
      <SettingRow title="Theme">
        <Select onValueChange={(val: any) => setTheme(val)} value={theme}>
          <SelectTrigger
            className="w-32 border-none bg-transparent shadow-none focus:bg-transparent dark:bg-transparent"
            size="sm"
          >
            <SelectValue>
              {theme === "light" && (
                <>
                  <Sun className="size-4" />
                  Light
                </>
              )}
              {theme === "dark" && (
                <>
                  <Moon className="size-4" />
                  Dark
                </>
              )}
              {theme === "system" && (
                <>
                  <Monitor className="size-4" />
                  System
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="light">
              <Sun className="size-4" />
              Light
            </SelectItem>
            <SelectItem value="dark">
              <Moon className="size-4" />
              Dark
            </SelectItem>
            <SelectItem value="system">
              <Monitor className="size-4" />
              System
            </SelectItem>
          </SelectContent>
        </Select>
      </SettingRow>
      <Frame>
        <FrameHeader className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">Seasonal Effects</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                Show festive effects in the title bar during special dates.
              </p>
            </div>
            <Switch
              checked={seasonalEffectsEnabled}
              onCheckedChange={(v) => {
                v ? sounds.switchOn() : sounds.switchOff();
                setSeasonalEffectsEnabled(v);
              }}
            />
          </div>
        </FrameHeader>
        <FramePanel className="px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <Select
                onValueChange={(v) =>
                  setSelectedPreviewSeason(v as SeasonalTheme)
                }
                value={selectedPreviewSeason}
              >
                <SelectTrigger
                  className="w-full border-none bg-transparent shadow-none focus:bg-transparent dark:bg-transparent"
                  size="sm"
                >
                  <SelectValue>
                    {selectedSeasonConfig &&
                      `${getSeasonDisplayEmoji(selectedSeasonConfig)} ${selectedSeasonConfig.label}`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SEASONS.map((season) => (
                    <SelectItem key={season.id} value={season.id}>
                      {getSeasonDisplayEmoji(season)} {season.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              disabled={!!previewSeasonTheme}
              onClick={() => {
                sounds.click();
                handlePreviewSeason();
              }}
              size="sm"
            >
              {previewSeasonTheme ? "Previewing…" : "Preview"}
            </Button>
          </div>
        </FramePanel>
      </Frame>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

const progressLatest: Record<string, string> = {};

function ProgressDescription({ event }: { event: string }) {
  const [text, setText] = useState(() => progressLatest[event] ?? "Preparing…");
  useEffect(() => {
    // Sync in case events fired before mount
    if (progressLatest[event]) setText(progressLatest[event]);
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      progressLatest[event] = detail;
      setText(detail);
    };
    window.addEventListener(event, handler);
    return () => window.removeEventListener(event, handler);
  }, [event]);
  return <span>{text}</span>;
}

function StorageSettings({
  onTransferChange,
}: {
  onTransferChange: (active: boolean) => void;
}) {
  const [isPurging, setIsPurging] = useState(false);
  const [storageSize, setStorageSize] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportPhase, setExportPhase] = useState("Preparing…");
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importPhase, setImportPhase] = useState("Reading…");
  const [regenerating, setRegenerating] = useState(false);
  const [regenerateProgress, setRegenerateProgress] = useState("");
  const [isWiping, setIsWiping] = useState(false);

  useEffect(() => {
    onTransferChange(exporting || importing);
  }, [exporting, importing, onTransferChange]);

  const loadSize = useCallback(async () => {
    const { getRevisionStorageSize } = await import("@/lib/revision-storage");
    const size = await getRevisionStorageSize();
    setStorageSize(size);
  }, []);

  useEffect(() => {
    loadSize();
  }, [loadSize]);

  const handlePurge = async () => {
    setIsPurging(true);
    try {
      const { purgeAllRevisions } = await import(
        "@/stores/use-revision-store"
      ).then((m) => m.useRevisionStore.getState());
      await purgeAllRevisions();
      setStorageSize(0);
      sileo.success({ title: "All revision history deleted" });
    } catch {
      sileo.error({ title: "Failed to purge revision history" });
    } finally {
      setIsPurging(false);
    }
  };

  const handleRegeneratePreviews = useCallback(async () => {
    setRegenerating(true);
    setRegenerateProgress("Loading…");
    try {
      const { regeneratePreviewFromFull } = await import(
        "@/lib/thumbnail-storage"
      );
      const { useGalleryStore } = await import("@/stores/use-gallery-store");
      const { thumbnails, previewCache } = useGalleryStore.getState();
      const missing = thumbnails.filter((t) => !previewCache.has(t.id));
      let done = 0;
      for (const t of missing) {
        setRegenerateProgress(`${done}/${missing.length}`);
        const url = await regeneratePreviewFromFull(t.id);
        if (url) {
          useGalleryStore.setState((s) => ({
            previewCache: new Map(s.previewCache).set(t.id, url),
          }));
        }
        done++;
      }
      setRegenerateProgress("");
      sileo.success({
        title: `Regenerated ${done} preview${done === 1 ? "" : "s"}`,
      });
    } catch (err) {
      sileo.error({ title: `Failed: ${err}` });
    } finally {
      setRegenerating(false);
      setRegenerateProgress("");
    }
  }, []);

  const handleExport = useCallback(async () => {
    const savePath = await saveDialog({
      defaultPath: `excalidesk-backup-${new Date().toISOString().split("T")[0]}.zip`,
      filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
    });
    if (!savePath) return;

    setExporting(true);
    setExportProgress(0);
    setExportPhase("Preparing…");
    try {
      await sileo.promise(
        (async () => {
          const db = await getDb();
          await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
          const appData = await appDataDir();
          const zip = new JSZip();

          const emitToast = (msg: string) => {
            progressLatest["export-progress"] = msg;
            window.dispatchEvent(
              new CustomEvent("export-progress", { detail: msg })
            );
          };
          const setPhase = (label: string) => {
            setExportPhase(label);
            emitToast(label);
          };

          // Write manifest so future imports can check compatibility
          const appVersion = await getVersion();
          const sqliteVersion = await getSqliteSchemaVersion();
          const manifest = {
            schemaVersion: 1,
            appVersion,
            createdAt: new Date().toISOString(),
            dataSchemaVersions: {
              ...DATA_SCHEMA_VERSIONS,
              sqlite: sqliteVersion,
            },
          };
          zip.file("manifest.json", JSON.stringify(manifest, null, 2));

          setPhase("Backing up database…");
          for (const fname of APP_DATA_FILES) {
            try {
              zip.file(fname, await readFile(await join(appData, fname)));
            } catch {
              /* file may not exist */
            }
          }

          const dirLabels: Record<(typeof APP_DATA_DIRS)[number], string> = {
            thumbnails: "Backing up projects…",
            trash: "Backing up trash…",
            revisions: "Backing up revision history…",
            recovery: "Backing up recovery files…",
            scenes: "Backing up scenes…",
          };
          for (const dir of APP_DATA_DIRS) {
            const dirPath = await join(appData, dir);
            if (await exists(dirPath)) {
              setPhase(dirLabels[dir]);
              await addDirToZip(zip, dirPath, dir);
            }
          }

          setPhase("Compressing…");
          const zipData = await zip.generateAsync(
            {
              type: "uint8array",
              compression: "DEFLATE",
              compressionOptions: { level: 3 },
            },
            ({ percent, currentFile }) => {
              const p = Math.round(percent);
              setExportProgress(p);
              const name = currentFile?.split("/").pop() ?? "";
              emitToast(`${name ? `${name} · ` : ""}${p}%`);
            }
          );

          setPhase("Saving…");
          await writeFile(savePath, zipData);

          // Verify the written file starts with PK local-file-header magic
          const verify = await readFile(savePath);
          if (
            verify.length < 4 ||
            verify[0] !== 0x50 ||
            verify[1] !== 0x4b ||
            verify[2] !== 0x03 ||
            verify[3] !== 0x04
          ) {
            throw new Error(
              `Export wrote ${verify.length} bytes but ZIP magic is wrong: ${Array.from(
                verify.subarray(0, 4)
              )
                .map((x) => x.toString(16).padStart(2, "0"))
                .join(" ")}`
            );
          }
          setExportProgress(100);
        })(),
        {
          loading: {
            title: "Exporting backup…",
            description: <ProgressDescription event="export-progress" />,
            duration: 600_000,
            autopilot: { expand: 0 },
          },
          success: { title: "Full backup exported" },
          error: (err: unknown) => ({ title: `Export failed: ${err}` }),
        }
      );
    } catch {
      /* sileo handled display */
    } finally {
      setExporting(false);
      setExportProgress(0);
    }
  }, []);

  const handleConfirmImport = useCallback(async (zipPath: string) => {
    setImporting(true);
    setImportProgress(0);
    setImportPhase("Extracting…");
    let succeeded = false;

    const emitToast = (msg: string) => {
      progressLatest["import-progress"] = msg;
      window.dispatchEvent(new CustomEvent("import-progress", { detail: msg }));
    };
    const setPhase = (label: string) => {
      setImportPhase(label);
      emitToast(label);
    };

    const loadingId = sileo.info({
      id: "import-backup",
      title: "Restoring backup…",
      description: <ProgressDescription event="import-progress" />,
      duration: null,
      autopilot: { expand: 0 },
    } as Parameters<typeof sileo.info>[0]);

    // Wire up Tauri event → UI progress before invoking Rust
    const unlisten = await listen<{ pct: number; name: string }>(
      "import-progress",
      (event) => {
        const { pct, name } = event.payload;
        setImportProgress(pct);
        const section = name.split("/")[0];
        setPhase(`Restoring ${section}…`);
        emitToast(`${name.split("/").pop()} · ${pct}%`);
      }
    );

    try {
      setPhase("Checking backup compatibility…");
      // Read manifest from the ZIP to verify schema compatibility before touching the DB.
      // - Missing manifest is OK (legacy backups from before manifest support).
      // - Present but malformed → abort (don't risk corrupting current data).
      // - Present and any data schema version exceeds what this app supports → abort.
      const zipBytes = await readFile(zipPath);
      const peekZip = await JSZip.loadAsync(zipBytes);
      const manifestFile = peekZip.file("manifest.json");
      if (manifestFile) {
        let manifest: {
          dataSchemaVersions?: Record<string, number>;
        };
        try {
          manifest = JSON.parse(await manifestFile.async("string"));
        } catch {
          throw new Error(
            "Backup manifest is corrupt. Refusing to restore — file an issue if this backup was produced by a recent version."
          );
        }
        const backupVersions = manifest.dataSchemaVersions ?? {};
        const currentSqliteVersion = await getSqliteSchemaVersion();
        const currentVersions: Record<string, number> = {
          ...DATA_SCHEMA_VERSIONS,
          sqlite: currentSqliteVersion,
        };
        const retiredKeys = new Set<string>(RETIRED_DATA_SCHEMA_KEYS);
        for (const [key, backupVer] of Object.entries(backupVersions)) {
          // A surface this app has retired (e.g. aiProjects/embeddings) is
          // tolerated: older backups still list it, and rejecting would break
          // the contract's "newer backup restores on older app" guarantee. The
          // retired DATA itself is dropped on extract by the Rust skip rules.
          if (retiredKeys.has(key)) {
            continue;
          }
          const currentVer = currentVersions[key];
          if (currentVer === undefined) {
            // Backup carries a versioned surface this app doesn't know about
            // and that we haven't explicitly retired → a NEWER app made the
            // backup. Refuse to restore.
            throw new Error(
              `This backup contains data type "${key}" (v${backupVer}) that this version of the app doesn't recognise. Please update the app before restoring this backup.`
            );
          }
          if (backupVer > currentVer) {
            throw new Error(
              `This backup requires ${key} schema v${backupVer} but you are running v${currentVer}. Please update the app before restoring this backup.`
            );
          }
        }
      }

      setPhase("Extracting backup…");
      // Checkpoint the WAL into the main DB file before closing so no stale
      // WAL pages are left on disk to corrupt the restored database on reopen.
      try {
        const db = await getDb();
        await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // Non-fatal — best effort; the Rust side also cleans up WAL after extract.
      }
      // The compatibility gate above already ran in JS, but the Rust command is
      // the actual destructive op so it re-validates (defense in depth). Pass
      // the supported versions and retired keys so Rust never needs its own copy
      // of the source-of-truth version map.
      const supportedVersions: Record<string, number> = {
        ...DATA_SCHEMA_VERSIONS,
        sqlite: await getSqliteSchemaVersion(),
      };
      await closeDb();
      await invoke("import_backup", {
        zipPath,
        supportedVersions,
        retiredKeys: [...RETIRED_DATA_SCHEMA_KEYS],
      });
      unlisten();
      sileo.dismiss(loadingId);
      sileo.success({ title: "Backup restored. Restarting…" });
      succeeded = true;
    } catch (err) {
      unlisten();
      sileo.dismiss(loadingId);
      sileo.error({
        title: "Import failed",
        description: String(err),
        duration: null,
      });
    } finally {
      // Keep UI locked on success so nothing re-activates DB queries during
      // the restart window. Only re-enable on failure.
      if (!succeeded) {
        setImporting(false);
        setImportProgress(0);
      }
    }

    if (succeeded) {
      setTimeout(async () => {
        try {
          await relaunch();
        } catch (err) {
          setImporting(false);
          setImportProgress(0);
          sileo.error({
            title: "Restart failed — please relaunch manually",
            description: String(err),
            duration: null,
          });
        }
      }, 1500);
    }
  }, []);

  const handlePickImport = useCallback(async () => {
    const filePath = await openDialog({
      multiple: false,
      filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
    });
    if (!filePath) return;
    const zipPath = filePath as string;
    const toastId = sileo.warning({
      title: "Replace all current data?",
      description:
        "This will overwrite all your projects and settings. The app will restart automatically. This cannot be undone.",
      duration: null,
      button: {
        title: "Yes, restore backup",
        onClick: () => {
          sileo.dismiss(toastId);
          handleConfirmImport(zipPath);
        },
      },
    });
  }, [handleConfirmImport]);

  const handleConfirmWipe = useCallback(async () => {
    setIsWiping(true);
    try {
      await closeDb();
      const appData = await appDataDir();
      // gallery.db-wal/shm are write-ahead-log files SQLite recreates; include
      // them in wipe so a stale WAL doesn't replay on the next launch.
      for (const fname of [
        ...APP_DATA_FILES,
        "gallery.db-wal",
        "gallery.db-shm",
      ]) {
        try {
          await remove(await join(appData, fname));
        } catch {
          /* may not exist */
        }
      }
      for (const dir of APP_DATA_DIRS) {
        try {
          const dirPath = await join(appData, dir);
          if (await exists(dirPath)) {
            await remove(dirPath, { recursive: true });
          }
        } catch {
          /* may not exist */
        }
      }
      sileo.success({ title: "Workspace wiped. Restarting…" });
      await relaunch();
    } catch (err) {
      sileo.error({ title: `Wipe failed: ${err}` });
      setIsWiping(false);
    }
  }, []);

  const busy = exporting || importing;

  const sizeLabel =
    storageSize === null
      ? "Calculating…"
      : storageSize === 0
        ? "0 MB"
        : formatBytes(storageSize);

  return (
    <div className="space-y-6">
      <h2 className="pl-2 font-semibold text-lg">Storage</h2>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Backup &amp; Restore
        </p>
        <div className="space-y-2">
          <SettingRow
            description="All projects, images, revision history, and settings."
            title="Export Full Backup"
          >
            <Button
              className="relative overflow-hidden"
              disabled={busy}
              onClick={() => {
                sounds.download();
                handleExport();
              }}
              size="sm"
            >
              {exporting && (
                <span
                  className="absolute inset-0 bg-primary/20 transition-[width] duration-200"
                  style={{ width: `${exportProgress}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                {exporting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Download className="size-4" />
                )}
                {exporting ? (
                  <>
                    <span>{exportPhase}</span>
                    {exportProgress > 0 && (
                      <span className="shrink-0">{exportProgress}%</span>
                    )}
                  </>
                ) : (
                  "Export"
                )}
              </span>
            </Button>
          </SettingRow>
          <SettingRow
            description="Restore from a previously exported backup ZIP."
            title="Import Backup"
          >
            <Button
              className="relative overflow-hidden"
              disabled={busy}
              onClick={() => {
                sounds.click();
                handlePickImport();
              }}
              size="sm"
            >
              {importing && (
                <span
                  className="absolute inset-0 bg-primary/20 transition-[width] duration-200"
                  style={{ width: `${importProgress}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                {importing ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                {importing ? (
                  <>
                    <span>{importPhase}</span>
                    {importProgress > 0 && (
                      <span className="shrink-0">{importProgress}%</span>
                    )}
                  </>
                ) : (
                  "Import"
                )}
              </span>
            </Button>
          </SettingRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Maintenance
        </p>
        <div>
          <SettingRow
            description="Regenerate preview images for items missing thumbnails."
            title="Regenerate Previews"
          >
            <Button
              disabled={regenerating || busy}
              onClick={() => {
                sounds.click();
                handleRegeneratePreviews();
              }}
              size="sm"
              variant="default"
            >
              {regenerating ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  {regenerateProgress || "Regenerating…"}
                </>
              ) : (
                <>
                  <RefreshCw className="mr-2 size-4" />
                  Regenerate
                </>
              )}
            </Button>
          </SettingRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Danger Zone
        </p>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">Purge Revision History</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                Remove all saved revision checkpoints to free up disk space.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                disabled={isPurging || storageSize === 0 || busy}
                onClick={() => {
                  sounds.delete_();
                  handlePurge();
                }}
                size="sm"
                variant="destructive"
              >
                <Trash2 className="mr-2 size-4" />
                {isPurging ? "Purging…" : `Purge ${sizeLabel}`}
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">Delete Workspace</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                Permanently delete all projects, images, settings, and revision
                history. This cannot be undone.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                disabled={isWiping || busy}
                onClick={() => {
                  const toastId = sileo.warning({
                    title: "Delete everything permanently?",
                    description:
                      "All projects, images, thumbnails, revision history, and settings will be wiped. The app will restart. This cannot be undone.",
                    duration: null,
                    button: {
                      title: "Yes, delete everything",
                      onClick: () => {
                        sileo.dismiss(toastId);
                        handleConfirmWipe();
                      },
                    },
                  });
                }}
                size="sm"
                variant="destructive"
              >
                <Trash2 className="mr-2 size-4" />
                {isWiping ? "Wiping…" : "Wipe"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PrivacySettings() {
  const {
    analyticsEnabled,
    setAnalyticsEnabled,
    loggingEnabled,
    setLoggingEnabled,
    saveSearchHistory,
    setSaveSearchHistory,
  } = useAppSettingsStore();

  return (
    <div className="space-y-6">
      <h2 className="pl-2 font-semibold text-lg">Privacy</h2>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">Search</p>
        <div>
          <SettingRow
            description="Save recent searches in Home, Discovery, and Trash. Up to 10 per page."
            title="Search History"
          >
            <Switch
              checked={saveSearchHistory}
              onCheckedChange={(v) => {
                v ? sounds.switchOn() : sounds.switchOff();
                setSaveSearchHistory(v);
              }}
            />
          </SettingRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Analytics &amp; Telemetry
        </p>
        <div className="space-y-2">
          <SettingRow
            description="Helps us understand how you use the app so we can improve it. No personal data is collected."
            title="Product Analytics"
          >
            <Switch
              checked={analyticsEnabled}
              onCheckedChange={(v) => {
                v ? sounds.switchOn() : sounds.switchOff();
                setAnalyticsEnabled(v);
              }}
            />
          </SettingRow>
          <SettingRow
            description="Sends app logs and error reports to help diagnose issues."
            title="Diagnostic Logging"
          >
            <Switch
              checked={loggingEnabled}
              onCheckedChange={(v) => {
                v ? sounds.switchOn() : sounds.switchOff();
                setLoggingEnabled(v);
              }}
            />
          </SettingRow>
        </div>
      </div>
    </div>
  );
}

// Strip a trailing commit reference like " ([8d12463](https://…/commit/…))".
const COMMIT_REF_RE = /\s*\(\[[0-9a-f]{6,40}\]\([^)]*\)\)\s*$/i;
// Reduce a markdown link "[text](url)" down to just its text.
const MD_LINK_RE = /\[([^\]]+)\]\([^)]*\)/g;
const HEADING_PREFIX_RE = /^#+\s*/;
const META_LINE_RE = /^\*\*(Full Changelog|All Commits)\*\*/i;
const DOWNLOADS_HEADING_RE = /^##\s+Downloads/i;

function cleanReleaseLine(text: string): string {
  return text
    .replace(COMMIT_REF_RE, "")
    .replace(MD_LINK_RE, "$1")
    .replaceAll("**", "")
    .trim();
}

interface ReleaseLine {
  kind: "h2" | "h3" | "li" | "p";
  text: string;
}

function parseReleaseNotes(body: string): ReleaseLine[] {
  const lines: ReleaseLine[] = [];
  for (const raw of body.split("\n")) {
    const trimmed = raw.trim();
    // The generated changelog ends with a Downloads table that is noise in-app.
    if (DOWNLOADS_HEADING_RE.test(trimmed)) {
      break;
    }
    if (!trimmed || META_LINE_RE.test(trimmed)) {
      continue;
    }
    if (trimmed.startsWith("### ")) {
      lines.push({ kind: "h3", text: cleanReleaseLine(trimmed.slice(4)) });
    } else if (trimmed.startsWith("## ")) {
      lines.push({ kind: "h2", text: cleanReleaseLine(trimmed.slice(3)) });
    } else if (trimmed.startsWith("#")) {
      lines.push({
        kind: "h2",
        text: cleanReleaseLine(trimmed.replace(HEADING_PREFIX_RE, "")),
      });
    } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      lines.push({ kind: "li", text: cleanReleaseLine(trimmed.slice(2)) });
    } else {
      lines.push({ kind: "p", text: cleanReleaseLine(trimmed) });
    }
  }
  return lines.filter((l) => l.text.length > 0);
}

function ReleaseNotes({ body }: { body: string }) {
  const lines = parseReleaseNotes(body);
  if (lines.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto rounded-md bg-background/60 p-3 text-xs">
      {lines.map((line, i) => {
        // Notes are static once rendered, so index keys are safe here.
        const key = `${i}-${line.kind}`;
        if (line.kind === "h2") {
          return (
            <p className="font-semibold text-sm" key={key}>
              {line.text}
            </p>
          );
        }
        if (line.kind === "h3") {
          return (
            <p className="pt-1 font-medium text-muted-foreground" key={key}>
              {line.text}
            </p>
          );
        }
        if (line.kind === "li") {
          return (
            <div className="flex gap-1.5" key={key}>
              <span className="text-muted-foreground">•</span>
              <span>{line.text}</span>
            </div>
          );
        }
        return (
          <p className="text-muted-foreground" key={key}>
            {line.text}
          </p>
        );
      })}
    </div>
  );
}

function UpdateSettings() {
  const {
    autoCheckForUpdates,
    setAutoCheckForUpdates,
    betaUpdatesEnabled,
    setBetaUpdatesEnabled,
  } = useAppSettingsStore();
  const { checking, downloading, progress, available, manualUpdate } =
    useUpdateStore();
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);

  useEffect(() => {
    getVersion()
      .then(setCurrentVersion)
      .catch(() => {});
  }, []);

  const handleCheckNow = useCallback(async () => {
    await checkForUpdate();
    const state = useUpdateStore.getState();
    if (!(state.available || state.manualUpdate)) {
      sileo.success({
        title: "You're up to date",
        description: currentVersion
          ? `Version ${currentVersion} is the latest.`
          : undefined,
      });
    }
  }, [currentVersion]);

  const handleInstall = useCallback(async () => {
    if (available) {
      await downloadAndInstall(available);
    }
  }, [available]);

  const handleBetaToggle = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        sounds.switchOn();
      } else {
        sounds.switchOff();
      }
      // Persist first so checkForUpdate() reads the new channel, then re-check
      // immediately instead of waiting for the next launch's auto-check.
      await setBetaUpdatesEnabled(enabled);
      await checkForUpdate();
    },
    [setBetaUpdatesEnabled]
  );

  return (
    <div className="space-y-6">
      <h2 className="pl-2 font-semibold text-lg">Updates</h2>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Version
        </p>
        <div className="space-y-2">
          <SettingRow
            description={
              currentVersion ? `Current version: ${currentVersion}` : undefined
            }
            title="Excalidesk"
          >
            <div className="flex items-center gap-2">
              {available && !downloading && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary text-xs">
                  v{available.version} available
                </span>
              )}
              <Button
                disabled={checking || downloading}
                onClick={() => {
                  sounds.click();
                  handleCheckNow();
                }}
                size="sm"
                variant="ghost"
              >
                <RefreshCw
                  className={`mr-2 size-4 ${checking ? "animate-spin" : ""}`}
                />
                {checking ? "Checking…" : "Check for updates"}
              </Button>
            </div>
          </SettingRow>
          {available && (
            <div className="rounded-lg bg-muted/50 p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="font-medium text-sm">
                    Version {available.version} is available
                  </p>
                  {available.date && (
                    <p className="text-muted-foreground text-xs">
                      Released{" "}
                      {new Date(available.date).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </p>
                  )}
                </div>
                <Button
                  disabled={downloading}
                  onClick={() => {
                    sounds.download();
                    handleInstall();
                  }}
                  size="sm"
                >
                  <Download className="mr-2 size-4" />
                  {downloading ? "Installing…" : "Update now"}
                </Button>
              </div>
              {available.body && <ReleaseNotes body={available.body} />}
              {downloading && (
                <div className="mt-3 space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-primary/20">
                    <div
                      className="h-full bg-primary transition-all duration-300"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">{progress}%</p>
                </div>
              )}
            </div>
          )}
          {manualUpdate && (
            <div className="rounded-lg bg-muted/50 p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-sm">
                      Version {manualUpdate.version} is available
                    </p>
                    {manualUpdate.prerelease && (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary text-xs">
                        Beta
                      </span>
                    )}
                  </div>
                  {manualUpdate.date && (
                    <p className="text-muted-foreground text-xs">
                      Released{" "}
                      {new Date(manualUpdate.date).toLocaleDateString(
                        undefined,
                        { year: "numeric", month: "long", day: "numeric" }
                      )}
                    </p>
                  )}
                </div>
                <Button
                  onClick={() => {
                    sounds.click();
                    openUrl(manualUpdate.url);
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ExternalLink className="mr-2 size-4" />
                  View release
                </Button>
              </div>
              {manualUpdate.body && <ReleaseNotes body={manualUpdate.body} />}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Preferences
        </p>
        <div className="space-y-2">
          <SettingRow
            description="Automatically check for updates when the app starts"
            title="Check for updates automatically"
          >
            <Switch
              checked={autoCheckForUpdates}
              onCheckedChange={(v) => {
                v ? sounds.switchOn() : sounds.switchOff();
                setAutoCheckForUpdates(v);
              }}
            />
          </SettingRow>
          <SettingRow
            description="Get early beta releases. These are pre-release builds and may be unstable."
            title="Receive beta updates"
          >
            <Switch
              checked={betaUpdatesEnabled}
              onCheckedChange={handleBetaToggle}
            />
          </SettingRow>
        </div>
      </div>
    </div>
  );
}

async function addDirToZip(
  zip: JSZip,
  dirPath: string,
  zipPrefix: string
): Promise<void> {
  const entries = await readDir(dirPath);
  for (const entry of entries) {
    if (!entry.name) continue;
    const fullPath = await join(dirPath, entry.name);
    const zipPath = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory) {
      await addDirToZip(zip, fullPath, zipPath);
    } else {
      // Pass Promise — JSZip resolves lazily during generateAsync so only
      // one file is in memory at a time instead of all files upfront.
      zip.file(zipPath, readFile(fullPath));
    }
  }
}
