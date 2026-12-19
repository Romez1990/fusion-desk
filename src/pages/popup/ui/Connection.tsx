import { Alert, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { Busy } from "../../../shared/ui/Busy";
import { useConnection } from "../model/useConnection";

export function Connection() {
  const form = useConnection();
  const { state, busy, error } = form;
  if (!state)
    return busy ? (
      <Busy />
    ) : (
      <Stack spacing={1}>
        <Typography>
          Откройте сохранённый чат Claude или Grok и проверьте вход в аккаунт.
        </Typography>
        <Button onClick={() => location.reload()}>Повторить проверку</Button>
      </Stack>
    );
  const { chat, choices, source } = state;
  const title = choices.find((row) => row.id === chat?.conversation)?.title ?? form.title;
  const paused = (chat?.pausedUntil ?? 0) > Date.now();
  if (chat)
    return (
      <Stack spacing={1}>
        <Alert
          severity={paused || chat.gap || chat.unfinished ? "warning" : "success"}
          sx={{ overflowWrap: "anywhere" }}
        >
          {source.service} · Чат подключён к диалогу «{title}». Последняя синхронизация —{" "}
          {new Date(chat.updated).toLocaleString("ru")}.
        </Alert>
        {source.service === "Claude" && (
          <>
            {paused ? (
              <Typography>Синхронизация приостановлена на час.</Typography>
            ) : chat.unfinished ? (
              <Typography>Синхронизация не завершена.</Typography>
            ) : (
              chat.gap && <Typography>В истории есть пропуск.</Typography>
            )}
            {error && (
              <Alert severity="error">
                Не удалось выполнить команду. Проверьте аккаунт и адрес чата.
              </Alert>
            )}
            <Button disabled={busy} onClick={() => form.control(!paused)}>
              {paused ? "Возобновить синхронизацию" : "Прервать"}
            </Button>
            {!paused && (chat.gap || chat.unfinished) && (
              <Button disabled={busy} onClick={() => form.control(false)}>
                Повторить сейчас
              </Button>
            )}
          </>
        )}
      </Stack>
    );
  return (
    <Stack spacing={2}>
      <Typography>{source.service} · Чат не подключён</Typography>
      {form.editing && (
        <>
          <TextField
            select
            label="Диалог"
            value={form.conversation || "new"}
            disabled={busy}
            onChange={(event) =>
              form.select(event.target.value === "new" ? "" : event.target.value)
            }
          >
            <MenuItem value="new">Новый диалог</MenuItem>
            {choices.map((row) => (
              <MenuItem
                key={row.id}
                value={row.id}
                sx={{ whiteSpace: "normal", overflowWrap: "anywhere" }}
              >
                {row.title}
              </MenuItem>
            ))}
          </TextField>
          {!form.conversation && (
            <TextField
              label="Название диалога"
              value={form.title}
              disabled={busy}
              onChange={(event) => form.rename(event.target.value)}
            />
          )}
        </>
      )}
      {error && (
        <Alert severity="error">
          Не удалось подключить чат. Проверьте аккаунт и адрес чата, затем повторите попытку. Если
          чат изменился, откройте попап заново.
        </Alert>
      )}
      <Button
        variant="outlined"
        disabled={busy || (form.editing && !form.conversation && !form.title.trim())}
        onClick={form.editing ? form.connect : form.edit}
      >
        Подключить чат {busy && <Busy />}
      </Button>
    </Stack>
  );
}
