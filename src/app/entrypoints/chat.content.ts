import { browser } from "wxt/browser";
import { defineContentScript } from "wxt/utils/define-content-script";
import { confirmed, identify, readChat, route } from "../../features/sync";
import type { Source } from "../../shared/lib/chat";

// Coalesce chat rendering bursts and renew the background writer lease.
const heartbeat = 3000;

export default defineContentScript({
  matches: ["https://claude.ai/*", "https://grok.com/*"],
  main(ctx) {
    let revision = 0;
    let dirty = true;
    let pending = false;
    let previous = "";
    const observer = new MutationObserver(() => {
      dirty = true;
    });
    observer.observe(document.body, { subtree: true, characterData: true, childList: true });
    ctx.onInvalidated(() => observer.disconnect());

    async function inspect(expected?: Source) {
      const start = revision;
      if (!expected) return identify();
      const rows = await confirmed(expected, () => readChat(expected), identify);
      if (start !== revision) throw new Error("Navigation");
      return rows;
    }
    browser.runtime.onMessage.addListener((request, _, reply) => {
      if (request?.kind === "refresh") {
        reset();
        reply(true);
        return;
      }
      if (request?.kind !== "inspect") return;
      inspect(request.expected).then(reply, () => reply(null));
      return true;
    });
    async function tick() {
      if (pending || ctx.isInvalid) return;
      pending = true;
      try {
        const current = document.hidden ? undefined : route(location.href, document.cookie);
        const fingerprint = JSON.stringify(current) || "";
        if (previous !== fingerprint) {
          revision++;
          dirty = true;
          previous = fingerprint;
        }
        if (!current) return;
        const changed = dirty;
        dirty = false;
        const success = await browser.runtime.sendMessage({
          kind: "watch",
          chat: current.chat,
          changed,
        });
        if (!success) dirty = true;
      } catch {
        dirty = true;
        if (!ctx.isInvalid) console.error("Chat observation failed");
      } finally {
        pending = false;
      }
    }
    function reset() {
      revision++;
      dirty = true;
      void browser.runtime.sendMessage({ kind: "release" }).catch(() => {
        console.error("Writer release failed");
      });
    }
    ctx.addEventListener(document, "visibilitychange", reset);
    ctx.addEventListener(window, "pagehide", reset);
    ctx.addEventListener(window, "wxt:locationchange", reset);
    ctx.setInterval(tick, heartbeat);
    void tick();
  },
});
