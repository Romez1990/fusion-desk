import type { Message } from "../../../shared/lib/chat";

type Span = [number, number];
export type Action = { text: string; marks: Span[] } | "hide" | "restore" | "keep" | "remove";

export function content(row: Message) {
  return row.edit?.text ?? row.text;
}

export function marks(row: Message): Span[] {
  if (row.marks) return row.marks;
  if (row.author === "assistant") return [];
  const spans: Span[] = [];
  const stack: number[] = [];
  for (const match of content(row).matchAll(
    /```[\s\S]*?```|~~~[\s\S]*?~~~|`+[^\x60]*`+|\[Fusion Desk\]\r?\n[\s\S]*?\r?\n\[\/Fusion Desk\]|\[[^\]\n]*\]\([^)]*\)|[[\]]/g,
  )) {
    if (
      (!stack.length && match[0].startsWith("[Fusion Desk]\n")) ||
      (!stack.length && match[0].startsWith("[Fusion Desk]\r\n"))
    )
      spans.push([match.index, match.index + match[0].length]);
    if (match[0] === "[") stack.push(match.index);
    if (match[0] === "]") {
      const start = stack.pop();
      if (start !== undefined && !stack.length) spans.push([start, match.index + 1]);
    }
  }
  return spans;
}

export function mark(spans: Span[], start: number, end: number, on: boolean) {
  const result: Span[] = [];
  for (const [a, b] of spans) {
    if (a < start) result.push([a, Math.min(start, b)]);
    if (b > end) result.push([Math.max(end, a), b]);
  }
  if (on) result.push([start, end]);
  return result.sort(([a], [b]) => a - b);
}

export function relocate(before: string, after: string, spans: Span[]) {
  if (before === after) return spans;
  const result: Span[] = [];
  for (const [a, b] of spans) {
    const part = before.slice(a, b);
    const start = after.indexOf(part);
    if (
      start >= 0 &&
      start === after.lastIndexOf(part) &&
      before.indexOf(part) === before.lastIndexOf(part)
    )
      result.push([start, start + part.length]);
  }
  return result.sort(([a], [b]) => a - b);
}

export function parts(text: string, spans: Span[]) {
  let offset = 0;
  const result = [];
  for (const [a, b] of spans) {
    result.push(
      { offset, text: text.slice(offset, a), system: false },
      { offset: a, text: text.slice(a, b), system: true },
    );
    offset = b;
  }
  return [...result, { offset, text: text.slice(offset), system: false }].filter((p) => p.text);
}

export function working(row: Message) {
  return row.hidden
    ? ""
    : parts(content(row), marks(row))
        .filter((p) => !p.system)
        .map((p) => p.text)
        .join("");
}

export function reconcile(old: Message, incoming: Message) {
  const row = { ...old, ...incoming };
  delete row.missing;
  delete row.kept;
  if (row.edit?.text === row.text) delete row.edit;
  if ((old.marks || old.author === "user") && content(old) !== content(row))
    row.marks = relocate(content(old), content(row), marks(old));
  return row;
}

export function change(row: Message, action: Action) {
  if (typeof action === "object") {
    if (!action.text.trim()) throw new Error("Empty message");
    if (action.text === row.text) delete row.edit;
    else row.edit = { base: row.text, text: action.text };
    row.marks = action.marks;
  } else if (action === "keep") {
    row.kept = true;
    delete row.missing;
  } else row.hidden = action === "hide";
}

export function validateLocal(row: Message) {
  for (const flag of [row.hidden, row.missing, row.kept])
    if (flag !== undefined && typeof flag !== "boolean") throw new Error("Invalid flag");
  if (
    row.edit !== undefined &&
    (typeof row.edit?.base !== "string" || typeof row.edit.text !== "string")
  )
    throw new Error("Invalid edit");
  let end = 0;
  if (row.marks !== undefined) {
    if (!Array.isArray(row.marks)) throw new Error("Invalid marks");
    for (const span of row.marks) {
      if (
        !Array.isArray(span) ||
        span.length !== 2 ||
        !span.every(Number.isInteger) ||
        span[0] < end ||
        span[1] <= span[0] ||
        span[1] > content(row).length
      )
        throw new Error("Invalid span");
      end = span[1];
    }
  }
}
