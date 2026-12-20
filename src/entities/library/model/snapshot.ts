import {
  identifier,
  key,
  type Message,
  messages,
  record,
  services,
} from "../../../shared/lib/chat";
import { type Catalog, type Folder, locationKey, path } from "./catalog";
import type { Block, Job, Memory, Prompt, Used, Version } from "./memory";
import { validateLocal } from "./messages";
import { type BackupKind, type Failure, reasons, type Schedule } from "./schedule";
import type { Chat, Conversation, FailedTitle } from "./storage";

export type Snapshot = {
  version: 1;
  libraryId: string;
  created: number;
  kind: BackupKind;
  schedule: Schedule;
  conversations: Conversation[];
  chats: Chat[];
  memory: Memory;
  archives: { id: string; rows: Chat[] }[];
  failedTitles: FailedTitle[];
};
type Removal = NonNullable<Catalog["trash"]>[number];
type Reader<T> = (value: unknown) => T;
export class InvalidBackup extends Error {}
export class UnsupportedBackup extends InvalidBackup {}

function check(valid: unknown): asserts valid {
  if (!valid) throw new InvalidBackup();
}

// Keep the file schema exhaustive when a stored type gains a field.
function shape<T extends object>(fields: { [K in keyof T]-?: Reader<T[K]> }): Reader<T> {
  const keys = Object.keys(fields) as (keyof T)[];
  return (value) => {
    const row = record(value);
    check(Object.keys(row).every((k) => Object.hasOwn(fields, k)));
    for (const k of keys) fields[k](row[String(k)]);
    return row as T;
  };
}
function optional<T>(read: Reader<T>): Reader<T | undefined> {
  return (value) => (value === undefined ? undefined : read(value));
}
function list<T>(read: Reader<T>): Reader<T[]> {
  return (value) => {
    check(Array.isArray(value));
    return value.map(read);
  };
}
function dictionary<T>(read: Reader<T>): Reader<Record<string, T>> {
  return (value) =>
    Object.fromEntries(
      Object.entries(record(value)).map(([k, v]) => {
        check(!Object.hasOwn(Object.prototype, k));
        return [k, read(v)];
      }),
    );
}
function oneOf<const T extends string | number>(...options: T[]): Reader<T> {
  return (value) => {
    const match = options.find((x) => value === x);
    check(match !== undefined);
    return match;
  };
}
function text(value: unknown) {
  check(typeof value === "string");
  return value;
}
function title(value: unknown) {
  check(text(value).trim());
  return text(value);
}
function id(value: unknown) {
  const result = identifier(value);
  check(!Object.hasOwn(Object.prototype, result));
  return result;
}
function scope(value: unknown) {
  return value === "" ? "" : id(value);
}
function flag(value: unknown) {
  check(typeof value === "boolean");
  return value;
}
function time(value: unknown) {
  check(typeof value === "number" && Number.isFinite(new Date(value).getTime()));
  return value;
}
function integer(value: unknown) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  return value;
}
function positive(value: unknown) {
  const n = integer(value);
  check(n > 0 && n < Number.MAX_SAFE_INTEGER);
  return n;
}
const conversation = shape<Conversation>({ id, title });
const template = shape<Memory["templates"][number]>({ id, title, text: title });
const folder = shape<Folder>({ id, scope, parent: scope, title });
const removal = { id, title, time };
const removals = {
  Диалог: shape<Extract<Removal, { kind: "Диалог" }>>({
    ...removal,
    kind: oneOf("Диалог"),
    dialog: conversation,
  }),
  Источник: shape<Extract<Removal, { kind: "Источник" }>>({
    ...removal,
    kind: oneOf("Источник"),
    owner: id,
  }),
  Ярлык: shape<Extract<Removal, { kind: "Ярлык" }>>({
    ...removal,
    kind: oneOf("Ярлык"),
    owner: id,
    block: id,
  }),
  Папка: shape<Extract<Removal, { kind: "Папка" }>>({ ...removal, kind: oneOf("Папка"), folder }),
  Шаблон: shape<Extract<Removal, { kind: "Шаблон" }>>({
    ...removal,
    kind: oneOf("Шаблон"),
    template,
  }),
};
function readRemoval(value: unknown) {
  const kind = text(record(value).kind);
  check(Object.hasOwn(removals, kind));
  return removals[kind as Removal["kind"]](value);
}
const used = list(shape<Used>({ key: title, hash: title }));
const deletion = { deleted: optional(flag), removedAt: optional(time) };
const version = shape<Version>({
  number: positive,
  date: time,
  text,
  used,
  dialog: optional(id),
  ...deletion,
});
const prompt = shape<Prompt>({
  id,
  action: oneOf("Контекст", "Копирование", "Обновление", "Часть", "Объединение"),
  local: optional(text),
  template: optional(id),
});
const job = shape<Job>({
  step: id,
  base: positive,
  dialog: id,
  used,
  parts: list(text),
  answers: list(text),
  limit: positive,
  merge: flag,
  note: text,
  words: text,
  instructions: shape<Job["instructions"]>({
    Контекст: text,
    Копирование: text,
    Обновление: text,
    Часть: text,
    Объединение: text,
  }),
});
const block = shape<Block>({
  id,
  owner: scope,
  title,
  links: list(id),
  versions: list(version),
  prompts: list(prompt),
  ...deletion,
  job: optional(job),
  archived: optional(flag),
  highest: optional(positive),
});
const memory = shape<Memory>({
  revision: integer,
  blocks: list(block),
  templates: list(template),
  orders: dictionary(list(id)),
  folders: optional(list(folder)),
  labels: optional(dictionary(text)),
  places: optional(
    dictionary(shape<{ parent: string; rank: number }>({ parent: scope, rank: integer })),
  ),
  trash: optional(list(readRemoval)),
});
const message = shape<Message>({
  id: identifier,
  author: oneOf("assistant", "user"),
  text: title,
  parent: optional(identifier),
  exact: optional(time),
  estimated: optional(time),
  status: optional(oneOf("complete", "generating", "interrupted", "error")),
  edit: optional(shape<{ base: string; text: string }>({ base: text, text: title })),
  hidden: optional(flag),
  missing: optional(flag),
  kept: optional(flag),
  marks: optional(
    list((value): [number, number] => {
      check(Array.isArray(value) && value.length === 2);
      return [integer(value[0]), integer(value[1])];
    }),
  ),
});
const chat = shape<Chat>({
  id: title,
  service: oneOf(...services),
  account: identifier,
  org: scope,
  chat: identifier,
  conversation: id,
  updated: time,
  rows: list(message),
  gap: optional(flag),
  pausedUntil: optional(time),
  unfinished: optional(flag),
  failedAt: optional(time),
});
const failure = shape<Failure>({
  time,
  reason: oneOf(...(Object.keys(reasons) as Failure["reason"][])),
  attempt: optional(oneOf(1, 2, 3)),
});
const snapshot = shape<Snapshot>({
  version: oneOf(1),
  libraryId: id,
  created: time,
  kind: oneOf("manual", "automatic"),
  schedule: shape<Schedule>({
    failures: oneOf(0, 1, 2),
    next: optional(time),
    last: optional(time),
    error: optional(failure),
  }),
  conversations: list(conversation),
  chats: list(chat),
  memory,
  archives: list(shape<Snapshot["archives"][number]>({ id, rows: list(chat) })),
  failedTitles: list(shape<FailedTitle>({ id, title, time })),
});

export function parseBackup(json: string): Snapshot {
  try {
    const value: unknown = JSON.parse(json);
    if (record(value).version !== 1) throw new UnsupportedBackup();
    const file = snapshot(value);
    validateLinks(file);
    return file;
  } catch (error) {
    if (error instanceof InvalidBackup) throw error;
    throw new InvalidBackup();
  }
}

function validateLinks(file: Snapshot) {
  const { memory: m, schedule } = file;
  if (schedule.failures) check(schedule.next !== undefined && schedule.error);
  const dialogs = unique(file.conversations);
  const archived = new Set<string>();
  const templates = unique(m.templates);
  const blocks = unique(m.blocks);
  const folders = unique(m.folders ?? []);
  unique(file.failedTitles);
  for (const row of file.failedTitles) check(dialogs.has(row.id));
  validateChats(file.chats, dialogs);

  const trash = m.trash ?? [];
  unique(trash);
  unique(file.archives);
  const archives = new Map(file.archives.map((a) => [a.id, a.rows]));
  const allTemplates = new Set(templates);
  for (const item of trash) {
    if (item.kind === "Папка") add(folders, item.folder.id);
    if (item.kind === "Шаблон") add(allTemplates, item.template.id);
    if (item.kind !== "Диалог" && item.kind !== "Источник") continue;
    const rows = archives.get(item.id);
    check(rows);
    if (item.kind === "Диалог") {
      add(dialogs, item.dialog.id);
      archived.add(item.dialog.id);
    } else check(rows.length === 1);
    validateChats(rows, new Set([item.kind === "Диалог" ? item.dialog.id : item.owner]));
    archives.delete(item.id);
  }
  check(!archives.size);
  for (const item of trash) {
    if ("owner" in item) check(dialogs.has(item.owner));
    if (item.kind === "Ярлык") check(blocks.has(item.block));
  }
  const validScope = (s: string) => !s || s === "dialogs" || s === "templates" || dialogs.has(s);
  for (const f of m.folders ?? []) {
    check(validScope(f.scope));
    path(m, f.scope, f.id);
  }
  for (const [k, p] of Object.entries(m.places ?? {})) {
    const [s, key] = locationKey(k);
    check(validScope(s) && JSON.stringify([s, key]) === k);
    check(
      s === "dialogs"
        ? dialogs.has(key)
        : s === "templates"
          ? allTemplates.has(key)
          : blocks.has(key),
    );
    path(m, s, p.parent);
  }
  for (const [owner, order] of Object.entries(m.orders)) {
    check(dialogs.has(owner) && order.every((key) => blocks.has(key)));
    check(new Set(order).size === order.length);
  }
  for (const b of m.blocks) {
    check(!b.owner || dialogs.has(b.owner));
    check(Boolean(b.archived) === archived.has(b.owner));
    check(new Set(b.links).size === b.links.length);
    check(b.links.every((x) => x !== b.owner && dialogs.has(x)));
    check(!b.deleted || b.removedAt !== undefined);
    check(b.versions.some((v) => !v.deleted));
    let previous = Infinity;
    for (const v of b.versions) {
      check(v.number < previous && (!v.deleted || v.removedAt !== undefined));
      previous = v.number;
    }
    unique(b.prompts);
    for (const p of b.prompts) {
      check(p.template || p.local !== undefined);
      if (p.template) check(templates.has(p.template));
    }
    if (b.job) check(b.job.limit >= 2 && b.job.parts.length > b.job.answers.length);
  }
}
function unique(rows: { id: string }[]) {
  const ids = new Set<string>();
  for (const row of rows) add(ids, row.id);
  return ids;
}
function add(ids: Set<string>, key: string) {
  check(!ids.has(key));
  ids.add(key);
}
function validateChats(chats: Chat[], owners: Set<string>) {
  unique(chats);
  for (const c of chats) {
    check(owners.has(c.conversation) && c.id === key(c));
    check(c.service === "Claude" ? c.org : !c.org);
    messages(c.rows);
    for (const row of c.rows) validateLocal(row);
  }
}
