import { expect, it } from "vitest";
import { message } from "../../../shared/lib/chat";
import { mergeHistory } from "./history";

const a = message("a", "user", "same");
const b = message("b", "assistant", "reply");
const c = { ...message("c", "user", "same"), parent: "b" };
const d = { ...message("d", "assistant", "partial"), status: "generating" as const };

it("unit: merges earlier overlaps without collapsing repeated prompts", () => {
  const first = mergeHistory([], [c, d], 120000);
  const second = mergeHistory(first.rows, [a, b, c], 240000);
  expect(second.rows.map((row) => row.id)).toEqual(["a", "b", "c", "d"]);
  expect(second.rows.map((row) => row.estimated)).toEqual([-60000, 0, 60000, 120000]);
});
it("unit: closes a missing parent gap on retry", () => {
  const first = mergeHistory([], [a, c], 0);
  expect(first.gap).toBe(true);
  expect(mergeHistory(first.rows, [a, b, c], 100).gap).toBe(false);
});
it("unit: updates interrupted generation in place", () => {
  const first = mergeHistory([], [c, d], 100);
  expect(
    mergeHistory(first.rows, [{ ...d, text: "longer", status: "interrupted" }], 200).rows,
  ).toEqual([first.rows[0], { ...d, text: "longer", estimated: 100, status: "interrupted" }]);
});
it("unit: refines estimates between exact timestamps", () => {
  const first = mergeHistory([], [a, b, c], 60000);
  const refined = mergeHistory(
    first.rows,
    [
      { ...a, exact: 0 },
      { ...c, exact: 1000 },
    ],
    90000,
  );
  expect(refined.rows.map((row) => row.exact ?? row.estimated)).toEqual([0, 500, 1000]);
});
