import { afterEach, expect, it, vi } from "vitest";
import {
  archive,
  arrange,
  Conflict,
  folderChange,
  moveBlock,
  path,
  place,
  purge,
  recover,
  removeFolder,
  toggleLink,
  transfer,
} from "./catalog";
import { applyVersion, Changed, emptyBlock, type Memory, retention, toggleVersion } from "./memory";
import type { Chat } from "./storage";

afterEach(() => {
  vi.useRealTimers();
});
function fixture() {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const dialog = { id: "a", title: "A" };
  const chat: Chat = {
    service: "Claude",
    account: "test",
    org: "test",
    chat: "one",
    id: "source",
    conversation: "a",
    updated: 123,
    rows: [
      {
        id: "r",
        author: "user",
        text: "hello",
        edit: { base: "hello", text: "new" },
        marks: [[0, 1]],
      },
    ],
  };
  const block = emptyBlock("a", "Notes");
  block.links.push("b");
  block.prompts.push({ action: "Контекст", id: "prompt", local: "test" });
  const memory: Memory = { revision: 0, orders: { b: [block.id] }, templates: [], blocks: [block] };
  return { dialog, chat, block, memory };
}
it("unit: moves a whole chat without moving memory or accepting a stale move", () => {
  const { chat, memory } = fixture();
  const moved = transfer(chat, "a", "b");
  expect(moved).toEqual({ ...chat, conversation: "b" });
  expect(memory.blocks[0].owner).toBe("a");
  expect(() => transfer(moved, "a", "c")).toThrow(Changed);
});
it("unit: restores a conversation with its original memory links and context order", () => {
  const { chat, memory, dialog, block } = fixture();
  const before = structuredClone(memory.blocks);
  const id = archive(memory, dialog, [chat], false);
  expect(block.archived).toBe(true);
  expect(() => recover(memory, id, [], [chat], new Set([chat.id]), Date.now())).toThrow(Conflict);
  expect(block.archived).toBe(true);
  expect(recover(memory, id, [], [chat], new Set(), Date.now())).toMatchObject({ dialog });
  expect(memory.blocks).toEqual(before);
  expect(memory.orders.b).toEqual([block.id]);
});
it("unit: requires the source owner and refuses recovery at the deadline", () => {
  const { chat, memory, dialog } = fixture();
  const id = archive(memory, dialog, [chat], true);
  expect(() => recover(memory, id, [], [chat], new Set(), 1000)).toThrow(Conflict);
  expect(purge(memory, 1000 + retention - 1)).toEqual([]);
  expect(() => recover(memory, id, [dialog], [chat], new Set(), 1000 + retention)).toThrow(
    Conflict,
  );
  expect(purge(memory, 1000 + retention)).toEqual([id]);
});
it("unit: keeps block history, prompts and shortcut identity across moves", () => {
  const { memory, block } = fixture();
  const before = structuredClone(block);
  toggleLink(memory, block, "b");
  const item = memory.trash?.[0];
  if (!item) throw new Error();
  moveBlock(memory, block, "");
  purge(memory, Date.now());
  recover(memory, item.id, [{ id: "b", title: "B" }], [], new Set(), Date.now());
  expect(block).toEqual({ ...before, owner: "" });
});
it("unit: never reuses a purged version number", () => {
  const { memory, block } = fixture();
  applyVersion(block, 1, "test", 1000);
  toggleVersion(block, 2);
  purge(memory, 1000 + retention - 1);
  expect(block.versions).toHaveLength(2);
  purge(memory, 1000 + retention);
  expect(block.versions).toHaveLength(1);
  applyVersion(block, 1, "next", 2000 + retention);
  expect(block.versions[0].number).toBe(3);
});
it.each(["dialogs", "templates", "", "a"])(
  "unit: protects folder identity, depth and ordering in %s",
  (scope) => {
    const { memory } = fixture();
    const parent = { scope, id: "p", parent: "", title: "Folder" };
    const child = { ...parent, parent: "p", id: "c" };
    folderChange(memory, parent, true);
    folderChange(memory, child, true);
    expect(() => folderChange(memory, { ...parent, parent: "c" })).toThrow(Conflict);
    expect(() => folderChange(memory, { ...child, parent: "" })).toThrow(Conflict);
    expect(() => removeFolder(memory, parent)).toThrow(Conflict);
    if (scope === "templates") memory.templates.push({ id: "x", title: "T", text: "test" });
    if (scope === "" || scope === "a") {
      const b = emptyBlock(scope, "T");
      b.id = "x";
      memory.blocks.push(b);
    }
    arrange(memory, scope, "x", "c", ["y", "x"]);
    expect(() => removeFolder(memory, child)).toThrow(Conflict);
    folderChange(memory, { ...parent, title: "Updated" });
    expect(path(memory, scope, "c").map((x) => x.title)).toEqual(["Updated", "Folder"]);
    expect(place(memory, scope, "x")).toEqual({ parent: "c", rank: 2 });
  },
);
it("unit: restores a dialog to root after its former folder was removed", () => {
  const { memory, dialog, chat } = fixture();
  const folder = { id: "p", parent: "", scope: "dialogs", title: "Test" };
  folderChange(memory, folder, true);
  arrange(memory, "dialogs", dialog.id, folder.id);
  const id = archive(memory, dialog, [chat], false);
  removeFolder(memory, folder);
  recover(memory, id, [], [chat], new Set(), Date.now());
  expect(place(memory, "dialogs", dialog.id).parent).toBe("");
});
