import type { Message } from "../../../shared/lib/chat";
import { reconcile } from "./messages";

const minute = 60_000;

export function mergeHistory(previous: Message[], incoming: Message[], now: number) {
  // Only an explicit replacement child confirms a branch switch in partial history.
  const children = new Set<string>();
  const ambiguous = new Set<string>();
  for (const { parent } of incoming) {
    if (!parent) continue;
    if (children.has(parent)) ambiguous.add(parent);
    children.add(parent);
  }
  const present = new Set(incoming.map((row) => row.id));
  const obsolete = new Set<string>();
  previous = previous.flatMap((row) => {
    if (
      !row.parent ||
      present.has(row.id) ||
      (!obsolete.has(row.parent) &&
        (!present.has(row.parent) || ambiguous.has(row.parent) || !children.has(row.parent)))
    )
      return [row];
    obsolete.add(row.id);
    if (row.kept) return [row];
    return row.edit ? [{ ...row, missing: true }] : [];
  });
  const known = new Map(previous.map((row) => [row.id, row]));
  const rows: Message[] = [];
  let cursor = 0;
  let pending: Message[] = [];
  for (const row of incoming) {
    const old = known.get(row.id);
    if (!old) {
      pending.push({ ...row });
      continue;
    }
    while (cursor < previous.length && previous[cursor]?.id !== row.id) {
      const item = previous[cursor++];
      if (item) rows.push({ ...item });
    }
    if (cursor === previous.length) throw new Error("Conflicting history order");
    cursor++;
    rows.push(...pending, reconcile(old, row));
    pending = [];
  }
  rows.push(...previous.slice(cursor).map((row) => ({ ...row })));
  const tail = rows.length;
  rows.push(...pending);
  const ids = new Set(rows.map((row) => row.id));
  const gap = rows.some((row) => row.parent && !ids.has(row.parent));
  let start = 0;
  for (const [index, anchor] of rows.entries()) {
    if (anchor.exact === undefined) continue;
    const left = rows[start - 1]?.exact;
    const count = index - start + 1;
    const step =
      left === undefined ? minute : Math.min(minute, Math.max(0, (anchor.exact - left) / count));
    for (let i = start; i < index; i++) {
      const row = rows[i];
      if (row) row.estimated = Math.round(anchor.exact - step * (index - i));
    }
    delete anchor.estimated;
    start = index + 1;
  }
  let next = now + minute;
  for (let i = rows.length - 1; i >= start; i--) {
    const row = rows[i];
    if (!row) continue;
    row.estimated ??= previous.length && i >= tail ? now : next - minute;
    next = row.estimated;
  }
  return { rows, gap };
}
