import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Stack,
  Typography,
} from "@mui/material";
import { useRef, useState } from "react";
import {
  type Action,
  content,
  mark,
  marks,
  parts,
  relocate,
  updateMessage,
  working,
} from "../../../entities/library";
import type { Message } from "../../../shared/lib/chat";
import type { timeline } from "../model/timeline";

type Entry = ReturnType<typeof timeline>[number];
type Options = { changes: boolean; system: boolean; bounds: boolean };
const labels = {
  changes: "Показывать изменения",
  system: "Показывать системные сообщения",
  bounds: "Показывать границы чатов",
};

export function Messages({ rows }: { rows: Entry[] }) {
  const [view, set] = useState<Options>({ changes: false, system: false, bounds: false });
  if (!rows.length) return null;
  const groups: Entry[][] = [];
  for (const entry of rows) {
    const row = entry.message;
    const last = groups.at(-1);
    if (row.hidden && last?.[0]?.message.hidden) last.push(entry);
    else if (row.hidden || view.system || working(row).trim() || conflict(row))
      groups.push([entry]);
  }
  let previous: Entry | undefined;
  return (
    <Stack spacing={2} sx={{ mt: 2 }}>
      <div>
        {(["changes", "system", "bounds"] as const).map((key) => (
          <FormControlLabel
            key={key}
            label={labels[key]}
            control={
              <Checkbox
                checked={view[key]}
                onChange={(_, checked) => set({ ...view, [key]: checked })}
              />
            }
          />
        ))}
      </div>
      {groups.map((group) => {
        const first = group[0];
        if (!first) return null;
        const render = (entry: Entry) => (
          <Article key={entry.chat.id + entry.message.id} entry={entry} view={view} />
        );
        const key = first.chat.id + first.message.id;
        if (first.message.hidden)
          return view.changes || group.some((e) => conflict(e.message)) ? (
            <details key={key}>
              <summary>
                Скрыто сообщений — {group.length}
                {group.some((e) => conflict(e.message)) && " · Конфликт"}
              </summary>
              {group.map(render)}
            </details>
          ) : null;
        const from = previous;
        previous = first;
        return (
          <div key={key}>
            {view.bounds && from && from.chat.id !== first.chat.id && (
              <Divider>
                {from.chat.service} · {from.chat.chat} → {first.chat.service} · {first.chat.chat}
              </Divider>
            )}
            {render(first)}
          </div>
        );
      })}
    </Stack>
  );
}
function conflict(row: Message) {
  return row.missing || (row.edit && row.edit.base !== row.text);
}

function Article({ entry, view }: { entry: Entry; view: Options }) {
  const { chat, message, time } = entry;
  const [open, setOpen] = useState(false);
  const [state, set] = useState("idle");
  const busy = state === "busy";
  async function save(action: Action) {
    set("busy");
    try {
      await updateMessage(chat.id, message, action);
      setOpen(false);
      set("idle");
    } catch {
      console.error("Message update failed");
      set("error");
    }
  }
  return (
    <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      <Typography variant="subtitle2" color="primary">
        {message.author === "user" ? "Вы" : "Ассистент"} · {chat.service} · {chat.chat}
        {time !== undefined && (
          <span
            title={
              message.exact === undefined
                ? "Расчётное время по соседним репликам или первому наблюдению"
                : undefined
            }
          >
            {" "}
            · {message.exact === undefined && "≈"}
            {new Date(time).toLocaleString("ru-RU")}
          </span>
        )}
        {message.status &&
          " · " +
            {
              generating: "Генерируется",
              complete: "Завершён",
              interrupted: "Прерван",
              error: "Ошибка",
            }[message.status]}
      </Typography>

      {parts(content(message), marks(message)).map((p) =>
        p.system ? (
          view.system && <mark key={p.offset}>Системное · {p.text}</mark>
        ) : message.author === "assistant" ? (
          <Markdown key={p.offset} text={p.text} />
        ) : (
          p.text
        ),
      )}
      {view.changes && message.edit && (
        <details>
          <summary>Изменено · Оригинал</summary>
          {message.text}
        </details>
      )}
      <div>
        {message.missing ? (
          <Alert severity="warning">
            Ветка изменилась. Локальная правка сохранена.
            <Button disabled={busy} onClick={() => save("keep")}>
              Оставить локально
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm("Принять удаление сообщения и потерять локальную правку навсегда?")
                )
                  void save("remove");
              }}
            >
              Принять удаление
            </Button>
          </Alert>
        ) : (
          <Button
            color={conflict(message) ? "warning" : "primary"}
            disabled={busy}
            onClick={() => setOpen(true)}
          >
            {conflict(message) ? "Разрешить конфликт" : "Редактировать"}
          </Button>
        )}
        <Button disabled={busy} onClick={() => save(message.hidden ? "restore" : "hide")}>
          {message.hidden ? "Восстановить сообщение" : "Скрыть"}
        </Button>
      </div>
      {state === "error" && !open && <Failure />}
      {open && (
        <Editor
          key={JSON.stringify([message.text, message.edit, message.marks, message.missing])}
          row={message}
          save={save}
          state={state}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
}
function Failure() {
  return (
    <Alert severity="error">
      Не удалось сохранить сообщение. Проверьте актуальную версию и повторите действие.
    </Alert>
  );
}

function Editor({
  row,
  save,
  state,
  close,
}: {
  row: Message;
  save: (action: Action) => void;
  state: string;
  close: () => void;
}) {
  const merge = conflict(row);
  const original = content(row);
  const base = merge && row.edit ? row.edit.base : original;
  const [text, set] = useState(base);
  const [ranges, update] = useState(relocate(original, base, marks(row)));
  const input = useRef<HTMLTextAreaElement>(null);
  function replace(value: string) {
    update(relocate(text, value, ranges));
    set(value);
  }
  function toggle(on: boolean) {
    const el = input.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    update(mark(ranges, a === b ? 0 : a, a === b ? text.length : b, on));
  }
  function side(label: string, value: string) {
    return (
      <div style={{ flex: 1, minWidth: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        <Typography>{label}</Typography>
        {Array.from(value.matchAll(/^.*$/gm)).map(({ 0: line, index }, i) => (
          <div key={index}>{base.split("\n")[i] === line ? line : <mark>{line}</mark>}</div>
        ))}
        <Button onClick={() => replace(value)}>Взять целиком</Button>
      </div>
    );
  }
  const busy = state === "busy";
  return (
    <Dialog open fullWidth maxWidth={merge ? "lg" : "sm"} onClose={busy ? undefined : close}>
      <DialogTitle>{merge ? "Разрешить конфликт" : "Редактировать сообщение"}</DialogTitle>
      <DialogContent>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          {merge && side("На сайте", row.text)}
          <div style={{ flex: 1, minWidth: 0 }}>
            <label>
              Результат
              <textarea
                ref={input}
                rows={10}
                style={{ width: "100%", font: "inherit" }}
                value={text}
                onChange={(e) => replace(e.target.value)}
              />
            </label>
            <Typography variant="caption">
              Без выделения метка применяется ко всему сообщению
            </Typography>
            <div>
              <Button onClick={() => toggle(true)}>Отметить как системное</Button>
              <Button onClick={() => toggle(false)}>Снять метку</Button>
            </div>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {parts(text, ranges).map((part) =>
                part.system ? (
                  <mark key={part.offset}>{part.text}</mark>
                ) : row.author === "assistant" ? (
                  <Markdown key={part.offset} text={part.text} />
                ) : (
                  part.text
                ),
              )}
            </div>
          </div>
          {merge && side("В Fusion Desk", original)}
        </Stack>
        {state === "error" && <Failure />}
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={close}>
          Отменить изменения
        </Button>
        <Button
          variant="contained"
          disabled={busy || !text.trim() || row.missing}
          onClick={() => save({ text, marks: ranges })}
        >
          Применить
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function Markdown({ text }: { text: string }) {
  return (
    <>
      {text.split(/(```[\s\S]*?```|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g).map((token, i) => {
        if (i % 2 === 0) return token;
        const key = i + token;
        if (token.startsWith("```")) return <code key={key}>{token.slice(3, -3)}</code>;
        if (token.startsWith("`")) return <code key={key}>{token.slice(1, -1)}</code>;
        if (token.startsWith("**")) return <strong key={key}>{token.slice(2, -2)}</strong>;
        return <em key={key}>{token.slice(1, -1)}</em>;
      })}
    </>
  );
}
