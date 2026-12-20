import { beforeEach, expect, it, vi } from "vitest";
import { Changed, emptyBlock, retention } from "./memory";
import { parseBackup, type Snapshot } from "./snapshot";
import { backupState, bindPage, create, replaceLibrary, snapshot } from "./storage";

// A failed write aborts only the tables covered by its transaction.
const db = vi.hoisted(() => ({
  rows: new Map<string, unknown[]>(),
  fail: "",
  read: [] as string[],
}));
vi.mock("dexie", () => ({
  liveQuery: vi.fn(),
  default: class {
    generation = 0;
    version() {
      this.generation++;
      return { stores: vi.fn() };
    }
    table(name: string) {
      const current = this.generation;
      const database = this;
      function rows() {
        if (database.generation !== current) throw new Error("Stale Dexie table");
        return db.rows.get(name) ?? [];
      }
      function add(value: unknown) {
        if (name === "memory" && db.fail) throw new DOMException("Test failure", db.fail);
        db.rows.set(name, [...rows(), structuredClone(value)]);
      }
      function first() {
        return structuredClone(rows()[0]);
      }
      return {
        name,
        add,
        get: first,
        put: (value: unknown) => db.rows.set(name, [structuredClone(value)]),
        toCollection: () => ({ first }),
        toArray: () => structuredClone(rows()),
        clear: () => db.rows.delete(name),
        bulkAdd: (values: unknown[]) => {
          for (const v of values) add(v);
        },
      };
    }
    async transaction(
      mode: string,
      tables: { name: string }[] | { name: string },
      task: () => Promise<unknown>,
    ) {
      const names = (Array.isArray(tables) ? tables : [tables]).map((t) => t.name);
      if (mode === "r") db.read = names;
      const before = structuredClone(db.rows);
      try {
        return await task();
      } catch (error) {
        for (const name of names) db.rows.set(name, before.get(name) ?? []);
        throw error;
      }
    }
  },
}));

beforeEach(async () => {
  db.rows.clear();
  db.fail = "";
  await backupState();
  await create("Original");
});
async function replacement() {
  const file: Snapshot = await snapshot("manual");
  file.libraryId = "replacement";
  file.conversations = [{ id: "d", title: "New" }];
  file.memory.blocks = [emptyBlock("d", "Note")];
  file.memory.trash = [
    { id: "trash", kind: "Диалог", dialog: { id: "old", title: "A" }, title: "A", time: 100 },
  ];
  file.archives = [{ id: "trash", rows: [] }];
  return parseBackup(JSON.stringify(file));
}
it("integration: reads all stores in one snapshot without runtime handles", async () => {
  const state = await backupState();
  db.rows.set("backups", [{ ...state, active: { id: 5, url: "blob:test", kind: "manual" } }]);
  const file = await snapshot("manual");
  expect(db.read.sort()).toEqual([
    "archives",
    "backups",
    "chats",
    "conversations",
    "failedTitles",
    "memory",
  ]);
  expect(file).not.toHaveProperty("active");
  expect(file).not.toHaveProperty("epoch");
  expect(file.conversations[0].title).toBe("Original");
});
it.each(["QuotaExceededError", "AbortError"])(
  "integration: rolls all stores back on %s after clearing them",
  async (name) => {
    const file = await replacement();
    const original = structuredClone(db.rows);
    db.fail = name;
    await expect(replaceLibrary(file, 150)).rejects.toMatchObject({ name });
    for (const [key, rows] of db.rows) expect(rows).toEqual(original.get(key) ?? []);
    expect((await snapshot("manual")).conversations[0].title).toBe("Original");
  },
);
it("integration: replaces twice, purges expired trash and blocks queued writes from old pages", async () => {
  const file = await replacement();
  expect(bindPage("")).toBe(true);
  await replaceLibrary(file, 99 + retention);
  expect((await snapshot("manual")).archives).toHaveLength(1);
  const old = await replaceLibrary(file, 100 + retention);
  const next = await replaceLibrary(file, 100 + retention);
  expect(next.epoch).not.toBe(old.epoch);
  expect(bindPage(next.epoch)).toBe(false);
  await expect(create("Late")).rejects.toThrow(Changed);
  const restored = await snapshot("manual");
  expect(restored.memory.trash).toEqual([]);
  expect(restored.archives).toEqual([]);
  expect(restored.conversations).toEqual(file.conversations);
  expect(restored.memory.blocks).toEqual(file.memory.blocks);
  expect(restored.libraryId).toBe(file.libraryId);
});
