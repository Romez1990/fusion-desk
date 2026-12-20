import { type BackupState, type Chat, type FailedTitle, failureText } from "../entities/library";
import { chatLinks, type Source, services } from "../shared/lib/chat";

type Tab = { id?: number; url?: string; windowId: number };
type Target = { id: number; windowId: number; service: Source["service"]; url: string };
export type Issue = {
  id: string;
  error: boolean;
  time: number;
  text: string;
  tabs: Target[];
  open?: string;
  windowId?: number;
  chat?: Source;
  resume?: boolean;
  dialog?: string;
  title?: FailedTitle;
  backup?: { epoch: string; busy: boolean };
};

export function problems(
  tabs: Tab[],
  chats: Chat[],
  now: number,
  titles: FailedTitle[] = [],
  backup?: BackupState,
) {
  const result: Issue[] = titles.map((title) => ({
    id: `title-${title.id}`,
    time: title.time,
    error: true,
    text: `Не удалось записать название диалога «${title.title}».`,
    tabs: [],
    title,
  }));
  if (backup?.schedule.error)
    result.push({
      id: "backup",
      time: backup.schedule.error.time,
      error: true,
      text: failureText(backup.schedule),
      tabs: [],
      backup: { epoch: backup.epoch, busy: !!backup.active },
    });
  const all: Target[] = [];
  for (const service of services) {
    const origin = new URL(chatLinks[service]).origin;
    const group: Target[] = [];
    for (const { id, url, windowId } of tabs) {
      if (id !== undefined && url?.startsWith(`${origin}/`))
        group.push({ id, url, windowId, service });
    }
    all.push(...group);
    if (group.length !== 1)
      result.push({
        id: service,
        error: false,
        time: now,
        tabs: group,
        text: group.length
          ? `${service} · Закройте лишние вкладки.`
          : `${service} · Откройте сервис в окне с остальными.`,
        open: group.length ? undefined : origin,
      });
  }
  for (const issue of result) if (issue.open) issue.windowId = all[0]?.windowId;
  if (new Set(all.map((tab) => tab.windowId)).size > 1)
    result.push({
      id: "windows",
      error: false,
      time: now,
      tabs: all,
      text: "Перенесите вкладки сервисов в одно окно.",
    });
  for (const chat of chats) {
    const { service, account, org, chat: id } = chat;
    const source = { service, account, org, chat: id };
    const title = `${service} · ${id} · `;
    const resume = (chat.pausedUntil ?? 0) > now;
    if (resume || chat.failedAt || chat.gap) {
      result.push({
        id: chat.id,
        error: !resume,
        time: resume ? (chat.pausedUntil ?? now) - 3600000 : (chat.failedAt ?? chat.updated),
        text:
          title +
          (resume
            ? "Синхронизация приостановлена."
            : chat.failedAt
              ? "Синхронизация не завершена."
              : "В истории есть пропуск."),
        tabs: all.filter((tab) => tab.service === service),
        chat: source,
        resume,
      });
    }
    if (chat.rows.some((row) => row.missing || (row.edit && row.edit.base !== row.text)))
      result.push({
        id: `conflict${chat.id}`,
        error: false,
        time: chat.updated,
        text: `${title}Конфликт локальной правки.`,
        tabs: [],
        dialog: chat.conversation,
      });
  }
  return result.sort((a, b) => Number(b.error) - Number(a.error));
}
