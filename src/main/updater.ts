// App updates from GitHub Releases (electron-updater), driven like T3 Code's: check in the
// background, show a button in the sidebar, download on click, restart to install.
import { app } from "electron";
import electronUpdater from "electron-updater";
import type { UpdateState } from "../shared/types";

const { autoUpdater } = electronUpdater;

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

let state: UpdateState = app.isPackaged
  ? { status: "idle", currentVersion: app.getVersion() }
  : { status: "disabled", currentVersion: app.getVersion(), error: "Updates work in the installed app." };
let onChange: (state: UpdateState) => void = () => {};

function set(next: Partial<UpdateState>): void {
  state = { ...state, ...next };
  onChange(state);
}

export const getUpdateState = (): UpdateState => state;

export function startUpdater(notify: (state: UpdateState) => void): void {
  onChange = notify;
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => set({ status: "checking", error: undefined }));
  autoUpdater.on("update-available", (info) =>
    set({ status: "available", version: info.version, notes: releaseNotes(info.releaseNotes), checkedAt: Date.now() }),
  );
  autoUpdater.on("update-not-available", () => set({ status: "idle", checkedAt: Date.now() }));
  autoUpdater.on("download-progress", (p) => set({ status: "downloading", percent: p.percent }));
  autoUpdater.on("update-downloaded", (info) => set({ status: "downloaded", version: info.version, percent: 100 }));
  autoUpdater.on("error", (error) =>
    set({ status: state.status === "downloading" ? "available" : "error", error: error?.message ?? String(error) }),
  );
  setTimeout(() => void checkForUpdates(), 10_000);
  setInterval(() => void checkForUpdates(), CHECK_EVERY_MS);
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged || state.status === "downloading" || state.status === "downloaded") return state;
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    set({ status: "error", error: error instanceof Error ? error.message : String(error) });
  }
  return state;
}

export async function downloadUpdate(): Promise<UpdateState> {
  if (state.status !== "available") return state;
  set({ status: "downloading", percent: 0 });
  try {
    await autoUpdater.downloadUpdate();
  } catch (error) {
    set({ status: "available", error: error instanceof Error ? error.message : String(error) });
  }
  return state;
}

/** Quits and runs the downloaded installer, which relaunches the app. */
export function installUpdate(): void {
  if (state.status === "downloaded") autoUpdater.quitAndInstall(true, true);
}

function releaseNotes(notes: unknown): string | undefined {
  if (typeof notes === "string") return notes.replace(/<[^>]+>/g, "").trim() || undefined;
  if (Array.isArray(notes)) return notes.map((n) => (n?.note ?? "") as string).join("\n").replace(/<[^>]+>/g, "").trim() || undefined;
  return undefined;
}
