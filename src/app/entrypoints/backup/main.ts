import { browser } from "wxt/browser";
import { parseBackup, snapshot } from "../../../entities/library";

// Only the object URL crosses Chrome messaging, even for large libraries.
browser.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== browser.runtime.id || sender.tab || request?.kind !== "snapshot") return;
  if (request.run !== "manual" && request.run !== "automatic") return;
  snapshot(request.run)
    .then((file) => {
      const json = JSON.stringify(file);
      parseBackup(json);
      reply(URL.createObjectURL(new Blob([json], { type: "application/json" })));
    })
    .catch(() => {
      console.error("Library snapshot failed");
      reply(null);
    });
  return true;
});
