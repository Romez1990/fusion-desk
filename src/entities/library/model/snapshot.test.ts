import { expect, it } from "vitest";
import { key, type Source } from "../../../shared/lib/chat";
import { accountKey, archive, arrange, folderChange } from "./catalog";
import { applyVersion, emptyBlock, type Memory } from "./memory";
import { InvalidBackup, parseBackup, type Snapshot, UnsupportedBackup } from "./snapshot";
import type { Chat } from "./storage";

function fixture(): Snapshot {
  const source: Source = { service: "Grok", account: "test", org: "", chat: "source" };
  const chat: Chat = {
    ...source,
    id: key(source),
    updated: 100,
    conversation: "one",
    failedAt: 125,
    rows: [
      {
        id: "m",
        author: "user",
        text: "new",
        edit: { base: "old", text: "local" },
        marks: [[0, 2]],
        hidden: true,
        exact: 99,
      },
    ],
  };
  const b = emptyBlock("one", "Notes");
  b.links.push("two");
  b.prompts.push({ id: "prompt", action: "Контекст", template: "template" });
  applyVersion(b, 1, "<script>test</script>", 123);
  b.versions[0].used.push({ key: "used", hash: "test" });
  const memory: Memory = {
    revision: 3,
    blocks: [b],
    templates: [{ id: "template", title: "Template", text: "Test" }],
    orders: { two: [b.id] },
    labels: { [accountKey(chat)]: "Test" },
  };
  folderChange(memory, { id: "folder", title: "Folder", scope: "dialogs", parent: "" }, true);
  arrange(memory, "dialogs", "one", "folder");
  const deleted = { id: "old", title: "Deleted" };
  const rows = [{ ...chat, conversation: deleted.id }];
  const id = archive(memory, deleted, rows, false);
  return {
    version: 1,
    libraryId: "test",
    kind: "automatic",
    created: 150,
    schedule: { failures: 0, next: 200 },
    conversations: [
      { id: "one", title: "One" },
      { id: "two", title: "Two" },
    ],
    chats: [chat],
    archives: [{ id, rows }],
    memory,
    failedTitles: [{ id: "two", title: "Changed", time: 123 }],
  };
}

it("unit: keeps message conflicts, archive copies, linked versions, templates and inert text", () => {
  const file = fixture();
  expect(parseBackup(JSON.stringify(file))).toEqual(file);
});
it("unit: distinguishes broken JSON and unsupported snapshots", () => {
  expect(() => parseBackup("{")).toThrow(InvalidBackup);
  expect(() => parseBackup('{"version":2}')).toThrow(UnsupportedBackup);
});
it.each([
  ["duplicate dialog", (f: Snapshot) => f.conversations.push(f.conversations[0])],
  [
    "lost owner",
    (f: Snapshot) => {
      f.chats[0].conversation = "other";
    },
  ],
  ["invalid service", (f: Snapshot) => Object.assign(f.chats[0], { service: "other" })],
  ["duplicate message", (f: Snapshot) => f.chats[0].rows.push(f.chats[0].rows[0])],
  [
    "invalid span",
    (f: Snapshot) => {
      f.chats[0].rows[0].marks = [[2, 6]];
    },
  ],
  [
    "lost template",
    (f: Snapshot) => {
      f.memory.templates = [];
    },
  ],
  ["missing shortcut owner", (f: Snapshot) => f.memory.blocks[0].links.push("unknown")],
  [
    "duplicate version number",
    (f: Snapshot) => {
      f.memory.blocks[0].versions[0].number = 1;
    },
  ],
  [
    "no available versions",
    (f: Snapshot) => {
      f.memory.blocks[0].versions = [];
    },
  ],
  [
    "missing archive",
    (f: Snapshot) => {
      f.archives = [];
    },
  ],
  [
    "wrong archive owner",
    (f: Snapshot) => {
      f.archives[0].rows[0].conversation = "one";
    },
  ],
  [
    "folder cycle",
    (f: Snapshot) => {
      if (f.memory.folders) f.memory.folders[0].parent = "folder";
    },
  ],
  [
    "invalid retries",
    (f: Snapshot) => {
      f.schedule.failures = 3;
    },
  ],
  ["session data", (f: Snapshot) => Object.assign(f, { tabId: 123 })],
  [
    "unsafe key",
    (f: Snapshot) => {
      f.memory.orders = JSON.parse('{"__proto__":[]}');
    },
  ],
] as const)("unit: rejects %s before replacement", (_, change) => {
  const file = fixture();
  change(file);
  expect(() => parseBackup(JSON.stringify(file))).toThrow(InvalidBackup);
});
