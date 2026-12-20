import Dexie, { liveQuery, type Table } from "dexie";
import { key, type Message, messages, type Source } from "../../../shared/lib/chat";
import { archive, arrange, purge, recover, transfer } from "./catalog";
import { mergeHistory } from "./history";
import { Changed, type Memory } from "./memory";
import { type Action, change, validateLocal } from "./messages";
import { type BackupKind, type BackupState, sunday } from "./schedule";
import type { Snapshot } from "./snapshot";

export type Conversation = { id: string; title: string };

const db = new Dexie("fusion-desk");
db.version(1).stores({ conversations: "id" });
db.version(2).stores({ chats: "id,conversation,chat" });
db.version(3).stores({ memory: "revision" });
db.version(4).stores({ failedTitles: "id" });
db.version(5).stores({ archives: "id" });
db.version(6).stores({ backups: "" });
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

export async function create(title: string, folder = "") {
  const row = { id: crypto.randomUUID(), title };
  if (!title.trim()) throw new Changed();
  await write(folder ? [conversations, memory] : [conversations], async () => {
    if (folder) await transactMemory((m) => arrange(m, "dialogs", row.id, folder));
    await conversations.add(row);
  });
  return row;
}

export type Chat = Source & {
  id: string;
  conversation: string;
  updated: number;
  rows: Message[];
  gap?: boolean;
  pausedUntil?: number;
  unfinished?: boolean;
  failedAt?: number;
};
const chats: Table<Chat, string> = db.table("chats");
const memory: Table<Memory, number> = db.table("memory");
export type FailedTitle = { id: string; title: string; time: number };
const failedTitles: Table<FailedTitle, string> = db.table("failedTitles");
const archives: Table<{ id: string; rows: Chat[] }, string> = db.table("archives");
const backups: Table<BackupState, string> = db.table("backups");
const library = [conversations, chats, memory, archives, failedTitles, backups];
const stateKey = "library";
let pageEpoch: string | undefined;

export const observeBackup = liveQuery(() => backups.get(stateKey));

// Pin each extension page to its original library, including queued autosaves.
export function bindPage(epoch: string) {
  pageEpoch ??= epoch;
  return epoch === pageEpoch;
}

function write<T>(tables: Table[], task: () => Promise<T>) {
  return db.transaction("rw", [...tables, backups], async () => {
    if (pageEpoch !== undefined && ((await backups.get(stateKey))?.epoch ?? "") !== pageEpoch)
      throw new Changed();
    return task();
  });
}

export function backupState() {
  return db.transaction("rw", backups, async () => {
    const stored = await backups.get(stateKey);
    if (stored) return stored;
    const initial: BackupState = {
      libraryId: crypto.randomUUID(),
      epoch: "",
      schedule: { next: sunday(Date.now()), failures: 0 },
    };
    await backups.add(initial, stateKey);
    return initial;
  });
}
export async function saveBackupState(state: BackupState) {
  await backups.put(state, stateKey);
}
export function snapshot(kind: BackupKind) {
  return db.transaction("r", library, async (): Promise<Snapshot> => {
    const state = await backups.get(stateKey);
    if (!state) throw new Changed();
    return {
      version: 1,
      libraryId: state.libraryId,
      created: Date.now(),
      kind,
      schedule: state.schedule,
      conversations: await load(),
      chats: await chats.toArray(),
      memory: await readMemory(),
      archives: await archives.toArray(),
      failedTitles: await failedTitles.toArray(),
    };
  });
}

export function replaceLibrary(file: Snapshot, now: number) {
  const draft = structuredClone(file.memory);
  const expired = new Set(purge(draft, now));
  const schedule = { ...file.schedule };
  if (schedule.next !== undefined && !schedule.failures) schedule.next = sunday(now);
  const state: BackupState = { libraryId: file.libraryId, epoch: crypto.randomUUID(), schedule };
  return db.transaction("rw", library, async () => {
    if ((await backups.get(stateKey))?.active) throw new Changed();
    for (const table of library) await table.clear();
    await conversations.bulkAdd(file.conversations);
    await chats.bulkAdd(file.chats);
    await memory.add(draft);
    await archives.bulkAdd(file.archives.filter((row) => !expired.has(row.id)));
    await failedTitles.bulkAdd(file.failedTitles);
    await saveBackupState(state);
    return state;
  });
}

export const observeTitles = liveQuery(() => failedTitles.toArray());
export async function rename(id: string, title: string, expectedTime?: number) {
  try {
    await write([conversations, failedTitles], async () => {
      if (expectedTime !== undefined && (await failedTitles.get(id))?.time !== expectedTime) return;
      if (!(await conversations.update(id, { title }))) throw new Error("Missing conversation");
      await failedTitles.delete(id);
    });
  } catch (error) {
    if (expectedTime === undefined && !(error instanceof Changed))
      await write([conversations, failedTitles], async () => {
        if (await conversations.get(id)) await failedTitles.put({ id, title, time: Date.now() });
      });
    throw error;
  }
}

async function readMemory(): Promise<Memory> {
  return (
    (await memory.toCollection().first()) ?? { revision: 0, blocks: [], templates: [], orders: {} }
  );
}
export const observeMemory = liveQuery(readMemory);
export function writeMemory(snapshot: Memory, change: (draft: Memory) => void) {
  return transactMemory((draft) => {
    if (draft.revision !== snapshot.revision) throw new Changed();
    change(draft);
  });
}
type Template = Memory["templates"][number];
export function updateTemplate(before: Template, after: Template) {
  return transactMemory((draft) => {
    const item = draft.templates.find((t) => t.id === before.id);
    if (!item || item.text !== before.text || item.title !== before.title) throw new Changed();
    item.title = after.title;
    item.text = after.text;
  });
}
function transactMemory(change: (draft: Memory) => void) {
  return write([memory], async () => {
    const draft = await readMemory();
    change(draft);
    await storeMemory(draft);
  });
}
async function storeMemory(draft: Memory) {
  await memory.delete(draft.revision);
  draft.revision++;
  await memory.add(draft);
}

export const observeChats = liveQuery(() => chats.toArray());
export function failRead(source?: Source) {
  return db.transaction("rw", chats, async () => {
    const rows = source ? [await find(source)] : await chats.toArray();
    for (const chat of rows)
      if (chat?.unfinished) await chats.update(chat.id, { failedAt: Date.now() });
  });
}
export function linked(chat: string) {
  return chats.where("chat").equals(chat).count();
}
export async function pause(source: Source, paused: boolean) {
  const hour = 3600000;
  if (
    !(await write([chats], async () =>
      chats.update(key(source), {
        pausedUntil: paused ? Date.now() + hour : 0,
        ...(paused ? { unfinished: false, failedAt: undefined } : {}),
      }),
    ))
  )
    throw new Error("Missing chat");
}

export function beginRead(source: Source) {
  return db.transaction("rw", chats, async () => {
    const chat = await find(source);
    if (!chat || (chat.pausedUntil ?? 0) > Date.now()) return false;
    await chats.update(chat.id, { unfinished: true });
    return source.service === "Grok" ? chat.rows.map((row) => row.id) : [];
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
  const stored = new Map(chat.rows.map((row) => [row.id, row]));
  chat.rows = messages(chat.rows).map((row) => {
    const saved = stored.get(row.id);
    if (!saved) throw new Error("Missing message");
    validateLocal(saved);
    return { ...saved, ...row };
  });
}
export function updateMessage(id: string, expected: Message, action: Action) {
  return write([chats], async () => {
    const chat = await chats.get(id);
    if (!chat) throw new Error("Missing chat");
    validate(chat);
    const row = chat.rows.find((item) => item.id === expected.id);
    if (!row || JSON.stringify(row) !== JSON.stringify(expected))
      throw new Error("Message changed");
    if (action === "remove") chat.rows = chat.rows.filter((item) => item !== row);
    else {
      change(row, action);
      validateLocal(row);
    }
    await chats.put(chat);
  });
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
  return write([conversations, chats], async () => {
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
      ...mergeHistory(previous, rows, updated),
    };
    if (!current()) throw new Error("Writer changed");
    await chats.put(chat);
    return chat;
  });
}
export function moveChat(source: Chat, to: string) {
  return write([conversations, chats], async () => {
    const chat = await find(source);
    if (!chat || !(await conversations.get(to))) throw new Changed();
    await chats.put(transfer(chat, source.conversation, to));
  });
}
export function discard(dialog: string, source?: string) {
  return write([conversations, chats, memory, archives, failedTitles], async () => {
    const row = await conversations.get(dialog);
    if (!row || (!source && (await failedTitles.get(dialog)))) throw new Changed();
    const rows = source
      ? [await chats.get(source)].filter((x): x is Chat => !!x)
      : await feed(dialog);
    const m = await readMemory();
    const id = archive(m, row, rows, !!source);
    await archives.add({ id, rows });
    await chats.bulkDelete(rows.map((x) => x.id));
    if (!source) await conversations.delete(dialog);
    await storeMemory(m);
  });
}
export function restore(id: string) {
  return write([conversations, chats, memory, archives], async () => {
    const m = await readMemory();
    const saved = await archives.get(id);
    const rows = saved?.rows ?? [];
    const item = recover(
      m,
      id,
      await load(),
      rows,
      new Set(await chats.toCollection().primaryKeys()),
      Date.now(),
    );
    if ((item.kind === "Диалог" || item.kind === "Источник") && !saved) throw new Changed();
    if (item.kind === "Диалог") await conversations.add(item.dialog);
    for (const row of rows) {
      validate(row);
      delete row.unfinished;
      delete row.failedAt;
    }
    await chats.bulkAdd(rows);
    await archives.delete(id);
    await storeMemory(m);
  });
}
export function cleanup() {
  return write([memory, archives], async () => {
    const m = await readMemory();
    const before = JSON.stringify(m);
    const ids = purge(m, Date.now());
    if (ids.length) await archives.bulkDelete(ids);
    if (before !== JSON.stringify(m)) await storeMemory(m);
  });
}
