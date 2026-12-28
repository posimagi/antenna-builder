// Downloads a release and puts it in place of this one when the app is closed. A file of its own, so that the app doesn't load it at every start.
import { autoUpdater } from "electron-updater";

export async function getUpdate(onShare: (share: number) => void): Promise<void> {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.removeAllListeners("download-progress").on("download-progress", (p) => onShare(p.percent / 100));
  const r = await autoUpdater.checkForUpdates();
  if (!r?.isUpdateAvailable) throw new Error("The release has no file for this system.");
  await autoUpdater.downloadUpdate();
}
