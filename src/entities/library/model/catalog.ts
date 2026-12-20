import { type Block, Changed, type Memory, retention } from "./memory";
import type { Chat, Conversation } from "./storage";

export type Folder = { id: string; scope: string; parent: string; title: string };
type Removal = { id: string; title: string; time: number } & (
  | { kind: "Папка"; folder: Folder }
  | { kind: "Шаблон"; template: Memory["templates"][number] }
  | { kind: "Ярлык"; owner: string; block: string }
  | { kind: "Диалог"; dialog: Conversation }
  | { kind: "Источник"; owner: string }
);
export type Catalog = {
  folders?: Folder[];
  places?: Record<string, { parent: string; rank: number }>;
  trash?: Removal[];
  labels?: Record<string, string>;
};
export class Conflict extends Error {}
export function accountKey(chat: Chat) {
  return JSON.stringify([chat.service, chat.account]);
}
export function path(m: Catalog, scope: string, id: string) {
  const result: Folder[] = [];
  while (id) {
    const folder = m.folders?.find((f) => f.id === id && f.scope === scope);
    if (!folder || result.includes(folder)) throw new Changed();
    result.unshift(folder);
    id = folder.parent;
  }
  return result;
}
export function folderChange(m: Memory, f: Folder, create = false) {
  m.folders ??= [];
  const folders = m.folders;
  const old = folders.find((x) => x.id === f.id);
  if (!f.id || !f.title.trim() || (create ? !!old : old?.scope !== f.scope)) throw new Changed();
  if (path(m, f.scope, f.parent).includes(old ?? f))
    throw new Conflict("Нельзя переместить папку в себя или в её подпапку.");
  if (
    folders.some(
      (x) =>
        x !== old &&
        x.scope === f.scope &&
        x.parent === f.parent &&
        x.title.localeCompare(f.title.trim(), "ru", { sensitivity: "accent" }) === 0,
    )
  )
    throw new Conflict("В этой папке уже есть такое название. Выберите другое.");
  const next = { ...f, title: f.title.trim() };
  if (old) Object.assign(old, next);
  else folders.push(next);
}
function key(scope: string, id: string) {
  return JSON.stringify([scope, id]);
}
export function locationKey(k: string): [string, string] {
  const parts: unknown = JSON.parse(k);
  if (
    !Array.isArray(parts) ||
    parts.length !== 2 ||
    typeof parts[0] !== "string" ||
    typeof parts[1] !== "string" ||
    !parts[1]
  )
    throw new Changed();
  return [parts[0], parts[1]];
}
export function place(m: Catalog, scope: string, id: string) {
  return m.places?.[key(scope, id)] ?? { parent: "", rank: 0 };
}
export function arrange(m: Memory, scope: string, id: string, parent: string, order = [id]) {
  path(m, scope, parent);
  m.places ??= {};
  const places = m.places;
  for (const [rank, item] of order.entries()) places[key(scope, item)] = { parent, rank: rank + 1 };
}
export function removeFolder(m: Memory, folder: Folder) {
  if (!folder.id || !m.folders?.some((x) => x.id === folder.id)) throw new Changed();
  const positions = Object.entries(m.places ?? {}).filter(([, p]) => p.parent === folder.id);
  if (
    m.folders.some((x) => x.parent === folder.id) ||
    positions.some(([k]) => {
      const [scope, id] = locationKey(k);
      if (scope === "dialogs")
        return !m.trash?.some((t) => t.kind === "Диалог" && t.dialog.id === id);
      if (scope === "templates") return m.templates.some((t) => t.id === id);
      return m.blocks.some(
        (b) =>
          b.id === id &&
          !b.deleted &&
          !b.archived &&
          (b.owner === scope || b.links.includes(scope)),
      );
    })
  )
    throw new Conflict("Сначала переместите содержимое папки.");
  for (const [k] of positions) delete m.places?.[k];
  m.folders = m.folders.filter((x) => x.id !== folder.id);
  m.trash ??= [];
  m.trash.push({
    kind: "Папка",
    folder,
    title: folder.title,
    id: crypto.randomUUID(),
    time: Date.now(),
  });
}
export function toggleLink(m: Memory, b: Block, owner: string) {
  if (!b.links.includes(owner)) {
    b.links.push(owner);
    return;
  }
  b.links = b.links.filter((k) => k !== owner);
  m.trash ??= [];
  m.trash.push({
    kind: "Ярлык",
    owner,
    block: b.id,
    title: b.title,
    id: crypto.randomUUID(),
    time: Date.now(),
  });
}
export function moveBlock(m: Memory, b: Block, owner: string) {
  delete m.places?.[key(b.owner, b.id)];
  b.owner = owner;
  b.links = b.links.filter((k) => k !== owner);
}
export function transfer(chat: Chat, from: string, to: string) {
  if (chat.conversation !== from || !to || from === to) throw new Changed();
  return { ...chat, conversation: to };
}
export function archive(m: Memory, dialog: Conversation, rows: Chat[], single: boolean) {
  if (rows.some((c) => c.conversation !== dialog.id)) throw new Changed();
  const id = crypto.randomUUID(),
    time = Date.now();
  m.trash ??= [];
  const trash = m.trash;
  if (single) {
    const chat = rows[0];
    if (!chat || rows.length !== 1) throw new Changed();
    trash.push({
      kind: "Источник",
      owner: dialog.id,
      title: `${chat.service} · ${dialog.title}`,
      id,
      time,
    });
  } else {
    trash.push({ kind: "Диалог", dialog, title: dialog.title, id, time });
    for (const b of m.blocks) if (b.owner === dialog.id) b.archived = true;
  }
  return id;
}
export function recover(
  m: Memory,
  id: string,
  dialogs: Conversation[],
  rows: Chat[],
  active: Set<string>,
  now: number,
) {
  const item = m.trash?.find((x) => x.id === id);
  if (!item || now - item.time >= retention) throw new Conflict("Срок восстановления истёк.");
  if (rows.some((c) => active.has(c.id)))
    throw new Conflict("Источник уже подключён. Сначала переместите новое подключение в корзину.");
  if ("owner" in item && !dialogs.some((d) => d.id === item.owner))
    throw new Conflict("Сначала восстановите диалог.");
  switch (item.kind) {
    case "Папка": {
      const f = item.folder;
      if (
        f.scope &&
        f.scope !== "dialogs" &&
        f.scope !== "templates" &&
        !dialogs.some((d) => d.id === f.scope)
      )
        throw new Conflict("Сначала восстановите диалог.");
      folderChange(
        m,
        { ...f, parent: m.folders?.some((x) => x.id === f.parent) ? f.parent : "" },
        true,
      );
      break;
    }
    case "Шаблон":
      m.templates.push(item.template);
      break;
    case "Ярлык": {
      const b = m.blocks.find((x) => x.id === item.block);
      if (!b || b.deleted || b.archived) throw new Conflict("Сначала восстановите оригинал.");
      if (b.owner === item.owner || b.links.includes(item.owner))
        throw new Conflict("Блок уже есть в этом диалоге.");
      b.links.push(item.owner);
      break;
    }
    case "Диалог":
      for (const b of m.blocks) if (b.owner === item.dialog.id) delete b.archived;
      break;
  }
  m.trash = m.trash?.filter((x) => x !== item);
  return item;
}
export function purge(m: Memory, now: number) {
  const expired = m.trash?.filter((x) => now - x.time >= retention) ?? [];
  const removed = new Set(expired.filter((x) => x.kind === "Диалог").map((x) => x.dialog.id));
  m.trash = m.trash?.filter((x) => !expired.includes(x));
  m.folders = m.folders?.filter((f) => !removed.has(f.scope));
  for (const id of removed) delete m.orders[id];
  for (const b of m.blocks) {
    b.links = b.links.filter((x) => !removed.has(x));
    if (b.deleted) b.removedAt ??= now;
    for (const v of b.versions) if (v.deleted) v.removedAt ??= now;
    if (b.versions[0]?.deleted) b.highest = Math.max(b.highest ?? 0, b.versions[0]?.number ?? 0);
    b.versions = b.versions.filter((v) => !v.deleted || now - (v.removedAt ?? now) < retention);
  }
  m.blocks = m.blocks.filter(
    (b) => !removed.has(b.owner) && (!b.deleted || now - (b.removedAt ?? now) < retention),
  );
  const ids = new Set(m.blocks.map((b) => b.id));
  for (const [id, order] of Object.entries(m.orders))
    m.orders[id] = order.filter((k) => ids.has(k));
  for (const [k, p] of Object.entries(m.places ?? {})) {
    const [scope, id] = locationKey(k);
    if (
      removed.has(scope) ||
      !id ||
      removed.has(id) ||
      (scope === "templates"
        ? !m.templates.some((t) => t.id === id) &&
          !m.trash?.some((t) => t.kind === "Шаблон" && t.template.id === id)
        : scope !== "dialogs" &&
          !m.blocks.some(
            (b) =>
              b.id === id &&
              (b.owner === scope ||
                b.links.includes(scope) ||
                m.trash?.some((t) => t.kind === "Ярлык" && t.block === id && t.owner === scope)),
          )) ||
      (p.parent && !m.folders?.some((f) => f.id === p.parent))
    )
      delete m.places?.[k];
  }
  return expired.map((x) => x.id);
}
