import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { beginRead, cleanup, failRead, find, linked, save } from "../../entities/library";
import { watcher } from "../../features/sync";
import { registerBackups } from "../backups";
import { subscribeIssues } from "../issues";

const sync = watcher({
  failed: failRead,
  linked: async (chat) => Boolean(await linked(chat)),
  find: async (source) => Boolean(await find(source)),
  inspect: (tab) => browser.tabs.sendMessage(tab, { kind: "inspect" }),
  read: async (tab, source) => {
    const known = await beginRead(source);
    if (!known) return null;
    return browser.tabs.sendMessage(tab, { kind: "inspect", expected: source, known });
  },
  write: (source, rows, current) => save(source, rows, undefined, current),
  now: Date.now,
});
export default defineBackground(() => {
  registerBackups(sync.suspend);
  void cleanup().catch(() => console.error("Trash cleanup failed"));
  void failRead().catch(() => console.error("Read recovery failed"));
  subscribeIssues((issues) => {
    void browser.action
      .setBadgeText({ text: issues.length ? String(issues.length) : "" })
      .catch(() => console.error("Badge update failed"));
  });
  browser.tabs.onRemoved.addListener((tab) => sync.release(tab));
  browser.runtime.onMessage.addListener((request, sender, reply) => {
    const tab = sender.tab?.id;
    if (tab === undefined || sender.frameId !== 0) return;
    if (request?.kind === "release") {
      sync.release(tab);
      reply(true);
      return;
    }
    if (request?.kind !== "watch") return;
    sync.watch(tab, request.chat, request.changed).then(reply, () => {
      console.error("Chat synchronization failed");
      reply(false);
    });
    return true;
  });
});
