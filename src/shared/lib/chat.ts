export type Source = { service: "Claude" | "Grok"; account: string; chat: string; org: string };
export type Message = { id: string; author: "user" | "assistant"; text: string };
export function key(source: Source) {
  return JSON.stringify([source.service, source.account, source.org, source.chat]);
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid object");
  return Object.fromEntries(Object.entries(value));
}
export function identifier(value: unknown) {
  if (typeof value !== "string" || !/^[\w-]+$/.test(value)) throw new Error("Invalid identifier");
  return value;
}
export function message(id: unknown, author: unknown, text: unknown): Message {
  if ((author !== "user" && author !== "assistant") || typeof text !== "string")
    throw new Error("Invalid message");
  return { id: identifier(id), author, text };
}
export function messages(value: unknown) {
  if (!Array.isArray(value)) throw new Error("Missing messages");
  const rows = value
    .map((item) => {
      const row = record(item);
      return message(row.id, row.author, row.text);
    })
    .filter((row) => row.text.trim());
  if (!rows.length || new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error("Incomplete chat");
  return rows;
}
