import { expect, it } from "vitest";
import { key, type Source } from "../../../shared/lib/chat";
import { timeline } from "./timeline";

function chat(service: Source["service"], exact?: number) {
  const source = { service, chat: "same", account: "test", org: "" };
  return {
    ...source,
    id: key(source),
    conversation: "dialog",
    updated: 100,
    rows: [
      {
        id: "same",
        author: "user" as const,
        text: service,
        ...(exact === undefined ? { estimated: 100 } : { exact }),
      },
    ],
  };
}
it("unit: keeps equal message and chat IDs separate across services", () => {
  expect(timeline([chat("Grok", 50), chat("Claude", 50)]).map((row) => row.message.text)).toEqual([
    "Claude",
    "Grok",
  ]);
});
it("unit: moves a message when exact time replaces its estimate", () => {
  const claude = chat("Claude", 50);
  expect(timeline([claude, chat("Grok")])[0]?.chat.service).toBe("Claude");
  expect(timeline([claude, chat("Grok", 20)])[0]?.chat.service).toBe("Grok");
});
