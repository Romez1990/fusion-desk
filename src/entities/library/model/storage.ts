import Dexie, { type Table } from "dexie";
import { key, type Message, messages, type Source } from "../../../shared/lib/chat";
import { mergeHistory } from "./history";

export type Conversation = { id: string; title: string };

const db = new Dexie("fusion-desk");
db.version(1).stores({ conversations: "id" });
db.version(2).stores({ chats: "id,conversation,chat" });
// Dexie recreates table handles when the schema changes.
const conversations: Table<Conversation, string> = db.table("conversations");

export async function load() {
  const rows = await conversations.toArray();
  for (const { id, title } of rows) {
    if (typeof id !== "string" || !id || typeof title !== "string" || !title.trim()) {
      throw new Error("Invalid conversation");
    }
  }
  return rows;
}

export async function create(title: string) {
  const row = { id: crypto.randomUUID(), title };
  await conversations.add(row);
  return row;
}

export async function rename(id: string, title: string) {
  if (!(await conversations.update(id, { title }))) throw new Error("Missing conversation");
}

export type Chat = Source & {
  id: string;
  conversation: string;
  updated: number;
  rows: Message[];
  gap?: boolean;
  pausedUntil?: number;
  unfinished?: boolean;
};
const chats: Table<Chat, string> = db.table("chats");

export function linked(chat: string) {
  return chats.where("chat").equals(chat).count();
}
export async function pause(source: Source, paused: boolean) {
  const hour = 3600000;
  if (
    !(await chats.update(key(source), {
      pausedUntil: paused ? Date.now() + hour : 0,
      unfinished: false,
    }))
  )
    throw new Error("Missing chat");
}

export function beginRead(source: Source) {
  return db.transaction("rw", chats, async () => {
    const chat = await find(source);
    if (!chat || (chat.pausedUntil ?? 0) > Date.now()) return false;
    await chats.update(chat.id, { unfinished: true });
    return true;
  });
}
export async function find(source: Source) {
  const chat = await chats.get(key(source));
  if (chat) validate(chat);
  return chat;
}
function validate(chat: Chat) {
  if (
    chat.id !== key(chat) ||
    typeof chat.conversation !== "string" ||
    !Number.isFinite(chat.updated)
  )
    throw new Error("Invalid chat");
  chat.rows = messages(chat.rows);
}
export async function feed(conversation: string) {
  const result = await chats.where("conversation").equals(conversation).toArray();
  result.forEach(validate);
  return result;
}

export async function save(
  source: Source,
  input: unknown,
  target?: { conversation: string; title: string },
  current: () => boolean = () => true,
) {
  const rows = messages(input);
  return db.transaction("rw", conversations, chats, async () => {
    const existing = await find(source);
    if ((existing?.pausedUntil ?? 0) > Date.now()) throw new Error("Paused");
    if (existing && target) throw new Error("Already connected");
    if (!existing && !target) throw new Error("Disconnected");
    let conversation = existing?.conversation || target?.conversation;
    if (!conversation) {
      const title = target?.title.trim();
      if (!title) throw new Error("Missing title");
      conversation = (await create(title)).id;
    } else if (!(await conversations.get(conversation))) throw new Error("Missing conversation");
    const updated = Date.now();
    const previous = existing?.rows ?? [];
    const chat = {
      ...source,
      id: key(source),
      conversation,
      updated,
      ...(source.service === "Claude"
        ? mergeHistory(previous, rows, updated)
        : { rows: [...new Map([...previous, ...rows].map((row) => [row.id, row])).values()] }),
    };
    if (!current()) throw new Error("Writer changed");
    await chats.put(chat);
    return chat;
  });
}
