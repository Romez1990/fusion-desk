import Check from "@mui/icons-material/Check";
import Edit from "@mui/icons-material/Edit";
import {
  Alert,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  accountKey,
  type Conversation,
  discard,
  moveChat,
  working,
} from "../../../entities/library";
import { chatLinks, services } from "../../../shared/lib/chat";
import { Busy } from "../../../shared/ui/Busy";
import { timeline } from "../model/timeline";
import { useFeed } from "../model/useFeed";
import { useLibrary, useTitle } from "../model/useLibrary";
import { controls, useMemory } from "../model/useMemory";
import { useTree } from "../model/useTree";
import { Folders, Located } from "./Folders";
import { Management, useSources } from "./Management";
import { Memory } from "./Memory";
import { Messages } from "./Messages";

type RowProps = {
  state: ReturnType<typeof useMemory>;
  open: () => void;
  active: boolean;
  back: () => void;
  dialogs: Conversation[];
  row: Conversation;
  markError: (id: string, failed: boolean) => void;
};

export function Library() {
  const library = useLibrary();
  const state = useMemory();
  const api = state.data && controls(state.data, state.run);
  const tree = useTree(api, "dialogs");
  const sources = useSources();
  const [sort, order] = useState("Ручной порядок");
  const [id, select] = useState(() => location.hash.slice(1));
  const scroll = useRef(0);
  const active = library.rows.find((r) => r.id === id);
  const direct = useRef(true);
  const previous = useRef("");
  useEffect(() => {
    function navigate() {
      const next = location.hash.slice(1);
      if (!next)
        requestAnimationFrame(() => {
          document
            .getElementById(previous.current)
            ?.querySelector("button")
            ?.focus({ preventScroll: true });
          window.scrollTo(0, scroll.current);
        });
      else requestAnimationFrame(() => document.getElementById("return-to-list")?.focus());
      select(next);
    }
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  useEffect(() => {
    if (active && api && direct.current) {
      direct.current = false;
      tree.open(tree.parent(active.id));
    }
  }, [active, api, tree]);
  const rows = tree.filter(library.rows);
  if (sort === "По названию") rows.sort((a, b) => a.title.localeCompare(b.title, "ru"));
  if (sort === "Сначала новые")
    rows.sort((a, b) => (sources.latest.get(b.id) ?? 0) - (sources.latest.get(a.id) ?? 0));
  const ids = rows.map((x) => x.id);
  function back() {
    location.hash = "";
  }

  const pending = library.creating === "pending";

  return (
    <Container component="main" maxWidth="md" sx={{ py: 6 }}>
      <Memory dialogs={library.rows} dialog="" />
      <Management state={state} chats={sources.rows} />
      {state.error && <Alert severity="error">{state.error}</Alert>}
      {state.busy && <Busy />}
      {sources.failed && (
        <Alert severity="error" action={<Button onClick={sources.retry}>Повторить</Button>}>
          Не удалось загрузить источники.
        </Alert>
      )}
      {library.failed && (
        <Alert severity="error">Не все изменения записаны. Повторите запись у диалога.</Alert>
      )}
      <Typography color="primary" sx={{ fontWeight: 700 }}>
        Fusion Desk
      </Typography>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", my: 3, flexWrap: "wrap" }}
      >
        <Typography variant="h4" component="h1">
          Библиотека
        </Typography>
        {active ? (
          <Button id="return-to-list" onClick={back}>
            К списку
          </Button>
        ) : (
          <select aria-label="Сортировка" value={sort} onChange={(e) => order(e.target.value)}>
            {["Ручной порядок", "По названию", "Сначала новые"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        <Button variant="contained" disabled={library.loading !== "saved"} onClick={library.open}>
          Новый диалог
        </Button>
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={3} sx={{ alignItems: "start" }}>
        {!active && api && <Folders api={api} tree={tree} error={state.error} />}
        <Stack spacing={1} sx={{ flex: 1, minWidth: 0, width: "100%" }}>
          {library.loading === "pending" && <Busy />}
          {library.loading === "failed" && (
            <Alert severity="error" action={<Button onClick={library.reload}>Повторить</Button>}>
              Не удалось загрузить библиотеку.
            </Alert>
          )}
          {library.loading === "saved" && !rows.length && !active && (
            <Paper variant="outlined" sx={{ p: 4 }}>
              Создайте первый диалог кнопкой «Новый диалог».
            </Paper>
          )}
          {(active ? [active] : rows).map((row) => {
            const content = (
              <Row
                key={row.id}
                dialogs={library.rows}
                row={row}
                state={state}
                markError={library.markError}
                active={!!active}
                back={back}
                open={() => {
                  previous.current = row.id;
                  scroll.current = window.scrollY;
                  direct.current = false;
                  location.hash = row.id;
                  window.scrollTo(0, 0);
                }}
              />
            );
            return active ? (
              content
            ) : (
              <Located
                key={row.id}
                tree={tree}
                id={row.id}
                ids={ids}
                manual={sort === "Ручной порядок"}
              >
                {content}
              </Located>
            );
          })}
        </Stack>
      </Stack>
      <Dialog
        open={library.creating !== "saved"}
        onClose={pending ? undefined : library.cancel}
        fullWidth
        maxWidth="xs"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            library.add(tree.current);
          }}
        >
          <DialogTitle>Новый диалог</DialogTitle>
          <DialogContent>
            <TitleField value={library.draft} change={library.setDraft} disabled={pending} />
            {library.creating === "failed" && (
              <Alert severity="error">Не удалось создать диалог. Повторите создание.</Alert>
            )}
          </DialogContent>
          <DialogActions>
            {pending && <Busy />}
            <Button disabled={pending} onClick={library.cancel}>
              Отменить изменения
            </Button>
            <Button type="submit" variant="contained" disabled={pending || !library.draft.trim()}>
              Создать
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Container>
  );
}

function TitleField({
  value,
  change,
  disabled,
}: {
  value: string;
  change: (value: string) => void;
  disabled?: boolean;
}) {
  const invalid = !value.trim() && (disabled === undefined || value.length > 0);
  return (
    <TextField
      fullWidth
      margin="dense"
      label="Название диалога"
      value={value}
      slotProps={{ htmlInput: { autoFocus: true } }}
      disabled={disabled}
      onChange={(event) => change(event.target.value)}
      error={invalid}
      helperText={invalid && "Введите хотя бы один символ кроме пробела."}
    />
  );
}

function Row({ dialogs, row, markError, active, state, open, back }: RowProps) {
  const feed = useFeed(row.id);
  const editor = useTitle(row, markError);
  const button = useRef<HTMLButtonElement>(null);
  const lines = useMemo(() => timeline(feed.rows ?? []), [feed.rows]);
  const last = lines.findLast((x) => !x.message.hidden && working(x.message).trim());
  const status = feed.rows?.some((c) => c.failedAt)
    ? "Ошибка"
    : feed.rows?.some((c) => c.unfinished)
      ? "Синхронизация"
      : feed.rows?.some((c) => (c.pausedUntil ?? 0) > Date.now())
        ? "Пауза"
        : feed.rows?.some((c) => c.gap)
          ? "Есть пропуск"
          : "Синхронизирован";
  const action = editor.editing ? "Готово" : "Отредактировать";
  const blocked = editor.status !== "saved" || !editor.title.trim();
  return (
    <Paper id={row.id} variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" sx={{ alignItems: "center" }} spacing={1}>
        {editor.editing ? (
          <TitleField value={editor.title} change={editor.change} />
        ) : (
          <Typography sx={{ flex: 1, overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
            {active ? (
              editor.title
            ) : (
              <Tooltip title={last ? working(last.message) : "Нет сообщений"}>
                <Button onClick={open} sx={{ overflowWrap: "anywhere", maxWidth: "100%" }}>
                  {editor.title}
                </Button>
              </Tooltip>
            )}
          </Typography>
        )}
        {editor.status === "pending" && <Busy />}
        <Tooltip title={action}>
          <IconButton
            aria-label={action}
            ref={button}
            aria-disabled={blocked}
            onClick={() => {
              if (blocked) return;
              editor.setEditing(!editor.editing);
              if (editor.editing) button.current?.focus();
            }}
          >
            {editor.editing ? <Check /> : <Edit />}
          </IconButton>
        </Tooltip>
      </Stack>
      <Typography color="text.secondary" variant="body2">
        {active ? "Источники · " : ""}
        {feed.rows?.length ? (
          [
            ...new Set(feed.rows.map((c) => c.service)),
            last?.time !== undefined ? new Date(last.time).toLocaleString("ru-RU") : "Нет даты",
            status,
          ].join(" · ")
        ) : feed.rows ? (
          "Нет источников · Нет сообщений"
        ) : (
          <Busy />
        )}
      </Typography>
      <Button
        color="error"
        disabled={blocked || state.busy}
        onClick={async () => {
          if ((await state.run(() => discard(row.id))) && active) back();
        }}
      >
        Диалог в корзину
      </Button>
      {active && (
        <>
          {feed.pauseFailed && (
            <Alert severity="error">Не удалось изменить состояние синхронизации.</Alert>
          )}
          {services.map((service) => {
            const chats = feed.rows?.filter((chat) => chat.service === service);
            if (!chats?.length) return null;
            return (
              <details key={service}>
                <summary>
                  {service} · {chats.length}
                </summary>
                {chats.map((chat) => {
                  const paused = (chat.pausedUntil ?? 0) > Date.now();
                  const url = chatLinks[service];
                  return (
                    <Stack key={chat.id} sx={{ overflowWrap: "anywhere", alignItems: "start" }}>
                      <Typography>
                        {state.data?.labels?.[accountKey(chat)] ||
                          `Аккаунт …${chat.account.slice(-6)}`}{" "}
                        ·{" "}
                        {chat.rows
                          .map(working)
                          .find((text) => text.trim())
                          ?.slice(0, 80)}{" "}
                        · {chat.chat}
                      </Typography>
                      <Typography variant="body2">
                        {new Date(chat.updated).toLocaleString("ru-RU")} ·{" "}
                        {paused
                          ? "Пауза"
                          : chat.unfinished
                            ? "Синхронизация не завершена"
                            : chat.gap
                              ? "Есть пропуск"
                              : "Синхронизирован"}
                      </Typography>
                      <Button
                        href={url + encodeURIComponent(chat.chat)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Открыть оригинал
                      </Button>
                      <Button onClick={() => feed.toggle(chat)}>
                        {paused ? "Возобновить синхронизацию" : "Прервать"}
                      </Button>
                      <select
                        aria-label="Переместить в другой диалог"
                        value=""
                        disabled={state.busy}
                        onChange={(e) => {
                          const target = e.target.value;
                          if (target) state.run(() => moveChat(chat, target));
                        }}
                      >
                        <option value="">Переместить в другой диалог</option>
                        {dialogs
                          .filter((d) => d.id !== row.id)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.title} · {d.id.slice(0, 6)}
                            </option>
                          ))}
                      </select>
                      <Button
                        disabled={state.busy}
                        onClick={() => state.run(() => discard(row.id, chat.id))}
                      >
                        Источник в корзину
                      </Button>
                    </Stack>
                  );
                })}
              </details>
            );
          })}
          {feed.failed && (
            <Alert severity="error" action={<Button onClick={feed.retry}>Повторить</Button>}>
              Не удалось загрузить переписку.
            </Alert>
          )}
          {feed.rows
            ?.filter((chat) => chat.gap)
            .map((chat) => (
              <Alert severity="warning" key={chat.id}>
                В истории {chat.service} есть пропуск.
              </Alert>
            ))}
          <Memory dialogs={dialogs} dialog={row.id} />
          <Messages rows={lines} />
        </>
      )}
      {editor.status === "failed" && (
        <Alert severity="error" action={<Button onClick={editor.retry}>Повторить</Button>}>
          Не удалось записать название. Повторите запись.
        </Alert>
      )}
    </Paper>
  );
}
