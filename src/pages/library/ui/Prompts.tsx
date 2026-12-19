import { Button, Stack, TextField } from "@mui/material";
import { useRef, useState } from "react";
import type { ActionName, Block, Prompt } from "../../../entities/library";
import { type Memory, updateTemplate } from "../../../entities/library";
import { writeQueue } from "../../../shared/lib/writeQueue";
import { actions, defaults, instruction, render } from "../model/context";
import type { Controls } from "../model/useMemory";
import { useTree } from "../model/useTree";
import { Folders, Located } from "./Folders";

export function Templates({ api, error }: { api: Controls; error: string }) {
  const tree = useTree(api, "templates");
  const templates = tree.filter(api.data.templates);
  const [id, select] = useState("");
  const [title, name] = useState("");
  const [text, set] = useState("");
  const template = api.data.templates.find((t) => t.id === id);
  type Template = Memory["templates"][number];
  const previous = useRef<Template | undefined>(undefined);
  const [status, report] = useState<"saved" | "pending" | "failed">("saved");
  const [queue] = useState(() =>
    writeQueue<Template>(async (next) => {
      if (!previous.current) return;
      await updateTemplate(previous.current, next);
      previous.current = next;
    }, report),
  );
  function change(title: string, text: string) {
    name(title);
    set(text);
    if (id && title.trim() && text.trim()) queue.submit({ id, title, text });
  }
  function open(key: string) {
    const t = api.data.templates.find((t) => t.id === key);
    previous.current = t;
    report("saved");
    select(key);
    name(t?.title ?? "");
    set(t?.text ?? "");
  }
  async function remove() {
    if (!template) return;
    const count = api.data.blocks.filter((b) =>
      b.prompts.some((p) => p.template === id && p.local === undefined),
    ).length;
    if (
      !confirm(
        `Удалить шаблон «${template.title}»? Связанных блоков — ${count}. Инструкции сохранятся локально. Шаблон можно восстановить из корзины без прежних связей.`,
      )
    )
      return;
    if (
      await api.save((m) => {
        for (const b of m.blocks)
          for (const p of b.prompts)
            if (p.template === id) {
              p.local ??= template.text;
              delete p.template;
            }
        m.trash ??= [];
        m.trash.push({
          kind: "Шаблон",
          template,
          title: template.title,
          time: Date.now(),
          id: crypto.randomUUID(),
        });
        m.templates = m.templates.filter((t) => t.id !== id);
      })
    )
      open("");
  }
  return (
    <Stack spacing={2}>
      <Folders tree={tree} api={api} error={error} />
      {template && (
        <Located tree={tree} id={template.id} ids={templates.map((x) => x.id)} manual={false}>
          {template.title}
        </Located>
      )}
      <select
        disabled={status === "pending"}
        aria-label="Шаблон"
        value={id}
        onChange={(e) => open(e.target.value)}
      >
        <option value="">Новый шаблон</option>
        {(template && !templates.includes(template) ? [template, ...templates] : templates).map(
          (t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ),
        )}
      </select>
      <TextField
        label="Название шаблона"
        value={title}
        onChange={(e) => change(e.target.value, text)}
      />
      <TextField
        multiline
        label="Инструкция"
        value={text}
        onChange={(e) => change(title, e.target.value)}
      />
      {id && (!title.trim() || !text.trim()) && (
        <span>Для сохранения заполните название и инструкцию.</span>
      )}
      {status === "failed" && (
        <Button onClick={() => queue.retry()}>
          Не удалось сохранить. Повторить запись или заново выбрать шаблон
        </Button>
      )}
      {!id && (
        <Button
          disabled={!title.trim() || !text.trim()}
          onClick={async () => {
            if (
              await api.save((m) => {
                const key = crypto.randomUUID();
                m.templates.push({ title, text, id: key });
                tree.add(m, key);
              })
            )
              open("");
          }}
        >
          Создать шаблон
        </Button>
      )}
      {template && (
        <Button disabled={status !== "saved"} onClick={remove}>
          Удалить шаблон
        </Button>
      )}
    </Stack>
  );
}
export type Edit = (change: (b: Block) => void) => Promise<boolean>;
export function Prompts({ api, b, edit }: { api: Controls; b: Block; edit: Edit }) {
  const [action, choose] = useState<ActionName>("Обновление");
  const [template, link] = useState("");
  const [local, set] = useState("");
  const [words, limit] = useState("");
  const source = api.data.templates.find((t) => t.id === template);
  const result = render(instruction(api.data, b, "Копирование"), b, { лимит_слов: words });
  return (
    <Stack spacing={2}>
      <TextField
        type="number"
        label="Лимит слов"
        value={words}
        onChange={(e) => limit(e.target.value)}
      />
      {result.missing.length > 0 && <span>Заполните переменные — {result.missing.join(", ")}</span>}
      <Button disabled={!!result.missing.length} onClick={() => api.copy(result.text)}>
        Копировать с промптом
      </Button>
      <details>
        <summary>Промпты блока</summary>
        <Stack spacing={2}>
          {b.prompts.map((p) => {
            const original = api.data.templates.find((t) => t.id === p.template);
            const main = b.prompts.find((x) => x.action === p.action) === p;
            function update(fn: (item: Prompt) => void) {
              edit((d) => {
                const item = d.prompts.find((x) => x.id === p.id);
                if (item) fn(item);
              });
            }
            return (
              <div key={p.id}>
                <strong>
                  {p.action} · {original?.title ?? "Свой промпт"} {main && "· Основной"}
                </strong>
                {p.local !== undefined ? (
                  <Local
                    key={p.local}
                    value={p.local}
                    save={(text) =>
                      update((item) => {
                        item.local = text;
                      })
                    }
                  />
                ) : (
                  <p>{original?.text}</p>
                )}
                {original &&
                  (p.local === undefined ? (
                    <Button
                      onClick={() =>
                        update((item) => {
                          item.local = original.text;
                        })
                      }
                    >
                      Отвязать
                    </Button>
                  ) : (
                    <Button
                      onClick={() => {
                        if (
                          confirm(
                            `Локальная инструкция\n${p.local}\n\nШаблон\n${original.text}\n\nЗаменить инструкцию?`,
                          )
                        )
                          update((item) => {
                            delete item.local;
                          });
                      }}
                    >
                      Привязать обратно
                    </Button>
                  ))}
                {!main && (
                  <Button
                    onClick={() =>
                      edit((d) => {
                        d.prompts = [p, ...d.prompts.filter((x) => x.id !== p.id)];
                      })
                    }
                  >
                    Сделать основным
                  </Button>
                )}
                <Button
                  onClick={() => {
                    if (confirm("Удалить промпт из блока без возможности восстановления?"))
                      edit((d) => {
                        d.prompts = d.prompts.filter((x) => x.id !== p.id);
                      });
                  }}
                >
                  Удалить промпт
                </Button>
              </div>
            );
          })}
          <select
            aria-label="Назначение"
            value={action}
            onChange={(e) => choose(e.target.value as ActionName)}
          >
            {actions.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <select
            aria-label="Связать с шаблоном"
            value={template}
            onChange={(e) => link(e.target.value)}
          >
            <option value="">Свой промпт</option>
            {api.data.templates.map((t) => (
              <option key={t.id} value={t.id}>
                Связать с шаблоном · {t.title}
              </option>
            ))}
          </select>
          {source ? (
            <p>{source.text}</p>
          ) : (
            <TextField
              multiline
              label="Свой промпт"
              placeholder={defaults[action]}
              value={local}
              onChange={(e) => set(e.target.value)}
            />
          )}
          <Button
            disabled={!source && !local.trim()}
            onClick={async () => {
              if (
                await edit((d) =>
                  d.prompts.push({
                    id: crypto.randomUUID(),
                    action,
                    ...(source ? { template } : { local }),
                  }),
                )
              )
                set("");
            }}
          >
            Добавить промпт
          </Button>
        </Stack>
      </details>
    </Stack>
  );
}
function Local({ value, save }: { value: string; save: (text: string) => void }) {
  const [text, set] = useState(value);
  return (
    <Stack>
      <TextField
        multiline
        label="Локальная инструкция"
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <Button disabled={!text.trim() || text === value} onClick={() => save(text)}>
        Сохранить инструкцию
      </Button>
    </Stack>
  );
}
