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
import { useEffect, useState } from "react";
import {
  accountKey,
  Changed,
  type Chat,
  cleanup,
  type Memory,
  observeChats,
  restore,
  retention,
  toggleVersion,
  writeMemory,
} from "../../../entities/library";
import { Busy } from "../../../shared/ui/Busy";

import type { useMemory } from "../model/useMemory";
import { Backups } from "./Backups";
export function useSources() {
  const [rows, set] = useState<Chat[]>([]);
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (failed) return;
    const sub = observeChats.subscribe({
      next: set,
      error: () => {
        console.error("Chat list failed");
        fail(true);
      },
    });
    return () => sub.unsubscribe();
  }, [failed]);
  const latest = new Map<string, number>();
  for (const c of rows) {
    const t = c.rows.reduce((max, r) => Math.max(max, r.exact ?? r.estimated ?? 0), 0);
    latest.set(c.conversation, Math.max(latest.get(c.conversation) ?? 0, t));
  }
  return { rows, latest, failed, retry: () => fail(false) };
}
type Props = { state: ReturnType<typeof useMemory>; chats: Chat[] };
export function Management({ state, chats }: Props) {
  const [page, show] = useState("");
  const { data, error, run, busy } = state;
  const [now, tick] = useState(Date.now);
  const [failed, fail] = useState(false);
  const accounts = new Map(chats.map((c) => [accountKey(c), c]));
  const items = data ? removed(data) : [];
  const next = Math.min(...items.map((x) => x.time + retention));
  useEffect(() => {
    const clean = () =>
      cleanup().then(
        () => fail(false),
        () => {
          console.error("Trash cleanup failed");
          fail(true);
        },
      );
    void clean();
    const timer = setTimeout(
      () => tick(Date.now()),
      Math.max(100, Math.min(3600000, next <= now ? 60000 : next - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [next, now]);
  return (
    <>
      <Button onClick={() => show("Настройки")}>Настройки</Button>
      <Button
        onClick={() => {
          tick(Date.now());
          show("Корзина");
        }}
      >
        Корзина
      </Button>
      {failed && (
        <Alert
          severity="error"
          action={<Button onClick={() => tick(Date.now())}>Повторить</Button>}
        >
          Не удалось очистить корзину.
        </Alert>
      )}
      {page && (
        <Dialog open fullWidth onClose={() => show("")}>
          <DialogTitle>{page}</DialogTitle>
          <DialogContent>
            {error && <Alert severity="error">{error}</Alert>}
            {busy && <Busy />}
            {page === "Настройки" ? (
              <Stack spacing={2}>
                <Backups />
                <h3>Аккаунты</h3>
                {!accounts.size && "Подключите чат через попап."}
                {[...accounts].map(([id, c]) => (
                  <Account
                    key={id}
                    state={state}
                    id={id}
                    title={`${c.service} · …${c.account.slice(-6)}`}
                  />
                ))}
              </Stack>
            ) : (
              <>
                <p>Удалённые объекты хранятся 90 дней.</p>
                {!items.some((x) => x.time + retention > now) && "Корзина пуста"}
                {items
                  .filter((x) => x.time + retention > now)
                  .sort((a, b) => b.time - a.time)
                  .map((x) => (
                    <Stack key={x.id} sx={{ overflowWrap: "anywhere", mb: 2 }}>
                      {x.kind} · {x.title} · до{" "}
                      {new Date(x.time + retention).toLocaleString("ru-RU")}
                      <Button disabled={busy} onClick={() => run(x.restore)}>
                        Восстановить
                      </Button>
                    </Stack>
                  ))}
              </>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => show("")}>Закрыть</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}

function removed(data: Memory) {
  const result: {
    id: string;
    title: string;
    kind: string;
    time: number;
    restore: () => Promise<unknown>;
  }[] = (data.trash ?? []).map((t) => ({ ...t, restore: () => restore(t.id) }));
  for (const b of data.blocks) {
    if (b.archived) continue;
    if (b.deleted) {
      result.push({
        kind: "Блок",
        title: b.title,
        id: b.id,
        time: b.removedAt ?? Date.now(),
        restore: () =>
          writeMemory(data, (m) => {
            const block = m.blocks.find((x) => x.id === b.id);
            if (!block || Date.now() - (block.removedAt ?? Date.now()) >= retention)
              throw new Changed();
            delete block.deleted;
            delete block.removedAt;
          }),
      });
      continue;
    }
    for (const v of b.versions)
      if (v.deleted)
        result.push({
          kind: "Версия",
          title: `${b.title} № ${v.number}`,
          id: `${b.id}:${v.number}`,
          time: v.removedAt ?? Date.now(),
          restore: () =>
            writeMemory(data, (m) => {
              const block = m.blocks.find((x) => x.id === b.id);
              if (!block) throw new Changed();
              toggleVersion(block, v.number);
            }),
        });
  }
  return result;
}
function Account({ state, id, title }: { state: Props["state"]; id: string; title: string }) {
  const value = state.data?.labels?.[id] ?? "";
  const [draft, set] = useState<string>();
  return (
    <Stack direction="row">
      <TextField label={title} value={draft ?? value} onChange={(e) => set(e.target.value)} />
      <Button
        disabled={state.busy || draft === undefined}
        onClick={async () => {
          const data = state.data;
          if (
            data &&
            draft !== undefined &&
            (await state.run(() =>
              writeMemory(data, (m) => {
                m.labels ??= {};
                m.labels[id] = draft.trim();
              }),
            ))
          )
            set((current) => (current === draft ? undefined : current));
        }}
      >
        Сохранить
      </Button>
    </Stack>
  );
}
