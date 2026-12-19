import { expect, it } from "vitest";
import type { Chat } from "../entities/library";
import { chatLinks, services } from "../shared/lib/chat";
import { problems } from "./problems";

const tabs = services.map((service, id) => ({ id, windowId: 1, url: chatLinks[service] }));
const chat: Chat = {
  service: "Gemini",
  account: "alice",
  org: "",
  id: "a",
  conversation: "dialog",
  chat: "test",
  updated: 1,
  rows: [],
};
it("unit: counts missing services, duplicates and split windows independently", () => {
  const partial = tabs.slice(0, 3);
  expect(
    problems([...partial, { id: 5, url: chatLinks.Gemini, windowId: 2 }], [], 1).map(
      (row) => row.id,
    ),
  ).toEqual(["Gemini", "ChatGPT", "windows"]);
  expect(problems(partial, [], 1)).toHaveLength(1);
  expect(problems(tabs, [], 1)).toEqual([]);
});
it("unit: puts failed reads first and ignores active reads and expired pauses", () => {
  const reading = { ...chat, unfinished: true };
  const failed = { ...reading, id: "b", failedAt: 2 };
  expect(problems([], [reading, failed], 3)[0]).toMatchObject({ id: "b", error: true });
  expect(problems(tabs, [reading, failed], 3)).toHaveLength(1);
  expect(problems(tabs, [reading, { ...chat, pausedUntil: 3 }], 3)).toEqual([]);
  expect(problems(tabs, [{ ...chat, pausedUntil: 4 }], 3)[0]?.resume).toBe(true);
});
it("unit: keeps conflicts separate from a failed sync", () => {
  const rows = [
    { id: "1", author: "user" as const, text: "new", edit: { base: "old", text: "local" } },
  ];
  expect(problems(tabs, [{ ...chat, rows, failedAt: 1 }], 2).map((issue) => issue.error)).toEqual([
    true,
    false,
  ]);
});

it("unit: clears a failed title after a successful retry", () => {
  const title = { id: "dialog", title: "Updated", time: 5 };
  expect(problems(tabs, [], 6, [title])).toMatchObject([{ error: true, time: 5, title }]);
  expect(problems(tabs, [], 7, [])).toEqual([]);
});
