import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useMemo, useState } from "react";
import {
  applyVersion,
  type Block,
  Changed,
  type Conversation,
  current,
  emptyBlock,
  toggleVersion,
} from "../../../entities/library";
import { entries } from "../model/context";
import { timeline } from "../model/timeline";
import { useFeed } from "../model/useFeed";
import { type Controls, controls, useMemory } from "../model/useMemory";
import { Context } from "./Context";
import { type Edit, Prompts, Templates } from "./Prompts";
import { Update } from "./Update";

type Props = { dialogs: Conversation[]; dialog: string };
export function Memory({ dialogs, dialog }: Props) {
  const [page, open] = useState("");
  return (
    <>
      <Button onClick={() => open("Память")}>{dialog ? "Память" : "Общая память"}</Button>
      <Button onClick={() => open(dialog ? "Сбор контекста" : "Шаблоны промптов")}>
        {dialog ? "Сбор контекста" : "Шаблоны промптов"}
      </Button>
      {page && <Panel dialogs={dialogs} dialog={dialog} page={page} close={() => open("")} />}
    </>
  );
}
function Panel({ dialogs, dialog, page, close }: Props & { page: string; close: () => void }) {
  const { data, error, run, busy } = useMemory();
  const [title, name] = useState("");
  const [id, select] = useState("");
  const block = data?.blocks.find((b) => b.id === id && !b.deleted);
  const api = data && controls(data, run);
  return (
    <Dialog open fullWidth maxWidth="md" onClose={busy ? undefined : close}>
      <DialogTitle>{page}</DialogTitle>
      <DialogContent sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {error && <Alert severity="error">{error}</Alert>}
        <fieldset disabled={busy} style={{ border: 0, minWidth: 0 }}>
          {api &&
            (page === "Шаблоны промптов" ? (
              <Templates api={api} />
            ) : page === "Сбор контекста" ? (
              <Feed api={api} dialog={dialog} />
            ) : block ? (
              <Editor
                key={block.id}
                api={api}
                b={block}
                dialogs={dialogs}
                dialog={dialog}
                back={() => select("")}
              />
            ) : (
              <Stack spacing={2}>
                <TextField
                  label="Название блока"
                  value={title}
                  onChange={(e) => name(e.target.value)}
                />
                <Button
                  disabled={!title.trim()}
                  onClick={async () => {
                    const b = emptyBlock(dialog, title.trim());
                    if (await api.save((m) => m.blocks.push(b))) {
                      select(b.id);
                      name("");
                    }
                  }}
                >
                  Создать блок
                </Button>
                {api.data.blocks
                  .filter((b) => !b.owner || b.owner === dialog || b.links.includes(dialog))
                  .map((b) =>
                    b.deleted ? (
                      <Button
                        key={b.id}
                        onClick={() =>
                          api.save((m) => {
                            const item = m.blocks.find((x) => x.id === b.id);
                            if (item) item.deleted = false;
                          })
                        }
                      >
                        Восстановить · {b.title}
                      </Button>
                    ) : (
                      <Button key={b.id} onClick={() => select(b.id)}>
                        {!b.owner
                          ? "Общая память"
                          : b.owner === dialog
                            ? "Локальный блок"
                            : "Ярлык"}{" "}
                        · {b.title}
                      </Button>
                    ),
                  )}
              </Stack>
            ))}
        </fieldset>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={close}>
          Закрыть
        </Button>
      </DialogActions>
    </Dialog>
  );
}
function Feed({
  api,
  dialog,
  update,
}: {
  api: Controls;
  dialog: string;
  update?: { b: Block; edit: Edit; origin: string };
}) {
  const feed = useFeed(dialog);
  const rows = useMemo(() => entries(timeline(feed.rows ?? [])), [feed.rows]);
  if (feed.failed) return <Button onClick={feed.retry}>Повторить загрузку сообщений</Button>;
  if (!feed.rows) return <span>Загрузка сообщений…</span>;
  return update ? (
    <Update key={update.b.job?.step} api={api} dialog={dialog} rows={rows} {...update} />
  ) : (
    <Context api={api} dialog={dialog} rows={rows} />
  );
}
function Editor({
  api,
  b,
  dialogs,
  dialog,
  back,
}: Props & { api: Controls; b: Block; back: () => void }) {
  const v = current(b);
  const [draft, set] = useState<{ base: number; text: string }>();
  const [title, name] = useState(b.title);
  const [number, view] = useState<number>();
  const [compare, show] = useState(false);
  const [update, start] = useState(false);
  const [source, pick] = useState(dialog);
  const origin = b.owner
    ? (dialogs.find((d) => d.id === b.owner)?.title ?? "Нет диалога")
    : "Общая память";
  const edit: Edit = (change) =>
    api.save((m) => {
      const item = m.blocks.find((x) => x.id === b.id);
      if (!item) throw new Changed();
      change(item);
    });
  const available = b.versions.filter((x) => !x.deleted);
  const index = available.findIndex((x) => x.number === number);
  const selected = available[index] ?? v;
  const options = dialogs.map((d) => (
    <option key={d.id} value={d.id}>
      {d.title}
    </option>
  ));
  return (
    <Stack spacing={2}>
      <Button onClick={back}>Все блоки</Button>
      <strong>
        {origin} · {b.title}
      </strong>
      {update ? (
        <>
          <Button onClick={() => start(false)}>К блоку</Button>
          {!dialog && !b.job && (
            <select
              aria-label="Диалог для обновления"
              value={source}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">Выберите диалог</option>
              {options}
            </select>
          )}
          {b.job && dialog && b.job.dialog !== dialog ? (
            <Alert severity="info">
              Завершите запрос в диалоге «{dialogs.find((d) => d.id === b.job?.dialog)?.title}»
            </Alert>
          ) : (
            (b.job?.dialog || source) && (
              <Feed
                key={b.job?.dialog || source}
                dialog={b.job?.dialog || source}
                api={api}
                update={{ b, edit, origin }}
              />
            )
          )}
        </>
      ) : draft ? (
        <>
          {draft.base !== v.number && (
            <Alert severity="warning">Текст изменился. Текущая версия — {v.text}</Alert>
          )}
          <TextField
            multiline
            minRows={4}
            label="Текст блока"
            value={draft.text}
            onChange={(e) => set({ ...draft, text: e.target.value })}
          />
          <Button
            disabled={draft.base !== v.number || draft.text === v.text}
            onClick={async () => {
              if (await edit((d) => applyVersion(d, draft.base, draft.text, Date.now())))
                set(undefined);
            }}
          >
            Применить
          </Button>
          <Button onClick={() => set(undefined)}>Отменить изменения</Button>
        </>
      ) : (
        <>
          <div>
            № {selected.number} · {selected.text}
          </div>
          {compare && <div>Текущая · {v.text}</div>}
          <details>
            <summary>Версии</summary>
            {b.versions.map((x) => (
              <Stack key={x.number} direction="row">
                <Button
                  variant={x === v ? "contained" : "text"}
                  disabled={x.deleted}
                  onClick={() => view(x.number)}
                >
                  № {x.number} · {new Date(x.date).toLocaleString("ru-RU")} ·{" "}
                  {x.dialog
                    ? `Модель · ${dialogs.find((d) => d.id === x.dialog)?.title ?? "Нет диалога"} · Реплик — ${x.used.length}`
                    : x.number === 1
                      ? "Создание"
                      : "Ручная правка"}
                </Button>
                <Button
                  disabled={!x.deleted && available.length === 1}
                  onClick={() => edit((d) => toggleVersion(d, x.number))}
                >
                  {x.deleted ? "Восстановить" : "Удалить версию"}
                </Button>
              </Stack>
            ))}
            <Button
              disabled={!available[Math.max(index, 0) + 1]}
              onClick={() => view(available[Math.max(index, 0) + 1].number)}
            >
              Предыдущая
            </Button>
            <Button disabled={index <= 0} onClick={() => view(available[index - 1].number)}>
              Следующая
            </Button>
            <Button onClick={() => show(!compare)}>Сравнить с текущей</Button>
            <Button
              onClick={() => {
                view(undefined);
                show(false);
              }}
            >
              К текущей версии
            </Button>
          </details>
          <Button onClick={() => api.copy(selected.text)}>Копировать текст</Button>
          {selected === v && (
            <>
              <Button
                onClick={() => {
                  view(undefined);
                  set({ base: v.number, text: v.text });
                }}
              >
                Отредактировать
              </Button>
              <Button onClick={() => start(true)}>
                {b.job ? "Продолжить обновление" : "Обновить блок"}
              </Button>
              <Prompts api={api} b={b} edit={edit} />
              <TextField
                label="Название блока"
                value={title}
                onChange={(e) => name(e.target.value)}
              />
              <Button
                disabled={!title.trim() || title === b.title}
                onClick={() =>
                  edit((d) => {
                    d.title = title.trim();
                  })
                }
              >
                Переименовать
              </Button>
              <label>
                Переместить в{" "}
                <select
                  value={b.owner}
                  onChange={(e) => {
                    const owner = e.target.value;
                    edit((d) => {
                      d.owner = owner;
                      d.links = d.links.filter((k) => k !== owner);
                    });
                  }}
                >
                  <option value="">Общая память</option>
                  {options}
                </select>
              </label>
              <details>
                <summary>Ярлыки</summary>
                {dialogs
                  .filter((d) => d.id !== b.owner)
                  .map((d) => (
                    <Button
                      key={d.id}
                      onClick={() =>
                        edit((item) => {
                          item.links = item.links.includes(d.id)
                            ? item.links.filter((k) => k !== d.id)
                            : [...item.links, d.id];
                        })
                      }
                    >
                      {b.links.includes(d.id) ? "Удалить ярлык" : "Создать ярлык"} · {d.title}
                    </Button>
                  ))}
              </details>
              <Button
                color="error"
                onClick={async () => {
                  if (
                    await edit((d) => {
                      d.deleted = true;
                    })
                  )
                    back();
                }}
              >
                Удалить исходный блок
              </Button>
            </>
          )}
        </>
      )}
    </Stack>
  );
}
