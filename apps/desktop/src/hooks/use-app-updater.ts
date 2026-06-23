import { getVersion } from "@tauri-apps/api/app";
import { appCacheDir } from "@tauri-apps/api/path";
import { exists, remove } from "@tauri-apps/plugin-fs";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useEffect } from "react";
import { sileo } from "sileo";
import { create } from "zustand";
import {
  type GitHubRelease,
  getLatestRelease,
  normaliseTag,
  releaseTagUrl,
  semverGt,
} from "@/lib/github-releases";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

async function cleanInstallerCache() {
  try {
    const cacheDir = await appCacheDir();
    const updatesDir = `${cacheDir}updates`;
    if (await exists(updatesDir)) {
      await remove(updatesDir, { recursive: true });
    }
  } catch {
    // Cleanup failure is non-critical
  }
}

// ─── Update download store ────────────────────────────────────────────────────

/**
 * A release the in-app updater can't silently install (a beta pre-release).
 * Surfaced as a notification that links to the GitHub release page for a
 * manual download.
 */
export interface ManualUpdate {
  version: string;
  url: string;
  body?: string;
  date?: string;
  prerelease: boolean;
}

interface UpdateStore {
  checking: boolean;
  downloading: boolean;
  progress: number;
  available: Update | null;
  manualUpdate: ManualUpdate | null;
  setChecking: (v: boolean) => void;
  setDownloading: (v: boolean) => void;
  setProgress: (v: number) => void;
  setAvailable: (v: Update | null) => void;
  setManualUpdate: (v: ManualUpdate | null) => void;
}

export const useUpdateStore = create<UpdateStore>()((set) => ({
  checking: false,
  downloading: false,
  progress: 0,
  available: null,
  manualUpdate: null,
  setChecking: (v) => set({ checking: v }),
  setDownloading: (v) => set({ downloading: v }),
  setProgress: (v) => set({ progress: v }),
  setAvailable: (v) => set({ available: v }),
  setManualUpdate: (v) => set({ manualUpdate: v }),
}));

function toManualUpdate(release: GitHubRelease): ManualUpdate {
  const version = normaliseTag(release.tag_name);
  return {
    version,
    url: release.html_url || releaseTagUrl(version),
    body: release.body ?? undefined,
    date: release.published_at || undefined,
    prerelease: release.prerelease,
  };
}

function notifyManualUpdate(update: ManualUpdate) {
  useUpdateStore.getState().setManualUpdate(update);
  sileo.show({
    title: update.prerelease ? "Beta update available" : "Update Available",
    description: `Version ${update.version} is available to download.`,
    duration: 10_000,
    button: {
      title: "View release",
      onClick: () => {
        openUrl(update.url);
      },
    },
  });
}

// ─── Session guards ───────────────────────────────────────────────────────────

let sessionChecked = false;

/** Reset session guards so a future check can re-fire. */
export function resetUpdateSession(): void {
  sessionChecked = false;
}

// ─── Download & install ───────────────────────────────────────────────────────

export async function downloadAndInstall(update: Update) {
  const { setDownloading, setProgress } = useUpdateStore.getState();
  setDownloading(true);
  setProgress(0);

  const toastId = sileo.show({
    title: "Downloading update...",
    type: "loading",
    duration: null,
    description: "0%",
  }) as string;

  let totalBytes = 0;
  let downloadedBytes = 0;

  try {
    await update.downloadAndInstall((event) => {
      if (event.event === "Started" && event.data.contentLength) {
        totalBytes = event.data.contentLength;
      } else if (event.event === "Progress") {
        downloadedBytes += event.data.chunkLength;
        const progress =
          totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 0;
        setProgress(progress);
        sileo.show({
          title: "Downloading update...",
          type: "loading",
          duration: null,
          description: `${progress}%`,
          id: toastId,
        } as Parameters<typeof sileo.show>[0]);
      } else if (event.event === "Finished") {
        sileo.success({
          title: "Update downloaded",
          description: "Restarting app...",
          id: toastId,
        } as Parameters<typeof sileo.success>[0]);
      }
    });
    await cleanInstallerCache();
    await relaunch();
  } catch {
    sileo.error({
      title: "Update failed",
      description: "Please try again later.",
      id: toastId,
    } as Parameters<typeof sileo.error>[0]);
    setDownloading(false);
  }
}

// ─── Update check ─────────────────────────────────────────────────────────────

export async function checkForUpdate() {
  const { checking, downloading, setChecking, setAvailable, setManualUpdate } =
    useUpdateStore.getState();
  if (checking || downloading) return;

  setChecking(true);
  setAvailable(null);
  setManualUpdate(null);
  try {
    const betaEnabled = useAppSettingsStore.getState().betaUpdatesEnabled;
    const currentVersion = await getVersion();

    // Stable channel installs silently via the Tauri updater endpoint.
    const update = await check();
    if (update) {
      setAvailable(update);
      sileo.show({
        title: "Update Available",
        description: `Version ${update.version} is ready to install.`,
        duration: 10_000,
        button: {
          title: "Install",
          onClick: () => downloadAndInstall(update),
        },
      });
    }

    // Beta opt-in: offer the newest pre-release when it beats both the running
    // version and any stable update the silent updater just found.
    if (betaEnabled) {
      const release = await getLatestRelease({ includePrerelease: true });
      const beatsCurrent =
        release && semverGt(normaliseTag(release.tag_name), currentVersion);
      const beatsStable =
        !update ||
        (release && semverGt(normaliseTag(release.tag_name), update.version));
      if (release?.prerelease && beatsCurrent && beatsStable) {
        notifyManualUpdate(toManualUpdate(release));
      }
    }
  } catch {
    // Network unavailable or no release found — silent
  } finally {
    setChecking(false);
  }
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useAppUpdater() {
  const isInitialLoadDone = useAppSettingsStore((s) => s.isInitialLoadDone);
  const autoCheckForUpdates = useAppSettingsStore((s) => s.autoCheckForUpdates);

  useEffect(() => {
    if (!isInitialLoadDone) return;
    if (!autoCheckForUpdates) return;
    if (sessionChecked) return;
    sessionChecked = true;
    setTimeout(() => checkForUpdate(), 3000);
  }, [isInitialLoadDone, autoCheckForUpdates]);
}
