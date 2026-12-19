import { Alert, Button, Checkbox, Stack, TextField } from "@mui/material";
import { useState } from "react";
import { context, type Entry, visible } from "../model/context";
import type { Controls } from "../model/useMemory";

export function Context({ api, dialog, rows }: { api: Controls; dialog: string; rows: Entry[] }) {
  const [count, setCount] = useState(3);
  const [extras, setExtras] = useState<string[]>([]);
  const [words, setWords] = useState("");
  const [preview, set] = useState<string>();
  const blocks = api.data.blocks.filter((b) => visible(b, dialog));
  const order = (api.data.orders[dialog] ?? []).filter((id) => blocks.some((b) => b.id === id));
  const result = context(api.data, dialog, rows, count, extras, words);
  function reorder(ids: string[]) {
    api.save((m) => {
      m.orders[dialog] = ids;
    });
  }
  function move(id: string, index: number) {
    const next = order.filter((x) => x !== id);
    next.splice(index, 0, id);
    reorder(next);
  }
  if (preview !== undefined)
    return (
      <Stack spacing={2}>
        <TextField
          multiline
          label="Итоговый текст"
          value={preview}
          onChange={(e) => set(e.target.value)}
        />
        <span>Символов — {preview.length}. Добавьте вопрос после закрывающей строки.</span>
        <Button disabled={!preview} onClick={() => api.copy(preview)}>
          Копировать
        </Button>
        <Button onClick={() => set(undefined)}>Вернуться к выбору</Button>
      </Stack>
    );
  return (
    <Stack spacing={2}>
      {blocks
        .sort(
          (a, b) => (order.indexOf(a.id) + 1 || Infinity) - (order.indexOf(b.id) + 1 || Infinity),
        )
        .map((b) => {
          const index = order.indexOf(b.id);
          return (
            <Stack
              key={b.id}
              direction="row"
              draggable={index >= 0}
              onDragStart={(e) => e.dataTransfer.setData("text/plain", b.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain");
                if (order.includes(id) && index >= 0) move(id, index);
              }}
            >
              <label htmlFor={b.id}>
                <Checkbox
                  id={b.id}
                  checked={index >= 0}
                  onChange={() =>
                    reorder(index >= 0 ? order.filter((id) => id !== b.id) : [...order, b.id])
                  }
                />
                {b.title}
              </label>
              {index >= 0 && (
                <>
                  <Button disabled={!index} onClick={() => move(b.id, index - 1)}>
                    Выше
                  </Button>
                  <Button
                    disabled={index === order.length - 1}
                    onClick={() => move(b.id, index + 1)}
                  >
                    Ниже
                  </Button>
                </>
              )}
            </Stack>
          );
        })}
      <TextField
        label="Последних сообщений"
        type="number"
        value={count}
        onChange={(e) => setCount(Math.max(0, Math.floor(Number(e.target.value))))}
      />
      {rows
        .filter((r) => r.partial)
        .map((r) => (
          <label key={r.key} htmlFor={r.key}>
            <Checkbox
              id={r.key}
              checked={extras.includes(r.key)}
              onChange={(_, on) =>
                setExtras(on ? [...extras, r.key] : extras.filter((k) => k !== r.key))
              }
            />
            Незавершённое · {r.text}
          </label>
        ))}
      <TextField
        type="number"
        label="Лимит слов для шаблонов"
        value={words}
        onChange={(e) => setWords(e.target.value)}
      />
      {!!result.missing.length && (
        <Alert severity="warning">Заполните переменные — {result.missing.join(", ")}</Alert>
      )}
      <Button disabled={!result.text || !!result.missing.length} onClick={() => set(result.text)}>
        Собрать контекст
      </Button>
    </Stack>
  );
}
