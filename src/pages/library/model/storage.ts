import Dexie, { type Table } from "dexie";

export type Conversation = { id: string; title: string };

const db = new Dexie("fusion-desk");
db.version(1).stores({ conversations: "id" });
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
