import { browser } from "wxt/browser";

export type BackupCommand =
  | { action: "start" }
  | { action: "configure"; enabled: boolean }
  | { action: "restore"; url: string };

export function requestBackup(epoch: string, command: BackupCommand) {
  return browser.runtime.sendMessage({ kind: "backup", epoch, ...command });
}
