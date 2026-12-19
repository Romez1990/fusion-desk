import { expect, it } from "vitest";
import { message } from "../../../shared/lib/chat";
import { mergeHistory } from "./history";
import { change, mark, marks, reconcile, working } from "./messages";

it.each([
  ["[hello\nworld]numbers = [1, 2]", "numbers = "],
  ["[open", "[open"],
  ["`[code]` [link](https://example.com)", "`[code]` [link](https://example.com)"],
  ["```\n[a]\n```", "```\n[a]\n```"],
])("unit: filters user spans in %s", (text, result) =>
  expect(working(message("a", "user", text))).toBe(result),
);
it("unit: preserves a manual override after sync", () => {
  const row = message("a", "user", "[a] [b]");
  change(row, { text: row.text, marks: mark(marks(row), 0, 3, false) });
  expect(working(reconcile(row, message("a", "user", "new [a] [b]")))).toBe("new [a] ");
});
it("unit: shows ambiguous fragments", () => {
  expect(working(reconcile(message("a", "user", "[a]"), message("a", "user", "[a][a]")))).toBe(
    "[a][a]",
  );
});
it("unit: keeps the edit and base across repeated remote changes", () => {
  const row = message("a", "assistant", "one");
  change(row, { text: "mine", marks: [] });
  const next = reconcile(
    reconcile(row, message("a", "assistant", "two")),
    message("a", "assistant", "three"),
  );
  expect(next.edit).toEqual({ base: "one", text: "mine" });
  expect(reconcile(next, message("a", "assistant", "mine")).edit).toBeUndefined();
});
it("unit: retains edited descendants on a branch switch", () => {
  const root = message("a", "user", "question");
  const old = { ...message("b", "assistant", "old"), parent: "a" };
  const reply = { ...message("c", "user", "reply"), parent: "b" };
  change(reply, { text: "local", marks: [] });
  const { rows } = mergeHistory([root, old, reply], [root, { ...old, id: "d" }], 0);
  expect(rows.map((r) => r.id)).toEqual(["a", "c", "d"]);
  expect(rows[1]).toMatchObject({ missing: true, edit: { text: "local" } });
});
