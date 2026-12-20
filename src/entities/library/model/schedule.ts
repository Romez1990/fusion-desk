export type BackupKind = "manual" | "automatic";
export const reasons = {
  snapshot: "Не удалось подготовить файл. Проверьте доступ к библиотеке.",
  download: "Chrome не смог сохранить файл. Проверьте папку загрузок.",
  space: "Не хватает места на диске. Освободите место.",
  canceled: "Скачивание отменено.",
  interrupted: "Скачивание прервано.",
};
export type Failure = { time: number; reason: keyof typeof reasons; attempt?: number };
export type Schedule = {
  next?: number;
  failures: number;
  last?: number;
  error?: Failure;
};
export type Download = {
  kind: BackupKind;
  name: string;
  url?: string;
  id?: number;
};
export type BackupState = {
  libraryId: string;
  epoch: string;
  schedule: Schedule;
  active?: Download;
};

// Use calendar dates across DST changes and elapsed hours for retries (docs/backups.md).
const retryDelay = 12 * 60 * 60 * 1000;
const maxAttempts = 3;

export function sunday(now: number) {
  const date = new Date(now);
  date.setDate(date.getDate() + ((7 - date.getDay()) % 7));
  date.setHours(4, 0, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 7);
  return date.getTime();
}

export function configure(schedule: Schedule, enabled: boolean, now: number): Schedule {
  if (enabled === (schedule.next !== undefined)) return schedule;
  return { ...schedule, failures: 0, next: enabled ? sunday(now) : undefined };
}

export function finished(
  schedule: Schedule,
  kind: BackupKind,
  now: number,
  reason?: Failure["reason"],
): Schedule {
  const enabled = schedule.next !== undefined;
  if (!reason) return { failures: 0, last: now, next: enabled ? sunday(now) : undefined };
  const error: Failure = { time: now, reason };
  if (kind === "manual") return { ...schedule, error };
  error.attempt = schedule.failures + 1;
  if (!enabled) return { ...schedule, error };
  const retry = error.attempt < maxAttempts;
  return {
    ...schedule,
    error,
    failures: retry ? error.attempt : 0,
    next: retry ? now + retryDelay : sunday(now),
  };
}

export function failureText(schedule: Schedule) {
  const { error, next } = schedule;
  if (!error) return "";
  const attempt = error.attempt ? `Автоматическая попытка № ${error.attempt}.` : "Ручной запуск.";
  const when =
    next === undefined
      ? "Автоматические бэкапы отключены."
      : `Ближайший запуск — ${new Date(next).toLocaleString("ru-RU")}.`;
  return `Не удалось создать бэкап. ${attempt} ${reasons[error.reason]} ${when}`;
}
