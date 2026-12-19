import AccountTree from "@mui/icons-material/AccountTree";
import Check from "@mui/icons-material/Check";
import Edit from "@mui/icons-material/Edit";
import Home from "@mui/icons-material/Home";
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
import { useRef, useState } from "react";
import type { Conversation } from "../../../entities/library";
import { Busy } from "../../../shared/ui/Busy";
import { timeline } from "../model/timeline";
import { useFeed } from "../model/useFeed";
import { useLibrary, useTitle } from "../model/useLibrary";

type RowProps = { row: Conversation; markError: (id: string, failed: boolean) => void };

export function Library() {
  const library = useLibrary();
  const [branch, setBranch] = useState(true);
  const pending = library.creating === "pending";

  return (
    <Container component="main" maxWidth="md" sx={{ py: 6 }}>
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
        <Button variant="contained" disabled={library.loading !== "saved"} onClick={library.open}>
          Новый диалог
        </Button>
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={3} sx={{ alignItems: "start" }}>
        <Tooltip title="Корень">
          <Button
            startIcon={<Home />}
            aria-pressed={branch}
            aria-label="Корень"
            variant="outlined"
            endIcon={branch && <AccountTree />}
            onClick={() => setBranch(!branch)}
          >
            {branch ? "С подпапками" : "Корень"}
          </Button>
        </Tooltip>
        <Stack spacing={1} sx={{ flex: 1, minWidth: 0, width: "100%" }}>
          {library.loading === "pending" && <Busy />}
          {library.loading === "failed" && (
            <Alert severity="error" action={<Button onClick={library.reload}>Повторить</Button>}>
              Не удалось загрузить библиотеку.
            </Alert>
          )}
          {library.loading === "saved" && !library.rows.length && (
            <Paper variant="outlined" sx={{ p: 4 }}>
              Создайте первый диалог кнопкой «Новый диалог».
            </Paper>
          )}
          {library.rows.map((row) => (
            <Row key={row.id} row={row} markError={library.markError} />
          ))}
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
            library.add();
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

function Row({ row, markError }: RowProps) {
  const feed = useFeed(row.id);
  const editor = useTitle(row, markError);
  const button = useRef<HTMLButtonElement>(null);
  const action = editor.editing ? "Готово" : "Отредактировать";
  const blocked = editor.status !== "saved" || !editor.title.trim();
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" sx={{ alignItems: "center" }} spacing={1}>
        {editor.editing ? (
          <TitleField value={editor.title} change={editor.change} />
        ) : (
          <Typography sx={{ flex: 1, overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
            {editor.title}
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
        Корень ·{" "}
        {feed.rows?.length ? (
          `Источников — ${feed.rows.length}`
        ) : feed.rows ? (
          "Нет источников · Нет сообщений"
        ) : (
          <Busy />
        )}
      </Typography>
      {feed.pauseFailed && (
        <Alert severity="error">Не удалось изменить состояние синхронизации.</Alert>
      )}
      {(["Claude", "Grok"] as const).map((service) => {
        const chats = feed.rows?.filter((chat) => chat.service === service);
        if (!chats?.length) return null;
        return (
          <details key={service}>
            <summary>
              {service} · {chats.length}
            </summary>
            {chats.map((chat) => {
              const paused = (chat.pausedUntil ?? 0) > Date.now();
              const url = service === "Claude" ? "https://claude.ai/chat/" : "https://grok.com/c/";
              return (
                <Stack key={chat.id} sx={{ overflowWrap: "anywhere", alignItems: "start" }}>
                  <Typography>
                    {chat.rows[0]?.text.slice(0, 80)} · {chat.chat}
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
      <Stack spacing={2} sx={{ mt: 2 }}>
        {timeline(feed.rows ?? []).map(({ chat, message, time }) => (
          <div key={chat.id + message.id}>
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
            <Typography sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {message.text}
            </Typography>
          </div>
        ))}
      </Stack>
      {editor.status === "failed" && (
        <Alert severity="error" action={<Button onClick={editor.retry}>Повторить</Button>}>
          Не удалось записать название. Повторите запись.
        </Alert>
      )}
    </Paper>
  );
}
