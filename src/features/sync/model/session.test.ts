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

it("unit: follows empty Claude replies without bypassing missing parents", async () => {
  const prompt = { sender: "human", text: "same" };
  vi.stubGlobal("fetch", async () =>
    Response.json({
      uuid: source.chat,
      chat_messages: [
        { ...prompt, uuid: "a" },
        { uuid: "b", sender: "assistant", text: " ", parent_message_uuid: "a" },
        { ...prompt, uuid: "c", parent_message_uuid: "b" },
        { uuid: "d", sender: "assistant", text: "reply", parent_message_uuid: "missing" },
      ],
    }),
  );
  expect((await readChat(source)).map(({ id, parent }) => [id, parent])).toEqual([
    ["a", undefined],
    ["c", "a"],
    ["d", "missing"],
  ]);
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

it.each(["complete", "missing", "changed", "automatic"])(
  "unit: handles %s Grok multi-batch reads",
  async (mode) => {
    const responses = Array.from({ length: 51 }, (_, index) => ({
      responseId: String(index),
      sender: "human",
      message: "test",
      createTime: "2026-02-01",
    }));
    vi.stubGlobal("location", { href: "https://grok.com/c/first" });
    vi.stubGlobal("document", { cookie: mode === "changed" ? "x-userid=b" : "x-userid=a" });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ responseNodes: responses }))
      .mockResolvedValueOnce(Response.json({ responses: responses.slice(0, 50) }))
      .mockResolvedValueOnce(
        Response.json({ responses: mode === "missing" ? [] : responses.slice(50) }),
      );
    vi.stubGlobal("fetch", fetch);
    const read = readChat({ ...source, service: "Grok", org: "" }, mode !== "automatic");
    if (mode === "complete") {
      const result = await read;
      expect(result).toHaveLength(51);
      expect(result[50]?.exact).toBe(Date.parse("2026-02-01"));
    } else
      await expect(read).rejects.toThrow(
        mode === "changed"
          ? "Navigation"
          : mode === "missing"
            ? "Incomplete batch"
            : "Manual import required",
      );
    expect(fetch).toHaveBeenCalledTimes(mode === "automatic" ? 1 : mode === "changed" ? 2 : 3);
  },
);

it("unit: refreshes the latest Grok messages in one request after manual import", async () => {
  const responses = Array.from({ length: 51 }, (_, index) => ({
    responseId: String(index),
    sender: "human",
    message: "test",
  }));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ responseNodes: responses }))
    .mockResolvedValueOnce(Response.json({ responses: responses.slice(1) }));
  vi.stubGlobal("fetch", fetch);
  const rows = await readChat(
    { ...source, service: "Grok", org: "" },
    false,
    undefined,
    responses.slice(0, 50).map((row) => row.responseId),
  );
  expect(rows.at(-1)?.id).toBe("50");
  expect(fetch).toHaveBeenCalledTimes(2);
});
