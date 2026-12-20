import Dexie from "dexie";
import { expect, it, vi } from "vitest";

it("integration: keeps library table handles current after registering all schema versions", async () => {
  const tables = vi.spyOn(Dexie.prototype, "table");
  try {
    await import("./storage");
    const handles = tables.mock.results.flatMap((result) =>
      result.type === "return" ? [result.value] : [],
    );
    expect(handles.map((table) => table.name)).toContain("conversations");
    for (const table of handles) {
      expect(table === table.db.table(table.name), table.name).toBe(true);
    }
  } finally {
    tables.mockRestore();
  }
});
