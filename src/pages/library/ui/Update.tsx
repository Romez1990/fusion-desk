import { Alert, Button, Checkbox, Stack, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { applyVersion, type Block, current, type Job } from "../../../entities/library";
import {
  advance,
  defaults,
  type Entry,
  fingerprint,
  instruction,
  request,
  split,
} from "../model/context";
import type { Controls } from "../model/useMemory";
import type { Edit } from "./Prompts";

type Props = { b: Block; api: Controls; dialog: string; rows: Entry[]; edit: Edit; origin: string };
export function Update({ b, api, dialog, rows, edit, origin }: Props) {
  const [selected, select] = useState<string[]>([]);
  const [start, anchor] = useState("");
  const [note, setNote] = useState("");
  const [words, setWords] = useState("");
  const [limit, setLimit] = useState(6000);
  const [prompt, choose] = useState("");
  const [answer, set] = useState("");
  const [hashes, record] = useState<Record<string, string>>({});
  const [failed, fail] = useState(false);
  const version = current(b);
  const used = b.versions.filter((v) => !v.deleted && v.dialog === dialog).flatMap((v) => v.used);
  useEffect(() => {
    let active = true;
    Promise.all(rows.map(fingerprint))
      .then((items) => {
        if (active) record(Object.fromEntries(items.map((x) => [x.key, x.hash])));
      })
      .catch(() => {
        console.error("Fingerprint failed");
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [rows]);
  const job = b.job;
  const chosen = rows.filter((r) => selected.includes(r.key));
  const valid = Number.isSafeInteger(limit) && limit >= 2;
  const parts = valid
    ? split(
        chosen.map((r) => r.text),
        limit,
      )
    : [];
  const draft: Job = {
    step: "",
    base: version.number,
    dialog,
    used: [],
    parts: parts.length ? parts : [""],
    limit,
    merge: false,
    answers: [],
    note,
    words,
    instructions: {
      ...defaults,
      Обновление: instruction(api.data, b, "Обновление", prompt),
      Часть: instruction(api.data, b, "Часть"),
      Объединение: instruction(api.data, b, "Объединение"),
    },
  };
  const query = request(b, job ?? draft);
  if (!job && parts.length > 1) {
    const merge = request(b, { ...draft, merge: true });
    query.missing = [...new Set([...query.missing, ...merge.missing])];
  }
  const stale = job && job.base !== version.number;
  const missing = used.filter((u) => !rows.some((r) => r.key === u.key));
  async function prepare() {
    if (
      chosen.some((r) => r.text.length > limit) &&
      !confirm("Есть реплика длиннее лимита. Разделить её на части?")
    )
      return;
    try {
      draft.used = await Promise.all(chosen.map(fingerprint));
    } catch {
      console.error("Fingerprint failed");
      fail(true);
      return;
    }
    draft.step = crypto.randomUUID();
    await edit((d) => {
      d.job = draft;
    });
  }
  async function submit() {
    if (!job) return;
    if (
      await edit((d) => {
        if (!d.job) return;
        if (job.parts.length > 1) advance(d.job, answer);
        else applyVersion(d, job.base, answer, Date.now(), d.job);
      })
    ) {
      set("");
      select([]);
      setNote("");
    }
  }
  return (
    <Stack spacing={2}>
      <strong>
        {origin} · {b.title} · Текущая версия № {version.number}
      </strong>
      <div>{version.text}</div>
      {failed && (
        <Alert severity="error">Не удалось проверить отметки. Откройте форму заново.</Alert>
      )}
      {missing.length > 0 && (
        <Alert severity="warning">
          Нет в рабочей ленте ранее использованных реплик —{" "}
          {new Set(missing.map((u) => u.key)).size}
        </Alert>
      )}
      {!!query.missing.length && (
        <Alert severity="warning">Заполните переменные — {query.missing.join(", ")}</Alert>
      )}
      {job ? (
        <>
          {stale && (
            <Alert severity="warning">
              Блок изменился. Сравните ответ с текущим текстом. Для нового запроса отмените
              изменения.
            </Alert>
          )}
          <strong>
            {job.merge ? "Объединение" : "Запрос"} · {job.answers.length + 1} из {job.parts.length}
          </strong>
          <div>{query.text}</div>
          <Button disabled={!!query.missing.length} onClick={() => api.copy(query.text)}>
            Копировать запрос
          </Button>
          <TextField
            multiline
            minRows={4}
            label="Ответ модели"
            value={answer}
            onChange={(e) => set(e.target.value)}
          />
          <Button disabled={stale || !answer.trim() || !!query.missing.length} onClick={submit}>
            {job.parts.length > 1 ? "Сохранить итог части" : "Применить"}
          </Button>
          <Button
            onClick={async () => {
              if (
                confirm("Отменить изменения и удалить сохранённые итоги этого запроса?") &&
                (await edit((d) => {
                  delete d.job;
                }))
              )
                set("");
            }}
          >
            Отменить изменения
          </Button>
        </>
      ) : (
        <>
          <select
            aria-label="Промпт обновления"
            value={prompt}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Основной промпт обновления</option>
            {b.prompts
              .filter((p) => p.action === "Обновление")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {instruction(api.data, b, p.action, p.id).slice(0, 100)}
                </option>
              ))}
          </select>
          <Button onClick={() => select(rows.map((r) => r.key))}>Выбрать всю ленту</Button>
          <Button onClick={() => select([])}>Снять выбор</Button>
          <span>Для диапазона выберите первую реплику и последнюю с Shift</span>
          {rows.map((r, i) => {
            const previous = used.find((u) => u.key === r.key);
            return (
              <label key={r.key} htmlFor={r.key}>
                <Checkbox
                  id={r.key}
                  checked={selected.includes(r.key)}
                  onChange={(e, on) => {
                    const from = rows.findIndex((x) => x.key === start);
                    const range =
                      "shiftKey" in e.nativeEvent && e.nativeEvent.shiftKey && from >= 0
                        ? rows.slice(Math.min(from, i), Math.max(from, i) + 1)
                        : [r];
                    const keys = range.map((x) => x.key);
                    select(
                      on
                        ? [...new Set([...selected, ...keys])]
                        : selected.filter((k) => !keys.includes(k)),
                    );
                    anchor(r.key);
                  }}
                />
                {r.label}{" "}
                {previous &&
                  (hashes[r.key] && previous.hash !== hashes[r.key]
                    ? "· Изменено после использования"
                    : "· Использовано")}
                <br />
                {r.text}
              </label>
            );
          })}
          <TextField
            multiline
            label="Уточнение"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <TextField
            type="number"
            label="Лимит слов"
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
          <TextField
            type="number"
            label="Символов в части (от 2)"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
          <Button
            disabled={!valid || (!chosen.length && !note.trim()) || !!query.missing.length}
            onClick={prepare}
          >
            Подготовить запрос
          </Button>
        </>
      )}
    </Stack>
  );
}
