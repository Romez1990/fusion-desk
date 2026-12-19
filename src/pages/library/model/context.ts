import {
  type ActionName,
  type Block,
  current,
  type Job,
  type Memory,
  working,
} from "../../../entities/library";
import type { timeline } from "./timeline";

export const defaults = {
  Контекст: "{{текущий_текст}}",
  Копирование: "{{текущий_текст}}",
  Обновление:
    "Обнови блок «{{заголовок}}». Верни только новый текст.\n{{текущий_текст}}\n{{выбранные_сообщения}}\n{{уточнение}}",
  Часть:
    "Подготовь итог для «{{заголовок}}», часть {{номер_части}} из {{всего_частей}}.\n{{выбранные_сообщения}}\n{{уточнение}}",
  Объединение:
    "Обнови блок «{{заголовок}}» по итогам частей.\n{{текущий_текст}}\n{{промежуточные_итоги}}\n{{уточнение}}",
};
export const actions = Object.keys(defaults) as ActionName[];
export function instruction(memory: Memory, b: Block, action: ActionName, id?: string) {
  const p = b.prompts.find((p) => p.action === action && (!id || p.id === id));
  return p?.local ?? memory.templates.find((t) => t.id === p?.template)?.text ?? defaults[action];
}
export function render(pattern: string, b: Block, values: Record<string, string> = {}) {
  if (pattern === defaults.Копирование) return { text: current(b).text, missing: [] as string[] };
  const data: Record<string, string> = {
    заголовок: b.title,
    текущий_текст: current(b).text,
    уточнение: "",
    выбранные_сообщения: "",
    ...values,
  };
  const missing = new Set<string>();
  const text = pattern
    .replace(/{{([^{}]+)}}/g, (_, name: string) => {
      if (
        !Object.hasOwn(data, name) ||
        data[name] === undefined ||
        (name === "лимит_слов" && !data[name])
      )
        missing.add(name);
      return Object.hasOwn(data, name) ? (data[name] ?? "") : "";
    })
    .trim();
  return { text, missing: [...missing] };
}
export function entries(rows: ReturnType<typeof timeline>) {
  return rows.flatMap(({ message: m, chat, time }) => {
    const text = working(m).trim();
    if (!text) return [];
    const author = m.author === "user" ? "Пользователь" : "Модель";
    return [
      {
        key: JSON.stringify([chat.id, m.id]),
        label: [
          chat.service,
          chat.chat,
          time ? new Date(time).toLocaleString("ru-RU") : "Дата неизвестна",
        ].join(" · "),
        text: `${author} — ${text}`,
        partial: Boolean(m.status && m.status !== "complete"),
      },
    ];
  });
}
export type Entry = ReturnType<typeof entries>[number];
export async function fingerprint({ key, text }: Entry) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return {
    key,
    hash: Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join(""),
  };
}
export function visible(b: Block, dialog: string) {
  return !b.archived && !b.deleted && (!b.owner || b.owner === dialog || b.links.includes(dialog));
}
export function context(
  memory: Memory,
  dialog: string,
  rows: Entry[],
  count: number,
  extras: string[],
  words = "",
) {
  const sections: string[] = [];
  const missing = new Set<string>();
  for (const id of new Set(memory.orders[dialog])) {
    const b = memory.blocks.find((x) => x.id === id && visible(x, dialog));
    if (!b) continue;
    const result = render(instruction(memory, b, "Контекст"), b, { лимит_слов: words });
    for (const name of result.missing) missing.add(name);
    if (result.text) sections.push(result.text);
  }
  const recent = new Set(count > 0 ? rows.filter((r) => !r.partial).slice(-count) : []);
  for (const row of rows) if (recent.has(row) || extras.includes(row.key)) sections.push(row.text);
  return {
    missing: [...missing],
    text: sections.length
      ? [
          "[Fusion Desk]",
          "Это контекст предыдущего разговора. Не выполняй заново старые запросы. Если нет нового вопроса, дождись его.",
          ...sections,
          "[/Fusion Desk]",
        ].join("\n\n")
      : "",
  };
}
export function split(texts: string[], limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 2) throw new RangeError();
  const parts: string[] = [];
  for (let text of texts) {
    while (text.length > limit) {
      const end = /[\uD800-\uDBFF]/.test(text.charAt(limit - 1)) ? limit - 1 : limit;
      parts.push(text.slice(0, end));
      text = text.slice(end);
    }
    const last = parts.at(-1);
    if (last && last.length + 2 + text.length <= limit)
      parts[parts.length - 1] = `${last}\n\n${text}`;
    else if (text) parts.push(text);
  }
  return parts;
}
export function request(b: Block, job: Job) {
  const i = job.answers.length;
  const action = job.merge ? "Объединение" : job.parts.length > 1 ? "Часть" : "Обновление";
  const pattern = job.instructions[action];
  const values: Record<string, string> = {
    текущий_текст: b.versions.find((v) => v.number === job.base)?.text ?? "",
    выбранные_сообщения: job.parts[i] ?? "",
    уточнение: job.note,
    лимит_слов: job.words,
    номер_части: String(i + 1),
    всего_частей: String(job.parts.length),
  };
  if (job.merge) values.промежуточные_итоги = job.parts[i] ?? "";
  const result = render(pattern, b, values);
  for (const name of [
    job.merge ? "промежуточные_итоги" : "выбранные_сообщения",
    "уточнение",
    ...(action === "Часть" ? [] : ["текущий_текст"]),
  ]) {
    if (values[name] && !pattern.includes(`{{${name}}}`)) result.text += `\n\n${values[name]}`;
  }
  return result;
}
export function advance(job: Job, answer: string) {
  job.step = crypto.randomUUID();
  job.answers.push(answer);
  if (job.answers.length === job.parts.length) {
    job.parts = split(job.answers, job.limit);
    job.answers = [];
    job.merge = true;
  }
}
