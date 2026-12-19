import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { find, linked, save } from "../../entities/library";
import { writers } from "../../features/sync";
import { key, type Source } from "../../shared/lib/chat";

// Allow two missed heartbeats before another visible tab takes over.
const leases = writers(9000);

export default defineBackground(() => {
  browser.tabs.onRemoved.addListener((tab) => leases.release(tab));
  browser.runtime.onMessage.addListener((request, sender, reply) => {
    const tab = sender.tab?.id;
    if (tab === undefined || sender.frameId !== 0) return;
    if (request?.kind === "release") {
      leases.release(tab);
      reply(true);
      return;
    }
    if (request?.kind !== "watch") return;
    watch(tab, request.chat, request.changed).then(reply, () => {
      console.error("Chat synchronization failed");
      reply(false);
    });
    return true;
  });
});

async function watch(tab: number, chat: string, changed: boolean) {
  if (!changed) return leases.renew(tab, Date.now());
  if (!(await linked(chat))) return true;
  const source: Source | null = await browser.tabs.sendMessage(tab, { kind: "inspect" });
  if (!source || source.chat !== chat || !(await find(source))) {
    leases.release(tab);
    return false;
  }
  const id = key(source);
  if (!leases.claim(tab, id, Date.now())) return false;
  const rows = await browser.tabs.sendMessage(tab, { kind: "inspect", expected: source });
  if (!rows || !leases.owns(tab, id)) return false;
  await save(source, rows);
  return true;
}
