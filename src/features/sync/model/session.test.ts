import { afterEach, expect, it, vi } from "vitest";
import { key, type Source } from "../../../shared/lib/chat";
import { readChat, route } from "./adapters";
import { confirmed, writers } from "./session";

const source: Source = { service: "Claude", account: "a", org: "team", chat: "first" };

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([{ chat: "second" }, { account: "b" }, { org: "another" }, { service: "Grok" as const }])(
  "unit: discards late messages after %o changes",
  async (change) => {
    const pending = Promise.withResolvers<string>();
    let active = source;
    const write = vi.fn();
    const result = confirmed(
      source,
      () => pending.promise,
      async () => active,
    ).then(write);
    await Promise.resolve();
    active = { ...source, ...change };
    pending.resolve("Marker A");
    await expect(result).rejects.toThrow("Source changed");
    expect(write).not.toHaveBeenCalled();
  },
);

it("unit: refuses to read an unconfirmed chat", async () => {
  const read = vi.fn();
  await expect(
    confirmed(source, read, async () => ({ ...source, chat: "other" })),
  ).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});

it("unit: hands the writer lease to the second tab after close or timeout", () => {
  const lease = writers(10);
  const id = key(source);
  expect(lease.claim(1, id, 0)).toBe(true);
  expect(lease.claim(2, id, 1)).toBe(false);
  lease.release(1);
  expect(lease.claim(2, id, 2)).toBe(true);
  expect(lease.owns(1, id)).toBe(false);
  expect(lease.claim(1, id, 12)).toBe(true);
  expect(lease.owns(2, id)).toBe(false);
});

it.each([
  ["https://claude.ai/", "chat/", "lastActiveOrg"],
  ["https://grok.com/", "c/", "x-userid"],
])("unit: follows permanent addresses only on %s", (site, path, cookie) => {
  expect(route(`${site}new`, `${cookie}=a`)).toBeUndefined();
  expect(route(`${site + path}first`, "")).toBeUndefined();
  expect(route(`${site + path}first?q=2`, `${cookie}=a`)?.chat).toBe("first");
  expect(route(`${site + path}second`, `${cookie}=b`)?.identity).toBe("b");
});

it("unit: reads Claude text blocks and preserves repeated prompts", async () => {
  const row = { uuid: "one", sender: "human", content: [{ type: "text", text: "Marker A" }] };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        uuid: "first",
        chat_messages: [
          row,
          { uuid: "two", sender: "assistant", text: "Reply" },
          { ...row, uuid: "three" },
        ],
      }),
    ),
  );
  expect((await readChat(source)).map((r) => r.text)).toEqual(["Marker A", "Reply", "Marker A"]);
});

it("unit: reads only requested Grok responses in chronological order", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ responseNodes: [{ responseId: "one" }, { responseId: "two" }] }),
      )
      .mockResolvedValueOnce(
        Response.json({
          responses: [
            { responseId: "two", message: "Reply", sender: "assistant", createTime: "2026-02-02" },
            { responseId: "one", message: "Marker B", sender: "human", createTime: "2026-02-01" },
          ],
        }),
      ),
  );
  expect((await readChat({ ...source, service: "Grok", org: "" })).map((r) => r.text)).toEqual([
    "Marker B",
    "Reply",
  ]);
});
