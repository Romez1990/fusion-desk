import { browser } from "wxt/browser";
import { backupState, parseBackup, replaceLibrary, saveBackupState } from "../entities/library";
import { backupRunner } from "./backupRunner";

const alarmName = "fusion-desk-backup";
const recoveryDelay = 60_000;

export function registerBackups(suspend: <T>(task: () => Promise<T>) => Promise<T>) {
  const prefix = `blob:${browser.runtime.getURL("/")}`;
  const run = backupRunner({
    now: Date.now,
    load: backupState,
    save: saveBackupState,
    async file(kind) {
      await close();
      await browser.offscreen.createDocument({
        url: "backup.html",
        reasons: ["BLOBS"],
        justification: "Сформировать локальный файл JSON для скачивания бэкапа библиотеки.",
      });
      const url: unknown = await browser.runtime.sendMessage({ kind: "snapshot", run: kind });
      if (typeof url !== "string" || !url.startsWith(prefix)) throw new Error("Missing snapshot");
      return url;
    },
    download: (filename, url) =>
      browser.downloads.download({ url, filename, conflictAction: "uniquify", saveAs: false }),
    async inspect(active) {
      if (!active.url) return { result: "interrupted" };
      const [item] = await browser.downloads.search({ id: active.id, url: active.url });
      if (!item) return { result: "interrupted" };
      const time = item.endTime ? Date.parse(item.endTime) : undefined;
      if (item.state === "complete") return { result: "complete", time };
      if (item.state === "in_progress") return { result: "pending" };
      const result =
        item.error === "USER_CANCELED"
          ? "canceled"
          : item.error === "FILE_NO_SPACE"
            ? "space"
            : "interrupted";
      return { result, time };
    },
    close,
    alarm,
    notify,
    async read(url) {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Missing file");
      return parseBackup(await response.text());
    },
    replace: (file, now) => suspend(() => replaceLibrary(file, now)),
  });

  function recover() {
    console.error("Backup operation failed");
    void alarm(Date.now() + recoveryDelay).catch(() => console.error("Backup alarm failed"));
  }
  function check() {
    void run().catch(recover);
  }
  browser.alarms.onAlarm.addListener(({ name }) => {
    if (name === alarmName) check();
  });
  browser.runtime.onStartup.addListener(check);
  browser.downloads.onChanged.addListener(({ state }) => {
    if (state) check();
  });
  browser.downloads.onErased.addListener(check);
  browser.runtime.onMessage.addListener((request, sender, reply) => {
    if (
      request?.kind !== "backup" ||
      sender.id !== browser.runtime.id ||
      typeof request.epoch !== "string"
    )
      return;
    const page = sender.url?.split("#")[0];
    const library = page === browser.runtime.getURL("/library.html");
    if (!library && page !== browser.runtime.getURL("/popup.html")) return;
    if (
      request.action !== "start" &&
      !(
        library &&
        ((request.action === "configure" && typeof request.enabled === "boolean") ||
          (request.action === "restore" &&
            typeof request.url === "string" &&
            request.url.startsWith(prefix)))
      )
    )
      return;
    run(request).then(reply, () => {
      recover();
      reply(false);
    });
    return true;
  });
  check();
}
async function close() {
  const contexts = await browser.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts.length) await browser.offscreen.closeDocument();
}
async function alarm(when?: number) {
  if (when === undefined) await browser.alarms.clear(alarmName);
  else await browser.alarms.create(alarmName, { when });
}
async function notify(message: string) {
  const canvas = new OffscreenCanvas(64, 64);
  const icon = canvas.getContext("2d");
  if (!icon) throw new Error("Missing icon");
  icon.fillStyle = "#B91C1C";
  icon.fillRect(0, 0, 64, 64);
  icon.fillStyle = "white";
  icon.fillRect(28, 10, 8, 28);
  icon.fillRect(28, 46, 8, 8);
  const png = await canvas.convertToBlob();
  const data = btoa(String.fromCharCode(...new Uint8Array(await png.arrayBuffer())));
  await browser.notifications.create({
    type: "basic",
    iconUrl: `data:image/png;base64,${data}`,
    title: "Fusion Desk",
    message,
  });
}
