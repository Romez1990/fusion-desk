export const services = ["Claude", "Grok", "Gemini", "ChatGPT"] as const;
export const chatLinks = {
  Claude: "https://claude.ai/chat/",
  Grok: "https://grok.com/c/",
  Gemini: "https://gemini.google.com/app/",
  ChatGPT: "https://chatgpt.com/c/",
};
export type Source = {
  service: (typeof services)[number];
  account: string;
  chat: string;
  org: string;
};
export type Message = {
  edit?: { base: string; text: string };
  hidden?: boolean;
  marks?: [number, number][];
  missing?: boolean;
  kept?: boolean;
  id: string;
  author: "user" | "assistant";
  text: string;
  exact?: number;
  estimated?: number;
  parent?: string;
  status?: "generating" | "complete" | "interrupted" | "error";
};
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
      const result = message(row.id, row.author, row.text);
      if (row.parent !== undefined) result.parent = identifier(row.parent);
      for (const field of ["exact", "estimated"] as const) {
        const time = row[field];
        if (time === undefined) continue;
        if (typeof time !== "number" || !Number.isFinite(new Date(time).getTime()))
          throw new Error("Invalid time");
        result[field] = time;
      }
      const status = row.status;
      if (
        status === "generating" ||
        status === "complete" ||
        status === "interrupted" ||
        status === "error"
      )
        result.status = status;
      return result;
    })
    .filter((row) => row.text.trim());
  if (!rows.length || new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error("Incomplete chat");
  return rows;
}
